import "dotenv/config";
import {readFile} from "node:fs/promises";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import {Pool} from "pg";

const pool = new Pool({connectionString: process.env.DATABASE_URL});
const here = dirname(fileURLToPath(import.meta.url));

const snapshot = async (client) => {
    const {rows} = await client.query(`
        SELECT
            (SELECT count(*)::int FROM public.communication_notifications) AS notifications,
            (SELECT md5(COALESCE(string_agg("id" || ':' || "status", ',' ORDER BY "id"), ''))
             FROM public.communication_notifications) AS notification_fingerprint,
            (SELECT count(*)::int FROM public.notification_deliveries) AS deliveries,
            (SELECT md5(COALESCE(string_agg("id" || ':' || "status", ',' ORDER BY "id"), ''))
             FROM public.notification_deliveries) AS delivery_fingerprint,
            (SELECT count(*)::int FROM public.communication_events) AS events,
            (SELECT md5(COALESCE(string_agg("id" || ':' || "status", ',' ORDER BY "id"), ''))
             FROM public.communication_events) AS event_fingerprint
    `);
    return rows[0];
};

try {
    const client = await pool.connect();
    try {
        const identity = await client.query("SELECT current_database() AS database");
        const before = await snapshot(client);
        await client.query("BEGIN");
        try {
            const migration = await readFile(join(here, "..", "db", "20261216_notification_recovery.sql"), "utf8");
            await client.query(migration);
            const after = await snapshot(client);
            const unchanged = Object.keys(before).every((key) => before[key] === after[key]);
            if (!unchanged) throw new Error("Migration guard failed: existing notification or event records changed.");

            const columns = await client.query(`
                SELECT table_name, column_name
                FROM information_schema.columns
                WHERE table_schema = 'public'
                  AND ((table_name = 'communication_notifications' AND column_name = 'processingAt')
                    OR (table_name = 'communication_events' AND column_name IN ('notificationDispatchPending', 'notificationDispatchType'))
                    OR (table_name = 'communication_announcements' AND column_name = 'notificationDispatchType'))
            `);
            if (columns.rowCount !== 4) throw new Error("Migration guard failed: recovery or update-dispatch columns are missing.");
            const index = await client.query(`
                SELECT 1 FROM pg_indexes
                WHERE schemaname = 'public'
                  AND indexname = 'idx_communication_notification_updates_once'
            `);
            if (index.rowCount !== 1) throw new Error("Migration guard failed: update notification idempotency index is missing.");

            await client.query("COMMIT");
            console.log(`Notification recovery migration committed on ${identity.rows[0].database}.`);
            console.log(`Existing records unchanged: ${after.notifications} notifications, ${after.deliveries} deliveries, ${after.events} events.`);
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
