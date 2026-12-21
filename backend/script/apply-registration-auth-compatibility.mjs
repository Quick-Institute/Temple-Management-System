import "dotenv/config";
import {readFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {Pool} from "pg";

const pool = new Pool({connectionString: process.env.DATABASE_URL});
const here = dirname(fileURLToPath(import.meta.url));

try {
    const client = await pool.connect();
    try {
        const identity = await client.query("SELECT current_database() AS database");
        const tokenTable = await client.query(
            "SELECT to_regclass('registration.email_verification_tokens') IS NOT NULL AS exists"
        );
        const before = await client.query(`
            SELECT count(*)::int AS users,
                   md5(COALESCE(string_agg(id::text || ':' || password_hash, ',' ORDER BY id), '')) AS fingerprint
            FROM registration.users
        `);
        const beforeVerificationTokens = tokenTable.rows[0].exists
            ? Number((await client.query("SELECT count(*)::int AS count FROM registration.email_verification_tokens")).rows[0].count)
            : 0;

        await client.query("BEGIN");
        try {
            const migration = await readFile(join(here, "..", "db", "registration-auth-compatibility.sql"), "utf8");
            await client.query(migration);

            const after = await client.query(`
                SELECT count(*)::int AS users,
                       md5(COALESCE(string_agg(id::text || ':' || password_hash, ',' ORDER BY id), '')) AS fingerprint
                FROM registration.users
            `);
            const afterVerificationTokens = Number(
                (await client.query("SELECT count(*)::int AS count FROM registration.email_verification_tokens")).rows[0].count
            );
            if (
                before.rows[0].users !== after.rows[0].users ||
                before.rows[0].fingerprint !== after.rows[0].fingerprint ||
                beforeVerificationTokens !== afterVerificationTokens
            ) {
                throw new Error("Migration guard failed: account or verification-token data changed.");
            }
            await client.query("COMMIT");
            console.log(`Registration auth compatibility migration committed on ${identity.rows[0].database}.`);
            console.log(`Existing users unchanged: ${after.rows[0].users}; password hashes unchanged: true; verification tokens unchanged: ${afterVerificationTokens}.`);
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        }
    } finally {
        client.release();
    }
} finally {
    await pool.end();
}
