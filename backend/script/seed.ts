import "dotenv/config";
import {readFileSync} from "node:fs";
import {dirname, join} from "node:path";
import {fileURLToPath} from "node:url";
import pool from "../src/config/database.js";
import * as User from "../src/models/User.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Creates the tables and seeds the 15 temples.
 *   npm run seed
 *
 * Safe to run repeatedly: the schema uses CREATE ... IF NOT EXISTS and the seed uses ON CONFLICT.
 */
const here = dirname(fileURLToPath(import.meta.url));

const run = async () => {
    /*
     * ONE schema file builds the whole database: db/schema.sql holds the module tables and the
     * account/temple tables, then the temple-record columns and the communications tables are added
     * on top. There is no second schema and no separate registration schema any more.
     */
    /*
     * Each file carries its own display name. Stripping the leading "../" with a string replace was
     * flagged by CodeQL (it only ever replaces the first match, which is the shape of a broken escape);
     * writing the name out is both exact and clearer in the log.
     */
    for (const {name, file} of [
        {name: "db/schema.sql", file: "../db/schema.sql"},
        {name: "db/temple-records.sql", file: "../db/temple-records.sql"},
        {name: "db/communications.sql", file: "../db/communications.sql"},
        {name: "db/seed-temples.sql", file: "../db/seed-temples.sql"},
    ]) {
        const sql = readFileSync(join(here, file), "utf-8");
        console.log(`Applying ${name} ...`);
        await pool.query(sql);
    }

    /* The Super Administrator owns the approval actions, so every seed leaves one ready to use. */
    const adminEmail = process.env.SUPER_ADMIN_EMAIL ?? "superadmin@quicksolution.lk";
    const adminPassword = process.env.SUPER_ADMIN_PASSWORD ?? "super@2026";
    await User.upsertSuperAdmin({
        email: adminEmail,
        passwordHash: await hashPassword(adminPassword),
        firstName: "System",
        lastName: "Administrator",
        phone: "0112345678",
    });

    const {rows: temples} = await pool.query("SELECT COUNT(*)::int AS count FROM temples");
    const {rows: users} = await pool.query("SELECT COUNT(*)::int AS count FROM users");

    console.log(`Done. temples: ${temples[0].count}, users: ${users[0].count}`);
    console.log(`Super Administrator: ${adminEmail} (password from SUPER_ADMIN_PASSWORD, default super@2026)`);
    console.log("Sign in with POST /api/auth/login to get a token for the approval actions.");
    console.log("Check in pgAdmin: temple_management -> Schemas -> public -> Tables");
};

run()
    .catch((error) => {
        console.error("Seed failed:", (error as Error).message);
        console.error("Check DATABASE_URL in backend/.env and that PostgreSQL is running.");
        process.exitCode = 1;
    })
    .finally(() => pool.end());