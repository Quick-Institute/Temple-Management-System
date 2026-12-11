import "dotenv/config";
import {readFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import pool from "../src/config/database.js";

/**
 * Applies the temple-information schema without touching any data.
 *
 *   npm run migrate:temples
 *
 * `npm run seed:temples` does this and then replaces the five demo records. This script is the
 * migration on its own - for a database that already holds real temples, or after pulling a change
 * that added a column (the deletion window, for instance). Every statement is IF NOT EXISTS, so
 * running it twice is harmless.
 */
const here = dirname(fileURLToPath(import.meta.url));

const run = async () => {
    const schema = readFileSync(join(here, "..", "db", "temple-records.sql"), "utf-8");

    console.log("Applying db/temple-records.sql ...");
    await pool.query(schema);

    const {rows} = await pool.query<{ table: string; column: string }>(
        `SELECT table_name AS "table", column_name AS "column"
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name IN ('temples', 'temple_capacity', 'temple_owners', 'temple_co_admins',
                              'temple_committee', 'temple_documents')
           AND column_name IN ('deletionScheduledOn', 'deleteAfter', 'status', 'registrationId')
         ORDER BY table_name, column_name`
    );

    console.log("Temple schema is up to date. Lifecycle columns found:");
    for (const row of rows) console.log(`  ${row.table}.${row.column}`);

    await pool.end();
};

run().catch(async (error: Error) => {
    console.error("Migration failed:", error.message);
    await pool.end().catch(() => undefined);
    process.exit(1);
});