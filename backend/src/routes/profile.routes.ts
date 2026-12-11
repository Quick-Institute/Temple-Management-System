import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import {auth} from "../middleware/auth.js";
import * as profile from "../controllers/profile.js";

/*
 * The signed-in person's own settings. Mounted at /api/profile by src/routes/routes.ts.
 *
 * Reading is cheap, so it shares the general read limit; the writes are tighter because the password
 * endpoint verifies a bcrypt hash and is worth guessing at.
 */
const router = Router();

const readLimit = rateLimit({
    windowMs: 60 * 1000,
    limit: 60,
    standardHeaders: true,
    legacyHeaders: false,
    message: {success: false, message: "Too many requests. Please try again in a minute."},
});
const writeLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 30,
    standardHeaders: true,
    legacyHeaders: false,
    message: {success: false, message: "Too many changes. Please wait a few minutes and try again."},
});
/* Changing a password is the one write worth slowing down: five tries, then fifteen minutes. */
const passwordLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {success: false, message: "Too many password attempts. Please wait 15 minutes."},
});

router.use(auth);

router.get("/", readLimit, profile.get);
router.patch("/", writeLimit, profile.update);
router.post("/password", passwordLimit, profile.changePassword);
router.patch("/preferences", writeLimit, profile.updatePreferences);

export default router;