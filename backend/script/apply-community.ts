import "dotenv/config";
import {readFile} from "node:fs/promises";
import {resolve} from "node:path";
import pool from "../src/config/database.js";

/*
 * Applies db/community.sql: the suggestions table the review screen reads, and the two columns the
 * self-service family transfer writes into the transfer ledger.
 *
 *   npm run db:community
 */
const run = async () => {
    const schemaPath = resolve(process.cwd(), "db", "community.sql");

    console.log("Applying community database schema (suggestions, family transfers)...");

    const schema = await readFile(schemaPath, "utf-8");

    await pool.query(schema);

    console.log("Community database schema applied successfully.");
};

run()
    .catch((error) => {
        console.error("Community migration failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });