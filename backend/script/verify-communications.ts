import "dotenv/config";
import pool from "../src/config/database.js";

const expectedTables = [
    "communication_events",
    "event_attendance",
    "communication_announcements",
    "announcement_attachments",
    "announcement_reads",
    "communication_notifications",
    "notification_deliveries",
];

const run = async () => {
    try {
        const { rows } = await pool.query(
            `SELECT tablename
             FROM pg_tables
             WHERE schemaname = $1
             AND tablename = ANY($2)
             ORDER BY tablename`,
            ["public", expectedTables]
        );

        console.log("\nCommunications Database Verification");
        console.table(rows);

        console.log(
            `Found ${rows.length} of ${expectedTables.length} expected tables.`
        );

        const missingTables = expectedTables.filter(
            (table) => !rows.some((row) => row.tablename === table)
        );

        if (missingTables.length > 0) {
            console.error("Missing tables:", missingTables);
            process.exitCode = 1;
        } else {
            console.log("All Communications tables verified successfully!");
        }

        const {rows: dispatchColumn} = await pool.query(
            `SELECT 1
             FROM information_schema.columns
             WHERE table_schema = 'public'
               AND table_name = 'communication_announcements'
               AND column_name = 'dispatchCompletedAt'`
        );
        if (dispatchColumn.length === 0) {
            console.error('Missing communication_announcements.dispatchCompletedAt; apply db/communications.sql.');
            process.exitCode = 1;
        } else {
            console.log('Announcement dispatch recovery column verified.');
        }
    } catch (error) {
        console.error("Verification failed:", error);
        process.exitCode = 1;
    } finally {
        await pool.end();
    }
};

run();
