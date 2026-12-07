import "dotenv/config";
import { readFile } from "node:fs/promises";
import { resolve } from "node:path";
import pool from "../src/config/database.js";

const run = async () => {
    const schemaPath = resolve(
        process.cwd(),
        "db",
        "communications.sql"
    );

    console.log("Applying Communications database schema...");

    const schema = await readFile(schemaPath, "utf-8");

    await pool.query(schema);

    console.log("Communications database schema applied successfully.");
};

run()
    .catch((error) => {
        console.error("Communications migration failed:", error);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
    });