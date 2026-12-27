import "dotenv/config";
import pool from "../src/config/database.js";
import * as User from "../src/models/User.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Seeds the existing public tables without applying schema DDL.
 *   npm run seed
 *
 * Safe to run repeatedly: no schema SQL is applied, and an existing Super Administrator keeps its
 * password (see upsertSuperAdmin).
 */
const run = async () => {
    /* No schema SQL is applied here. Existing public temple and account records are left intact. */

    /*
     * The Super Administrator owns the approval actions, so every seed leaves one ready to use. The
     * password is only written when the account does not exist yet: re-running this on a deployment
     * must not reset a live administrator's sign-in to the value in .env (use `npm run seed:admin`
     * for that, on purpose).
     */
    const adminEmail = process.env.SUPER_ADMIN_EMAIL ?? "superadmin@quicksolution.lk";
    const adminPassword = process.env.SUPER_ADMIN_PASSWORD ?? "super@2026";
    const before = await pool.query("SELECT 1 FROM public.users WHERE LOWER(email) = LOWER($1) LIMIT 1", [adminEmail]);
    const admin = await User.upsertSuperAdmin({
        email: adminEmail,
        passwordHash: await hashPassword(adminPassword),
        firstName: "System",
        lastName: "Administrator",
        phone: "0112345678",
    });

    const {rows: temples} = await pool.query("SELECT COUNT(*)::int AS count FROM public.temples");
    const {rows: users} = await pool.query("SELECT COUNT(*)::int AS count FROM public.users");

    console.log(`Done. temples: ${temples[0].count}, users: ${users[0].count}`);
    /* Say what actually happened to the credentials: re-running the seed keeps the existing password. */
    console.log(
        before.rows.length
            ? `Super Administrator: ${admin.email} already existed - its password was left unchanged. Use "npm run seed:admin" with SUPER_ADMIN_PASSWORD to set a new one.`
            : `Super Administrator created: ${adminEmail} (password from SUPER_ADMIN_PASSWORD, default super@2026 - change it in backend/.env)`
    );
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