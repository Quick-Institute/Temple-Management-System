import type {Request, Response} from "express";
import * as User from "../models/User.js";
import * as PlatformSettings from "../models/PlatformSettings.js";
import * as Temple from "../models/Temple.js";
import * as Token from "../models/EmailVerificationToken.js";
import * as ResetToken from "../models/PasswordResetToken.js";
import ApiError from "../utils/errors.js";
import {comparePassword, hashPassword, validatePassword} from "../utils/password.js";
import {expiresAtFor, hashToken, randomToken, sign} from "../utils/tokens.js";
import {mail, mailConfigured} from "../utils/mailer.js";
import verificationEmail, {emailConfirmed} from "../EmailTemplates/VerificationEmail.js";
import {awaitingApproval} from "../EmailTemplates/ApprovalEmail.js";
import passwordResetEmail from "../EmailTemplates/PasswordResetEmail.js";
import {isValidEmail, validateRegistration} from "../utils/validation.js";
import {loginPolicy} from "../utils/loginPolicy.js";
import type {AuthedRequest} from "../middleware/auth.js";

/** Hours a confirmation link stays valid. */
export const VERIFICATION_TTL_HOURS = Number(
    process.env.EMAIL_VERIFICATION_TTL_HOURS ?? 24
);

/** Minutes a password-reset link stays valid - shorter, because it can change a password. */
export const RESET_TTL_MINUTES = Number(process.env.PASSWORD_RESET_TTL_MINUTES ?? 30);

const frontendUrl = () =>
    (process.env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/+$/, "");

/** Development only: lets Postman confirm an address without opening a mailbox. */
const exposeLink = () =>
    process.env.NODE_ENV !== "production" &&
    process.env.EXPOSE_VERIFICATION_LINK !== "false";

type EmailVerificationInfo = {
    sent: boolean;
    expiresInHours: number;
    expiresAt: Date;
    messageId?: string;
    error?: string;
    verifyUrl?: string;
    token?: string;
};

/** Creates one token, sends the email, and reports what happened - never throws. */
const sendVerification = async (user: {
    id: string;
    email: string;
    firstName: string;
    templeName?: string | null;
}): Promise<EmailVerificationInfo> => {
    const token = randomToken();
    const expiresAt = new Date(Date.now() + VERIFICATION_TTL_HOURS * 60 * 60 * 1000);

    await Token.replace(user.id, hashToken(token), expiresAt);

    const verifyUrl = `${frontendUrl()}/auth/verify-email?token=${token}`;
    const template = verificationEmail({
        firstName: user.firstName,
        templeName: user.templeName ?? null,
        verifyUrl,
        expiresInHours: VERIFICATION_TTL_HOURS,
        recipientEmail: user.email,
    });

    const result = await mail(user.email, template.subject, template.html, template.text);

    return {
        sent: result.sent,
        expiresInHours: VERIFICATION_TTL_HOURS,
        expiresAt,
        messageId: result.messageId,
        error: result.error,
        ...(exposeLink() ? {verifyUrl, token} : {}),
    };
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/register
 * One endpoint for all three forms: temple-admin, committee-member, family-user.
 * ------------------------------------------------------------------------- */
export const register = async (_req: Request, _res: Response) => {
    throw new ApiError(503, "Registration is unavailable because public.users lacks the registration form profile fields and email-verification token storage.", {code: "REGISTRATION_STORAGE_UNAVAILABLE"});
};

/* ---------------------------------------------------------------------------
 * GET|POST /api/auth/verify-email?token=…
 * The emailed link hits this once. A second visit answers ALREADY_VERIFIED.
 * ------------------------------------------------------------------------- */
export const verify = async (_req: Request, _res: Response) => {
    throw new ApiError(503, "Email verification is unavailable because public verification-token storage is not installed.", {code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE"});
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/resend-verification
 * Always answers the same way, so it cannot be used to discover accounts.
 * ------------------------------------------------------------------------- */
export const resendVerification = async (_req: Request, _res: Response) => {
    throw new ApiError(503, "Email verification is unavailable because public verification-token storage is not installed.", {code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE"});
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/forgot-password   { email }
 *
 * Always answers the same way, whether or not that address has an account, so it cannot be used to
 * find out who is registered. A real account gets a single-use link that lives for
 * PASSWORD_RESET_TTL_MINUTES; asking twice replaces the first link.
 * ------------------------------------------------------------------------- */
export const forgotPassword = async (_req: Request, _res: Response) => {
    throw new ApiError(503, "Password reset is unavailable because public password-reset token storage is not installed.", {code: "PASSWORD_RESET_STORAGE_UNAVAILABLE"});
};

/* ---------------------------------------------------------------------------
 * Reading a reset token
 *
 * Shared by the two endpoints so they can never disagree: GET .../validate answers with it, and
 * POST .../reset-password throws it. Nothing is consumed either way - opening a link (or checking it
 * twice, or reloading the page) must not spend it.
 * ------------------------------------------------------------------------- */
type ResetTokenProblem = { status: number; message: string; code: string };

const resetTokenProblem = async (token: string): Promise<ResetTokenProblem | undefined> => {
    if (!token) {
        return {status: 400, message: "A reset token is required.", code: "TOKEN_REQUIRED"};
    }

    const record = await ResetToken.findByHash(hashToken(token));
    if (!record) {
        return {status: 400, message: "This reset link is not valid.", code: "TOKEN_INVALID"};
    }

    const user = await User.findById(record.user_id);
    if (!user) {
        return {status: 400, message: "This reset link is not valid.", code: "TOKEN_INVALID"};
    }

    /* Consumed before expired: a link that was used is still "already used" after its 30 minutes. */
    if (record.consumed_at) {
        return {
            status: 400,
            message: "This reset link has already been used.",
            code: "TOKEN_USED",
        };
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
        return {
            status: 410,
            message: `This reset link has expired. Links stay open for ${RESET_TTL_MINUTES} minutes.`,
            code: "TOKEN_EXPIRED",
        };
    }

    if (user.status === "suspended") {
        return {
            status: 403,
            message: "This account is suspended. Contact Quick Solutions (PVT) Ltd.",
            code: "ACCOUNT_SUSPENDED",
        };
    }

    return undefined;
};

/* ---------------------------------------------------------------------------
 * GET /api/auth/reset-password/validate?token=…
 *
 * What the reset page asks as soon as it opens, so a link that is already used - or lapsed - shows
 * the right panel straight away instead of a password form that cannot work. It reads, it never
 * writes: the token is only spent by POST /api/auth/reset-password.
 * ------------------------------------------------------------------------- */
export const validateResetToken = async (_req: Request, _res: Response) => {
    throw new ApiError(503, "Password reset is unavailable because public password-reset token storage is not installed.", {code: "PASSWORD_RESET_STORAGE_UNAVAILABLE"});
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/reset-password   { token, password, confirmPassword }
 *
 * The token is single use, and only its hash is in the database. A used or lapsed link answers 400
 * or 410 with a code the reset screen understands, and the password rules are the same ones the
 * registration form describes.
 * ------------------------------------------------------------------------- */
export const resetPassword = async (_req: Request, _res: Response) => {
    throw new ApiError(503, "Password reset is unavailable because public password-reset token storage is not installed.", {code: "PASSWORD_RESET_STORAGE_UNAVAILABLE"});
};

/* ---------------------------------------------------------------------------
 * GET /api/auth/me  (Bearer token from register)
 * ------------------------------------------------------------------------- */
export const me = async (req: AuthedRequest, res: Response) => {
    const user = req.user ? await User.findById(req.user.id) : undefined;
    if (!user) throw ApiError.notFound("User not found.");

    res.json({success: true, user: User.publicUser(user)});
};

/** Small status endpoint for whoever needs to know whether mail is wired up. */
export const mailStatus = (_req: Request, res: Response) => {
    res.json({success: true, smtpConfigured: mailConfigured()});
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/login
 * Email + password, one JWT back. The Super Administrator signs in here too - that token is what
 * the approval actions on temple records require.
 * ------------------------------------------------------------------------- */

/* A real bcrypt hash of a value nobody knows, compared against when the email does not exist, so a
   missing account and a wrong password take the same time to answer. */
const DUMMY_HASH = "$2b$12$C6UzMDM.H6dfI/f/IKcEe.5rZ5o6b2e1w9l1Q0Yh3nB0aBcDeFgHi";

export const login = async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    /*
     * "Remember me" from the sign-in form. Ticked: a long-lived token, kept in localStorage so the
     * person is still signed in tomorrow. Clear: a short session-only token, kept in sessionStorage.
     */
    const rememberMe = req.body?.rememberMe === true || req.body?.remember === true;

    const errors: Record<string, string> = {};
    if (!email) errors.email = "Email is required.";
    if (!password) errors.password = "Password is required.";
    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);

    const user = await User.findByEmail(email);
    const matches = await comparePassword(password, user?.password_hash ?? DUMMY_HASH);

    if (!user || !matches) {
        /* One message for both cases: telling them apart would leak which emails exist. */
        throw ApiError.unauthorized("Email or password is incorrect.");
    }

    /*
     * A Temple Admin account created by the public registration form signs in before the office
     * approves it: the person can see their own account and the approval state, and nothing else.
     * Every other operation is refused by the auth middleware while status is 'pending'.
     */
    const {pendingApproval} = loginPolicy(user);

    res.json({
        success: true,
        message: pendingApproval
            ? "Signed in. Your account is waiting for approval from Quick Solutions (PVT) Ltd."
            : "Signed in.",
        pendingApproval,
        user: User.publicUser(user),
        token: sign({id: user.id, email: user.email, role: user.role}, rememberMe),
        rememberMe,
        /* When that token stops working, so the client can drop a dead session instead of trusting it. */
        expiresAt: expiresAtFor(rememberMe),
    });
};
