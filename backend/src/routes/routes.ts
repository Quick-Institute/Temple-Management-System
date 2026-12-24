import {Router} from "express";
import {rateLimit} from "express-rate-limit";
import * as authController from "../controllers/auth.js";
import * as PlatformSettings from "../models/PlatformSettings.js";
import * as socialAuthController from "../controllers/socialAuth.js";
import * as templesController from "../controllers/temples.js";
import * as registrationController from "../controllers/registration.js";
import * as templeRecordsController from "../controllers/templeRecords.js";
import * as approvalsController from "../controllers/templeAdminApprovals.js";
import profileRoutes from "./profile.routes.js";
import platformSettingsRoutes from "./platformSettings.routes.js";
import {auth, identify} from "../middleware/auth.js";
import * as dashboardController from "../controllers/dashboard.controller.js";
import * as danaController from "../controllers/dana.controller.js";
import * as danaAdminController from "../controllers/danaAdmin.controller.js";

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
/*
 * Two limits, because the two halves are not equally worth abusing: sending the email is what costs
 * money and can be used to pester somebody, so it is tight; submitting a token is not, so it matches
 * the other write limits.
 */
const resetMailLimit = limiter(
    Number(process.env.RESET_RATE_LIMIT_MAX ?? 10),
    15,
    "A few reset emails were already sent. Please wait 15 minutes."
);
const resetSubmitLimit = limiter(
    30,
    15,
    "Too many reset attempts. Please wait a few minutes and try again."
);
const resendLimit = limiter(
    Number(process.env.RESEND_RATE_LIMIT_MAX ?? 10),
    15,
    "A few confirmation emails were already sent. Please wait 15 minutes."
);
/*
 * Reads get their own, looser budget. A single dashboard visit asks for the session, the profile,
 * the account's temples, the chosen record, the notification count and a dashboard payload at once -
 * and the shell and the page header both mount hooks that ask again - so sixty reads a minute turned
 * an ordinary refresh, or a second tab, into 429s. Four a second still stops a scraper; it no longer
 * punishes the app for behaving normally. Override with READ_RATE_LIMIT_MAX when tuning a deployment.
 */
const readLimit = rateLimit({
    windowMs: 60 * 1000,
    /*
     * The ceiling comes from the platform settings, so the Super Administrator can loosen it for a
     * busy deployment without a restart. Env still wins when it is set: an operator debugging a
     * rate-limit problem should not have to explain that to the database first.
     */
    limit: async () => {
        const configured = Number(process.env.READ_RATE_LIMIT_MAX ?? "");
        if (Number.isFinite(configured) && configured > 0) return configured;
        return PlatformSettings.readRateLimitPerMinute();
    },
    standardHeaders: true,
    legacyHeaders: false,
    message: {success: false, message: "Too many requests. Please try again in a minute."},
});
const loginLimit = limiter(
    Number(process.env.LOGIN_RATE_LIMIT_MAX ?? 10),
    15,
    "Too many sign-in attempts. Please wait 15 minutes and try again."
);
const writeLimit = limiter(
    Number(process.env.WRITE_RATE_LIMIT_MAX ?? 30),
    15,
    "Too many temple changes. Please wait a few minutes and try again."
);
/*
 * The Google hand-off: start, callback and exchange. Tighter than the general write limit, because
 * every attempt costs a redirect through Google and a token exchange on this server.
 */
const oauthLimit = limiter(
    Number(process.env.OAUTH_RATE_LIMIT_MAX ?? 30),
    15,
    "Too many sign-in attempts with Google. Please wait a few minutes and try again."
);

/* /api/health is owned by the admin module (src/routes/health.routes.ts), so it is not repeated here. */

/* -------------------------------- auth -------------------------------- */
r.post("/auth/register", registerLimit, authController.register);
r.post("/auth/login", loginLimit, authController.login);
r.get("/auth/verify-email", confirmLimit, authController.verify);
r.post("/auth/verify-email", confirmLimit, authController.verify);
r.post("/auth/resend-verification", resendLimit, authController.resendVerification);
r.post("/auth/forgot-password", resetMailLimit, authController.forgotPassword);
r.get("/auth/reset-password/validate", resetSubmitLimit, authController.validateResetToken);
r.post("/auth/reset-password", resetSubmitLimit, authController.resetPassword);
r.get("/auth/mail-status", readLimit, authController.mailStatus);

r.get("/auth/me", readLimit, auth, authController.me);

/* ----------------------- Google and Facebook sign-in -------------------- */
/*
 * A provider proves who somebody is; it never decides what they may do (see utils/oauthRules.ts).
 * Both providers share these routes - the path segment picks the driver - so neither can grow a rule
 * the other does not have.
 *
 *   providers - which providers this deployment has configured, for drawing the buttons
 *   status    - the same answer for one provider (feature flag + credentials present)
 *   start     - builds the authorization URL and remembers the attempt (state, nonce, PKCE for Google)
 *   callback  - the provider sends the browser here; verifies the identity, then redirects to the frontend
 *   exchange  - trades the callback's single-use code for the application's own JWT
 *   link      - what this account has attached, and how to detach it
 *
 * `identify` (not `auth`) sits on start: signing in needs no token, linking one does, and the
 * controller refuses a link attempt without an account.
 */
r.get("/auth/social/providers", readLimit, socialAuthController.providers);

/*
 * `:provider` is `google` or `facebook` - anything else is a 404 with a code, not a 500.
 */
r.get("/auth/:provider/status", readLimit, socialAuthController.status);
r.get("/auth/:provider/start", oauthLimit, identify, socialAuthController.start);
r.get("/auth/:provider/callback", oauthLimit, socialAuthController.callback);
r.post("/auth/:provider/exchange", oauthLimit, socialAuthController.exchange);
r.get("/auth/:provider/link", readLimit, auth, socialAuthController.linkStatus);
r.delete("/auth/:provider/link", writeLimit, auth, socialAuthController.unlink);

/* Profile completion for provider accounts - server-side, not a browser draft. */
r.get("/auth/profile-completion", readLimit, auth, socialAuthController.readProfileCompletion);
r.put("/auth/profile-completion", writeLimit, auth, socialAuthController.saveProfileCompletion);

/* --------------------------- own settings ----------------------------- */
/* The Settings page: profile, password and preferences for the account in the token. */
r.use("/profile", profileRoutes);

/* ------------------------- platform settings -------------------------- */
/*
 * The system as a whole, for the Super Administrator alone - a different screen from /settings,
 * which is the signed-in person's own account. The controller refuses every role but super-admin;
 * the rail row is only a courtesy.
 */
r.use("/platform-settings", readLimit, platformSettingsRoutes);

/* ------------------------------ temples ------------------------------- */
r.get("/temples", readLimit, templesController.list);
r.get("/temples/:code", readLimit, templesController.one);

/* --------------------- Temple Admin approvals --------------------------- */
/*
 * The office's queue for the public registration form: a Temple Admin account is 'pending' until
 * one of these decisions. Super-Administrator-only, checked in the controller on every handler.
 */
r.get("/temple-admin-requests", readLimit, auth, approvalsController.list);
r.post("/temple-admin-requests/:id/approve", writeLimit, auth, approvalsController.approve);
r.post("/temple-admin-requests/:id/reject", writeLimit, auth, approvalsController.reject);
r.post("/temple-admin-requests/:id/reopen", writeLimit, auth, approvalsController.reopen);

/* ------------------------ temple information pages ----------------------- */
/*
 * The pages under src/pages/temple/ read these: list, my temples, one full record.
 *
 * Every one of them needs a Bearer token and is scoped to the caller's own temple in the controller
 * (proposal §14.4 rules 1-3). Private registration data used to be readable by anybody who knew the
 * URL; the public half now lives on /temple-directory below, with its own projection.
 */
r.get("/temple-records", readLimit, auth, templeRecordsController.list);
r.get("/temple-records/mine", readLimit, auth, templeRecordsController.mine);
/* Public: approved temples, public fields only. Declared before /:id so "directory" is not an id. */
r.get("/temple-directory", readLimit, templeRecordsController.directory);
r.get("/temple-records/:id", readLimit, auth, templeRecordsController.one);

/* Writes. Every one needs a Bearer token; the controller checks who may touch which temple. */
r.post("/temple-records", writeLimit, auth, templeRecordsController.create);
r.patch("/temple-records/:id", writeLimit, auth, templeRecordsController.update);
r.delete("/temple-records/:id", writeLimit, auth, templeRecordsController.remove);

/* Lifecycle: the system administrator approves, rejects, suspends or sends back (FR-06). */
r.post("/temple-records/:id/approve", writeLimit, auth, templeRecordsController.approve);
r.post("/temple-records/:id/reject", writeLimit, auth, templeRecordsController.reject);
r.post("/temple-records/:id/request-changes", writeLimit, auth, templeRecordsController.requestChanges);
r.post("/temple-records/:id/suspend", writeLimit, auth, templeRecordsController.suspend);
r.post("/temple-records/:id/reinstate", writeLimit, auth, templeRecordsController.reinstate);

/* Deletion lifecycle - provisional until the policy is approved; TEMPLE_DELETION_FLOW=disabled stops it. */
r.post("/temple-records/:id/request-deletion", writeLimit, auth, templeRecordsController.requestDeletion);
r.post("/temple-records/:id/cancel-deletion", writeLimit, auth, templeRecordsController.cancelDeletion);
r.post("/temple-records/:id/confirm-deletion", writeLimit, auth, templeRecordsController.confirmDeletion);
r.post("/temple-records/:id/restore", writeLimit, auth, templeRecordsController.restoreDeletion);

/* Co-Administrators appointed by the Temple Admin - writes are his alone (see the controller). */
r.get("/temple-records/:id/co-admins", readLimit, auth, templeRecordsController.listCoAdmins);
r.post("/temple-records/:id/co-admins", writeLimit, auth, templeRecordsController.addCoAdmin);
r.patch("/temple-records/:id/co-admins/:coAdminId", writeLimit, auth, templeRecordsController.updateCoAdmin);
r.delete("/temple-records/:id/co-admins/:coAdminId", writeLimit, auth, templeRecordsController.removeCoAdmin);
r.put(
    "/temple-records/:id/co-admins/:coAdminId/permissions",
    writeLimit,
    auth,
    templeRecordsController.updateCoAdminPermissions
);

/* --------------------------- Dana bookings ---------------------------- */

// Check Dana session availability.
r.get(
    "/dana/availability",
    readLimit,
    auth,
    danaController.availability
);

// Create a Dana booking.
r.post(
    "/dana/bookings",
    writeLimit,
    auth,
    danaController.createBooking
);

// View the authenticated family's bookings.
r.get(
    "/dana/bookings/mine",
    readLimit,
    auth,
    danaController.myBookings
);

// Cancel a pending Dana booking.
r.patch(
    "/dana/bookings/:id/cancel",
    writeLimit,
    auth,
    danaController.cancelBooking
);

/* ------------------------ Dana Admin management ------------------------ */

// Get Dana slots for a selected date range.
r.get(
    "/dana-admin/slots",
    readLimit,
    auth,
    danaAdminController.getSlots
);

// Create or update a Dana slot.
r.post(
    "/dana-admin/slots",
    writeLimit,
    auth,
    danaAdminController.saveSlot
);

// Open or close a Dana slot.
r.patch(
    "/dana-admin/slots/:id/status",
    writeLimit,
    auth,
    danaAdminController.updateSlotStatus
);


// Update Dana slot capacity.
r.patch(
    "/dana-admin/slots/:id/capacity",
    writeLimit,
    auth,
    danaAdminController.updateDanaSlotCapacity
);


// Delete a Dana slot.
r.delete(
    "/dana-admin/slots/:id",
    writeLimit,
    auth,
    danaAdminController.deleteSlot
);

// Get Dana bookings for a selected date range.
r.get(
    "/dana-admin/bookings",
    readLimit,
    auth,
    danaAdminController.getBookings
);

// Create an Admin-assigned Dana booking.
r.post(
    "/dana-admin/bookings",
    writeLimit,
    auth,
    danaAdminController.createBooking
);

// Update participants of an Admin Dana booking.
r.patch(
    "/dana-admin/bookings/:id/participants",
    writeLimit,
    auth,
    danaAdminController.updateBookingParticipants
);

// Update a Dana booking status.
r.patch(
    "/dana-admin/bookings/:id/status",
    writeLimit,
    auth,
    danaAdminController.updateBookingStatus
);

/* ----------------------------- dashboards ----------------------------- */
r.get("/dashboard/family", readLimit, auth, dashboardController.family);
r.get("/dashboard/temple", readLimit, auth, dashboardController.temple);
r.get("/dashboard/super-admin", readLimit, auth, dashboardController.superAdmin);

/* --------------------------- registration ----------------------------- */
r.get("/registration/options", readLimit, registrationController.options);
r.get("/registration/districts", readLimit, registrationController.districts);

export default r;