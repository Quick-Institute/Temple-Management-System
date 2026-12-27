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
            /* These background jobs can publish/archive communications and purge expired temples.
             * Local verification can disable them to keep existing database records untouched. */
            if (process.env.TMS_DISABLE_BACKGROUND_JOBS !== "true") {
                startAnnouncementScheduler();
                startTempleRetention();
            } else {
                console.log("Background jobs disabled by TMS_DISABLE_BACKGROUND_JOBS=true");
            }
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
