import "dotenv/config";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import pool from "../src/config/database.js";

/*
 * Applies the additive notification migrations that live outside db/communications.sql.
 *
 * The communications code reads recovery metadata - `notificationDispatchPending`,
 * `notificationDispatchType`, notification `processingAt`, the dispatch-attempt ledger and the
 * cancellation history - and a database that was provisioned from `npm run db:communications`
 * alone answers "column does not exist" (42703) on the first scheduled sweep, which is why the
 * scheduler pauses itself on a fresh deployment.
 *
 * Every statement in these files is additive and idempotent (`ADD COLUMN IF NOT EXISTS`,
 * `CREATE TABLE IF NOT EXISTS`), so running this against an up-to-date database changes nothing.
 *
 *   npm run db:notifications
 */
const FILES = [
    "notification.recovery.sql",
    "notification.dispatch.attempts.sql",
    "announcement.cancellation.history.sql",
    "activities.schema.repair.sql",
];

const run = async () => {
    console.log("Applying notification and activity migrations...");

    for (const file of FILES) {
        const path = resolve(process.cwd(), "db", file);
        const sql = await readFile(path, "utf-8");
        await pool.query(sql);
        console.log(`  applied db/${file}`);
    }

    console.log("Notification and activity migrations applied successfully.");
};

run()
    .catch((error) => {
        console.error("Notification migration failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });