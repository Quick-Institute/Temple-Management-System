import * as TempleRecord from "../models/TempleRecord.js";

/*
 * The three-day deletion window.
 *
 * A temple the Super Administrator confirmed is kept for `DELETION_GRACE_DAYS` so the decision can
 * be taken back, and erased once that day arrives. Nothing has to be running for the delete to
 * happen - `npm run purge:temples` does the same sweep by hand - but the API sweeps on start and
 * then once an hour, so a server that is running keeps the promise the panel makes.
 */

const ONE_HOUR = 60 * 60 * 1000;

/** Erases every temple whose window has closed. Returns the ids, for the log. */
export const purgeDeletedTemples = async (): Promise<string[]> => {
    const removed = await TempleRecord.purgeDue();
    for (const row of removed) {
        console.log(`[retention] erased ${row.id} - ${row.name} (deletion window closed)`);
    }
    return removed.map((row) => row.id);
};

const sweep = () => {
    void purgeDeletedTemples().catch((error: Error) => {
        /*
         * A database that has not been migrated yet has no `deleteAfter` column. Say what to run
         * instead of printing a raw Postgres error on every start - the sweep will pick the temple
         * up as soon as the column exists.
         */
        if (/column .* does not exist/i.test(error.message)) {
            console.warn("[retention] skipped - the temple tables are missing the deletion window. Run: npm run migrate:temples");
            return;
        }
        console.error("[retention] sweep failed:", error.message);
    });
};

/**
 * Starts the sweep: once now (a restart should not leave an overdue record behind), then hourly.
 * Returns a stop function, which is what the tests use so the timer never keeps Node alive.
 */
export const startTempleRetention = (): (() => void) => {
    sweep();
    const timer = setInterval(sweep, ONE_HOUR);
    timer.unref();
    return () => clearInterval(timer);
};