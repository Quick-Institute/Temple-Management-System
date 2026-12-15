import {type Request, type Response, Router} from "express";
import {purgeDeletedTemples} from "../services/templeRetention.js";

/*
 * The one piece of work that used to rely on the process staying up: the three-day deletion sweep.
 *
 * A serverless function has no "still running", so on Vercel the sweep is called by a cron job
 * instead (see "crons" in vercel.json):
 *
 *   GET /api/cron/retention          Authorization: Bearer $CRON_SECRET
 *
 * Vercel sends that header itself when the job is declared in vercel.json. With no CRON_SECRET set
 * the route answers 503, so an unconfigured deployment cannot be made to purge by a stranger.
 */
const router = Router();

router.get("/retention", async (req: Request, res: Response) => {
    const secret = process.env.CRON_SECRET;

    if (!secret) {
        res.status(503).json({
            success: false,
            message: "CRON_SECRET is not set, so the retention sweep is not available over HTTP.",
        });
        return;
    }

    const header = req.get("authorization") ?? "";
    if (header !== `Bearer ${secret}`) {
        res.status(401).json({success: false, message: "Unauthorized."});
        return;
    }

    try {
        const erased = await purgeDeletedTemples();
        res.json({
            success: true,
            message: erased.length === 0
                ? "No temple was due for deletion."
                : `${erased.length} temple(s) erased.`,
            erased,
        });
    } catch (error) {
        console.error("[cron] retention sweep failed:", (error as Error).message);
        res.status(500).json({success: false, message: "Retention sweep failed."});
    }
});

export default router;