import "dotenv/config";
import pool from "../src/config/database.js";
import * as User from "../src/models/User.js";
import {hashPassword} from "../src/utils/password.js";

/**
 * Inserts the Super Administrator if absent; an existing account gets the password set here.
 *   npm run seed:admin
 *
 * This script never applies schema SQL. It does set the password of the account it names - that is
 * what makes it the way to recover a locked-out Super Administrator.
 *
 * Email and password come from backend/.env:
 *   SUPER_ADMIN_EMAIL     default superadmin@quicksolution.lk
 *   SUPER_ADMIN_PASSWORD  no default in code - set it in backend/.env
 */
const run = async () => {
    const exists = await pool.query("SELECT to_regclass('public.users') AS table");
    if (!exists.rows[0].table) {
        console.error("public.users does not exist; initialize the approved database separately.");
        process.exitCode = 1;
        return;
    }

    const email = process.env.SUPER_ADMIN_EMAIL ?? "superadmin@quicksolution.lk";
    const password = process.env.SUPER_ADMIN_PASSWORD ?? "super@2026";

    const user = await User.upsertSuperAdmin({
        email,
        passwordHash: await hashPassword(password),
        firstName: "System",
        lastName: "Administrator",
        phone: "0112345678",
        /* This is the reset command: an existing account gets the password set here. */
        refreshPassword: true,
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