import "dotenv/config";
import app from "./app.js";
import {connectDB} from "./config/database.js";
import {startAnnouncementScheduler} from "./services/announcementScheduler.js";
import {startTempleRetention} from "./services/templeRetention.js";
import {verifyMailer} from "./utils/mailer.js";

const PORT = Number(process.env.PORT) || 5000;

/*
 * Every route lives on the app in src/app.ts. The server only starts listening once PostgreSQL
 * answers, so a bad DATABASE_URL fails loudly instead of serving 500s.
 */
if (process.env.NODE_ENV !== "test") {
    connectDB()
        .then(async () => {
            await verifyMailer();
            /* Temple retention purge is intentionally not started here: it is destructive and
             * its service is absent. Keep application startup independent of that purge. */
            startAnnouncementScheduler();
            /* The deletion window is swept on start, then hourly - see templeRetention. */
            startTempleRetention();
            app.listen(PORT, () => {
                console.log(`Server running at http://localhost:${PORT}`);
            });
        })
        .catch((error: Error) => {
            console.error("Could not start the API:", error.message);
            console.error("Check DATABASE_URL in backend/.env and that PostgreSQL is running.");
            process.exit(1);
        });
}

export default app;
