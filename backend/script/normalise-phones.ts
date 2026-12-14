import "dotenv/config";
import pool from "../src/config/database.js";
import {normalisePhone} from "../src/utils/phone.js";

/*
 * One-off housekeeping for a database that already holds accounts.
 *   npm run fix:phones
 *
 * Step 33 changed what a phone number is: ten digits starting with 0, stored in that one form, and
 * unique across `users`. A database seeded before that still holds "+94 77 123 4567" style values.
 * Those strings are not the same as "0771234567" to Postgres, so the unique index (created by
 * db/schema.sql) would be there but would not actually stop the same number being registered twice.
 *
 * This rewrites the stored numbers into the canonical form, then reports anything it had to clear
 * because two accounts were sharing one number. It is safe to run more than once: a number already in
 * the canonical form is left alone.
 */
const run = async () => {
    console.log("Normalising phone numbers\n");

    const {rows} = await pool.query<{ id: string; name: string; phone: string | null }>(
        `SELECT id, name, phone
         FROM users
         WHERE phone IS NOT NULL
         ORDER BY created_at NULLS LAST, id`
    );

    const taken = new Map<string, string>(); // normalised number -> account holding it
    const rewritten: string[] = [];
    const cleared: string[] = [];

    for (const row of rows) {
        const normalised = normalisePhone(row.phone);

        /* Not a ten-digit number (an old landline with an extension, say): report it, change nothing. */
        if (!normalised) {
            console.log(`  skipped   ${row.name}: "${row.phone}" is not a ten-digit number - fix it in Settings`);
            continue;
        }

        const owner = taken.get(normalised);
        if (owner) {
            /* The number cannot belong to both. The older account keeps it, the newer row is cleared. */
            await pool.query(`UPDATE users
                              SET phone = NULL
                              WHERE id = $1`, [row.id]);
            cleared.push(`${row.name} (${row.phone}) - kept by ${owner}`);
            continue;
        }

        taken.set(normalised, row.name);
        if (normalised !== row.phone) {
            await pool.query(`UPDATE users
                              SET phone = $1
                              WHERE id = $2`, [normalised, row.id]);
            rewritten.push(`${row.name}: ${row.phone} -> ${normalised}`);
        }
    }

    /* The index comes last: creating it first would refuse the intermediate states. */
    await pool.query(
        `CREATE UNIQUE INDEX IF NOT EXISTS "users_phone_key" ON "users" ("phone") WHERE "phone" IS NOT NULL`
    );

    if (rewritten.length) {
        console.log(`Rewritten (${rewritten.length}):`);
        for (const line of rewritten) console.log(`  ${line}`);
    }
    if (cleared.length) {
        console.log(`Cleared - a number shared by two accounts (${cleared.length}):`);
        for (const line of cleared) console.log(`  ${line}`);
    }

    const after = await pool.query<{ phones: number; unique: number }>(
        `SELECT COUNT(phone)::int AS phones, COUNT(DISTINCT phone)::int AS unique
         FROM users`
    );
    console.log(
        `\nDone. ${rows.length} accounts checked, ${after.rows[0].phones} have a number, ` +
        `${after.rows[0].unique} distinct. Unique index "users_phone_key" is in place.`
    );
};

run()
    .catch((error) => {
        console.error("Normalising phones failed:", (error as Error).message);
        console.error("Check DATABASE_URL in backend/.env and that PostgreSQL is running.");
        process.exitCode = 1;
    })
    .finally(() => pool.end());