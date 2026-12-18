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
        const db = await client.query("SELECT current_database() AS name");
        const before = await client.query(`SELECT count(*)::int AS count, md5(COALESCE(string_agg("id" || ':' || "status", ',' ORDER BY "id"), '')) AS fingerprint FROM public.communication_notifications`);
        await client.query("BEGIN");
        try {
            const sql = await readFile(join(here, "..", "db", "20261217_notification_dispatch_attempts.sql"), "utf8");
            await client.query(sql);
            const table = await client.query(`SELECT 1 FROM information_schema.tables WHERE table_schema='public' AND table_name='communication_notification_dispatch_attempts'`);
            const after = await client.query(`SELECT count(*)::int AS count, md5(COALESCE(string_agg("id" || ':' || "status", ',' ORDER BY "id"), '')) AS fingerprint FROM public.communication_notifications`);
            if (table.rowCount !== 1 || before.rows[0].count !== after.rows[0].count || before.rows[0].fingerprint !== after.rows[0].fingerprint) throw new Error("Migration guard failed; notification records changed or attempt table is missing.");
            await client.query("COMMIT");
            console.log(`Dispatch-attempt history migration committed on ${db.rows[0].name}; notification records unchanged (${after.rows[0].count}).`);
        } catch (error) { await client.query("ROLLBACK"); throw error; }
    } finally { client.release(); }
} finally { await pool.end(); }
