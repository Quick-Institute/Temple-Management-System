import "dotenv/config";
import {readFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import pool from "../src/config/database.js";
import * as TempleRecord from "../src/models/TempleRecord.js";

/**
 * Fills the temple information pages: the five temple records the frontend ships as demo data,
 * with their Co-Administrators, committee, capacity, documents and owner accounts.
 *
 *   npm run seed:temples
 *
 * Run `npm run seed` first - that creates the registration schema. This script then applies
 * db/temple-records.sql (which extends public.temples) and upserts the five records.
 * Safe to run repeatedly: the SQL is IF NOT EXISTS and the upsert replaces each record.
 */
const here = dirname(fileURLToPath(import.meta.url));

type SeedFile = TempleRecord.TempleSeed[];

const run = async () => {
    const schema = readFileSync(join(here, "..", "db", "temple-records.sql"), "utf-8");

    console.log("Applying db/temple-records.sql ...");
    await pool.query(schema);

    const records = JSON.parse(
        readFileSync(join(here, "data", "temple-records.json"), "utf-8")
    ) as SeedFile;

    for (const record of records) {
        await TempleRecord.upsert(record);
        console.log(
            `  ${record.id.padEnd(9)} ${record.status.padEnd(19)} ${record.name} ` +
            `(${record.coAdmins.length} co-admins, ${record.capacity.length} capacity rows)`
        );
    }

    const {rows} = await pool.query(
        `SELECT "status", COUNT(*)::int AS count
         FROM public."temples"
         GROUP BY "status"
         ORDER BY "status"`
    );
    console.log(`Done. ${records.length} temple records:`);
    for (const row of rows) console.log(`  ${String(row.count).padStart(2)}  ${row.status}`);
    console.log("Check: GET /api/temple-records  and  GET /api/temple-records/t-rec-1");
};

run()
    .catch((error) => {
        console.error("Seed failed:", (error as Error).message);
        console.error(
            "If the error mentions relation \"temples\" does not exist, run `npm run seed` first " +
            "(it creates db/schema.sql), then run this again."
        );
        process.exitCode = 1;
    })
    .finally(() => pool.end());