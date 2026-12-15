import "dotenv/config";
import {connectDB, default as pool} from "../src/config/database.js";
import {purgeDeletedTemples} from "../src/services/templeRetention.js";

/**
 * Erases the temples whose three-day deletion window has closed.
 *
 *   npm run purge:temples
 *
 * The API does this on start and every hour by itself; this script is for a cron job, for a machine
 * that runs the database without the API, or for checking the sweep by hand. Safe to run any time -
 * it only touches records that are already "Deletion scheduled" and past their date.
 */
const run = async () => {
    await connectDB();
    const erased = await purgeDeletedTemples();
    console.log(erased.length ? `Erased ${erased.length} temple(s).` : "Nothing to erase - no window has closed.");
    await pool.end();
};

run().catch(async (error: Error) => {
    console.error("Purge failed:", error.message);
    await pool.end().catch(() => undefined);
    process.exit(1);
});