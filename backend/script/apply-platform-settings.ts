import "dotenv/config";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import pool from "../src/config/database.js";
import {invalidate} from "../src/models/PlatformSettings.js";

/*
 * Creates public.platform_settings and the single row it holds.
 *
 * Safe to run twice: the table is IF NOT EXISTS and the row is inserted ON CONFLICT DO NOTHING.
 * Until it has run, the settings page answers with the defaults and refuses to save - it says which
 * command to run rather than pretending the change was stored.
 */
const run = async () => {
    const schemaPath = resolve(process.cwd(), "db", "platform-settings.sql");
    console.log("Applying platform settings schema...");
    await pool.query(await readFile(schemaPath, "utf-8"));
    invalidate();
    console.log("Platform settings schema applied. The page now opens on the defaults.");
};

run()
    .catch((error) => {
        console.error("Platform settings migration failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });