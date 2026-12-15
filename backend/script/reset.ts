import "dotenv/config";
import pool from "../src/config/database.js";

/**
 * DESTRUCTIVE local helper: empties the database, then re-runs the seed.
 *   npm run reset
 *
 * Every table in `public` is dropped, because the list of tables is asked of PostgreSQL instead of
 * being written here. The old version dropped four hand-picked tables (password_reset_tokens,
 * email_verification_tokens, users, temples) and left the rest behind - so after
 * `npm run seed:families` the households survived while their temple did not. `DROP TABLE temples
 * CASCADE` takes the foreign key with it, the orphaned households stay, and the next `npm run seed`
 * dies while re-attaching the constraint:
 *
 *     insert or update on table "families" violates foreign key constraint "families_templeId_fkey"
 *
 * Dropping by discovery cannot fall out of date: a new module table is emptied without touching this
 * script. Table order does not matter either, because every drop cascades.
 */
const run = async () => {
    const before = await pool.query<{ tablename: string }>(
        `SELECT tablename
         FROM pg_tables
         WHERE schemaname = 'public'
         ORDER BY tablename`
    );
    const names = before.rows.map((row) => row.tablename);
    console.log(`Dropping ${names.length} table(s)${names.length ? `: ${names.join(", ")}` : ""}`);

    /* One statement, so no dependency can be dropped out of order. */
    await pool.query(`
        DO $$
        DECLARE target record;
        BEGIN
            FOR target IN SELECT tablename FROM pg_tables WHERE schemaname = 'public' LOOP
                EXECUTE format('DROP TABLE IF EXISTS public.%I CASCADE', target.tablename);
            END LOOP;
        END $$;
    `);

    const left = await pool.query<{ n: number }>(
        `SELECT COUNT(*)::int AS n
         FROM pg_tables
         WHERE schemaname = 'public'`
    );
    console.log(`Empty schema: ${left.rows[0].n} table(s) left. The seed rebuilds them from db/schema.sql.`);
};

run()
    .catch((error) => {
        console.error("Reset failed:", (error as Error).message);
        console.error("Check DATABASE_URL in backend/.env and that PostgreSQL is running.");
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
        /* A failed reset must not seed on top of a half-dropped schema. */
        if (process.exitCode) return;
        const {execSync} = await import("node:child_process");
        execSync("npm run seed", {stdio: "inherit"});
    });