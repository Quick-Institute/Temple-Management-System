import "dotenv/config";
import pool from "../src/config/database.js";
import * as User from "../src/models/User.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Seeds the existing public tables without applying schema DDL.
 *   npm run seed
 *
 * Safe to run repeatedly: the schema uses CREATE ... IF NOT EXISTS and the seed uses ON CONFLICT.
 */
const run = async () => {
    /* No schema SQL is applied here. Existing public temple and account records are left intact. */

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

    const {rows: temples} = await pool.query("SELECT COUNT(*)::int AS count FROM public.temples");
    const {rows: users} = await pool.query("SELECT COUNT(*)::int AS count FROM public.users");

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
