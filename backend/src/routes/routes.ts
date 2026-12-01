import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import * as authController from "../controllers/auth.js";
import * as templesController from "../controllers/temples.js";
import * as registrationController from "../controllers/registration.js";
import {auth} from "../middleware/auth.js";

/**
 * Every route of the API, in one file, mounted at /api by src/server.ts.
 * Rate limits sit next to the routes they protect.
 */
const r = Router();

const limiter = (limit: number, windowMinutes: number, message: string) =>
    rateLimit({
        windowMs: windowMinutes * 60 * 1000,
        limit,
        standardHeaders: true,
        legacyHeaders: false,
        message: {success: false, message},
    });

/* Registration is the endpoint worth abusing, so it is the tightest. */
const registerLimit = limiter(
    Number(process.env.REGISTER_RATE_LIMIT_MAX ?? 30),
    15,
    "Too many registration attempts. Please try again later."
);
const confirmLimit = limiter(30, 15, "Too many attempts. Please wait a few minutes and try again.");
const resendLimit = limiter(
    Number(process.env.RESEND_RATE_LIMIT_MAX ?? 10),
    15,
    "A few confirmation emails were already sent. Please wait 15 minutes."
);
const readLimit = limiter(60, 1, "Too many requests. Please try again in a minute.");

/* /api/health is owned by the admin module (src/routes/health.routes.ts), so it is not repeated here. */

/* -------------------------------- auth -------------------------------- */
r.post("/auth/register", registerLimit, authController.register);
r.get("/auth/verify-email", confirmLimit, authController.verify);
r.post("/auth/verify-email", confirmLimit, authController.verify);
r.post("/auth/resend-verification", resendLimit, authController.resendVerification);
r.get("/auth/mail-status", readLimit, authController.mailStatus);

r.get("/auth/me", readLimit, auth, authController.me);

/* ------------------------------ temples ------------------------------- */
r.get("/temples", readLimit, templesController.list);
r.get("/temples/:code", readLimit, templesController.one);

/* --------------------------- registration ----------------------------- */
r.get("/registration/options", readLimit, registrationController.options);
r.get("/registration/districts", readLimit, registrationController.districts);

export default r;