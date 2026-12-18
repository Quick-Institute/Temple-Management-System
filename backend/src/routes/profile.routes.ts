import type {RequestHandler} from "express";
import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import * as profile from "../controllers/profile.js";
import {auth} from "../middleware/auth.js";
import {uploaderFor, uploadError} from "../services/uploads.js";

/**
 * /api/profile - the signed-in person's own account.
 *
 *   GET    /api/profile               the profile the Settings page edits
 *   PATCH  /api/profile               name, phone, and the address block for a family user
 *   POST   /api/profile/password      current password + new password
 *   PATCH  /api/profile/preferences   language and the notification switches
 *   POST   /api/profile/avatar        upload a new picture, old file deleted
 *   DELETE /api/profile/avatar        remove the picture, file deleted
 *
 * Every route takes the account from the token, never from the URL, so one person cannot reach
 * another person's profile by changing an id.
 */
const router = Router();

/* A password is worth guessing slowly: five tries per quarter hour. */
const passwordLimit = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 5,
    standardHeaders: true,
    legacyHeaders: false,
    message: {success: false, message: "Too many password attempts. Please wait 15 minutes."},
});

/* One read or save a minute is plenty for a settings screen; uploads are heavier, so they are tighter. */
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

/* Multipart is held in memory: the bytes go straight to Cloudinary and never touch this disk. */
const avatarUpload = uploaderFor("avatar");

/** Turns multer's own errors (a file that is too big or the wrong type) into the API's 400 shape. */
const onePicture: RequestHandler = (req, res, next) => {
    avatarUpload.single("file")(req, res, (error: unknown) => {
        if (!error) return next();
        return next(uploadError("avatar", error));
    });
};

router.use(auth);

router.get("/", readLimit, profile.get);
router.patch("/", writeLimit, profile.update);
router.post("/password", passwordLimit, profile.changePassword);
router.patch("/preferences", writeLimit, profile.updatePreferences);
router.post("/avatar", writeLimit, onePicture, profile.uploadAvatar);
router.delete("/avatar", writeLimit, profile.deleteAvatar);

export default router;