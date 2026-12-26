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
     * The database is built from these files, in this order. Each is idempotent (`IF NOT EXISTS`,
     * `ON CONFLICT`), so `npm run seed` is safe to repeat on a database that already has data.
     *
     * The order matters:
     *   1. schema.sql            module tables, including public.users and public."temples"
     *   2. oauth.sql             Google sign-in: oauth_accounts / oauth_states / exchange codes,
     *                            plus the two profile-completion columns on public.users
     *   3. temple-records.sql    temple record columns and the temple register
     *   4. communications.sql    announcements, events, notifications
     *   5. donations.sql         the donations table - it sat unapplied at backend/donations.sql, so
     *                            /api/donations answered 500 on a database built from this script
     *   6. the dana files        dana_bookings and dana_slot_settings - the dana module and the temple
     *                            dashboard's today's-schedule card both read them
     *   7. the dated repairs     columns and the dispatch-attempts table the notification and event
     *                            screens select
     *   8. seed-temples.sql      the 15 temples
     *
     * Files 5 and 6 were sitting in the repository unapplied, which is why a freshly seeded database
     * could 500 on a page that reads them. Everything listed here is idempotent, so re-running is safe.
     *
     * One schema only: accounts, token tables and temples all live in `public`. A database that still
     * carries the old second `registration` schema is upgraded once by `npm run migrate:unified`,
     * which copies its rows into `public` and drops it.
     */
    /*
     * Each file carries its own display name. Stripping the leading "../" with a string replace was
     * flagged by CodeQL (it only ever replaces the first match, which is the shape of a broken escape);
     * writing the name out is both exact and clearer in the log.
     */
    for (const {name, file} of [
        {name: "db/schema.sql", file: "../db/schema.sql"},
        /* Needs public.users, so it follows schema.sql. Additive and idempotent like every other file. */
        {name: "db/oauth.sql", file: "../db/oauth.sql"},
        {name: "db/temple-records.sql", file: "../db/temple-records.sql"},
        {name: "db/communications.sql", file: "../db/communications.sql"},
        {name: "db/announcement.cancellation.history.sql", file: "../db/announcement.cancellation.history.sql"},
        {name: "db/20261216_notification_recovery.sql", file: "../db/notification.recovery.sql"},
        {
            name: "db/20261217_notification_dispatch_attempts.sql",
            file: "../db/notification.dispatch.attempts.sql"
        },
        {name: "db/20261220_activities_schema_repair.sql", file: "../db/activities.schema.repair.sql"},
        /*
         * donations.sql was sitting unapplied at backend/donations.sql, like the dana files. The public
         * donation form and the admin donations list both read this table, so on a database built by
         * `npm run seed` they answered 500. No foreign keys, so it can go anywhere after schema.sql.
         */
        {name: "donations.sql", file: "../donations.sql"},
        /*
         * Both dana files were sitting in db/ unapplied. The dana module reads them, and so does the
         * temple dashboard's "today's schedule" card - which answered 500 on a freshly seeded database
         * until they were added here. They only reference `temples` and `families`, both created above.
         */
        {name: "db/dana-bookings.sql", file: "../db/dana-bookings.sql"},
        {name: "db/dana-admin-slots.sql", file: "../db/dana-admin-slots.sql"},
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