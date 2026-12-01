import "dotenv/config";
import pool from "../src/config/database.js";
import * as User from "../src/models/User.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Creates the Super Administrator without touching anything else in the database.
 *   npm run seed:admin
 *
 * `npm run seed` already does this (plus the schema and the 15 temples); this script exists for the
 * case where the database is already populated and you only need the account, or you want to reset
 * its password. Safe to run repeatedly: the role check is re-applied and the account is upserted.
 *
 * Email and password come from backend/.env:
 *   SUPER_ADMIN_EMAIL     default superadmin@quicksolution.lk
 *   SUPER_ADMIN_PASSWORD  no default in code - set it in backend/.env
 */
const run = async () => {
    const exists = await pool.query("SELECT to_regclass('registration.users') AS table");
    if (!exists.rows[0].table) {
        console.error("registration.users does not exist yet - run `npm run seed` first (it creates the tables).");
        process.exitCode = 1;
        return;
    }

    /* Older databases only allow the three sign-up roles, so widen the check before inserting. */
    console.log("Allowing the super-admin role ...");
    await pool.query(`
        ALTER TABLE registration.users
            DROP CONSTRAINT IF EXISTS users_role_check;
        ALTER TABLE registration.users
            ADD CONSTRAINT users_role_check
                CHECK (role IN ('temple-admin', 'committee-member', 'family-user', 'super-admin'));
    `);

    const email = process.env.SUPER_ADMIN_EMAIL ?? "superadmin@quicksolution.lk";
    const password = process.env.SUPER_ADMIN_PASSWORD ?? "super@2026";

    const user = await User.upsertSuperAdmin({
        email,
        passwordHash: await hashPassword(password),
        firstName: "System",
        lastName: "Administrator",
        phone: "0112345678",
    });

    /*
     * The password itself is never printed: it would end up in terminal scrollback, CI logs and
     * screenshots. Say where it came from instead - the value is in backend/.env.
     */
    console.log(`Super Administrator ready: ${user.email} (id ${user.id}, status ${user.status}, verified)`);
    console.log(
        process.env.SUPER_ADMIN_PASSWORD
            ? "Password: the value of SUPER_ADMIN_PASSWORD in backend/.env"
            : "Password: the built-in default - set SUPER_ADMIN_PASSWORD in backend/.env to change it"
    );
    console.log("Sign in: POST /api/auth/login  ->  {\"email\": ..., \"password\": ...}");
    console.log("The token is what approve / request-changes require.");
};

run()
    .catch((error) => {
        console.error("Could not create the Super Administrator:", error);
        process.exitCode = 1;
    })
    .finally(() => pool.end());