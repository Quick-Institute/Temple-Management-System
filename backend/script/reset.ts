import "dotenv/config";
import pool from "../src/config/database.js";

/**
 * DESTRUCTIVE local helper: drops every table, then re-runs the seed.
 *   npm run reset
 */
const run = async () => {
    console.log("Dropping password_reset_tokens, email_verification_tokens, users, temples ...");
    await pool.query("DROP TABLE IF EXISTS registration.password_reset_tokens CASCADE");
    await pool.query("DROP TABLE IF EXISTS registration.email_verification_tokens CASCADE");
    await pool.query("DROP TABLE IF EXISTS registration.users CASCADE");
    await pool.query("DROP TABLE IF EXISTS registration.temples CASCADE");
};

run()
    .catch((error) => {
        console.error("Reset failed:", (error as Error).message);
        process.exitCode = 1;
    })
    .finally(async () => {
        await pool.end();
        const {execSync} = await import("node:child_process");
        execSync("npm run seed", {stdio: "inherit"});
    });