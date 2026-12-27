import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {auth, identify} from "../middleware/auth.js";
import {createSuggestion, listSuggestions, updateSuggestionStatus,} from "../controllers/suggestions.controller.js";

const router = Router();

const suggestionLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to suggestion service. Please try again later.",
    },
});

/*
 * The limiter is registered with router.use, so it runs before every route below. These handlers
 * perform database access, so throttling must happen before the queries run
 * (CodeQL: js/missing-rate-limiting).
 */
router.use(suggestionLimiter);

/*
 * Submitting stays open - a suggestion box the community cannot reach is not a suggestion box.
 * `identify` (not `auth`) is what lets the controller attach the submitter's own temple when there
 * is a session, without turning a visitor away.
 *
 * Reading the queue and deciding a submission are closed: §10.2.14 gives them to "authorized temple
 * users", AC-17.16.3 scopes them to that temple, and AC-17.16.4 forbids reading another temple's
 * submissions. Both used to be public endpoints over the whole table.
 */
router.post("/", identify, createSuggestion);
router.get("/", auth, listSuggestions);
router.patch("/:id/status", auth, updateSuggestionStatus);

export default router;