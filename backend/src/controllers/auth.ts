import type {Request, Response} from "express";
import * as User from "../models/User.js";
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
export const register = async (req: Request, res: Response) => {
    const result = validateRegistration(req.body ?? {});
    if (!result.ok) {
        throw ApiError.badRequest("Validation failed.", result.errors);
    }
    const data = result.data;

    /*
     * committee-member / family-user join an existing temple. The name is taken from the temple
     * record, not the request, so stored records stay consistent with the code.
     */
    let templeId: string | null = null;
    if (data.role !== "temple-admin") {
        const temple = await Temple.findByCode(data.templeCode ?? "");
        if (!temple) {
            throw ApiError.badRequest("Validation failed.", {
                templeCode:
                    "Temple code not found. Check the code or pick a temple from GET /api/temples.",
            });
        }
        if (["suspended", "rejected", "pending"].includes(temple.availability)) {
            throw ApiError.badRequest("Validation failed.", {
                templeCode: "That temple is not accepting registrations at the moment.",
            });
        }
        templeId = temple.id;
        data.templeName = temple.name;
    }

    if (await User.findByEmail(data.email)) {
        throw ApiError.conflict("An account with this email already exists.", {
            email: "This email is already registered.",
        });
    }

    if (data.nic && (await User.findByNic(data.nic))) {
        throw ApiError.conflict("An account with this NIC already exists.", {
            nic: "This NIC is already registered.",
        });
    }

    /*
     * Ten digits, one owner. `data.phone` is already normalised by validateRegistration, so
     * "+94 77 123 4567" and "0771234567" are the same number here as well as in the index.
     */
    if (await User.findByPhone(data.phone)) {
        throw ApiError.conflict("An account with this phone number already exists.", {
            phone: "This phone number is already registered to another account.",
        });
    }

    const user = await User.create({
        role: data.role,
        firstName: data.firstName,
        lastName: data.lastName,
        email: data.email,
        phone: data.phone,
        passwordHash: await hashPassword(data.password),
        templeId,
        templeName: data.templeName,
        templeCode: data.templeCode,
        designation: data.designation,
        designationOther: data.designationOther,
        committee: data.committee,
        committeeOther: data.committeeOther,
        nic: data.nic,
        address: data.address,
        village: data.village,
        district: data.district,
        postalCode: data.postalCode,
    });

    const verification = await sendVerification({
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        templeName: user.temple_name,
    });

    res.status(201).json({
        success: true,
        message: verification.sent
            ? data.role === "temple-admin"
                ? "Registration successful. Confirm your email address, then wait for Quick Solutions (PVT) Ltd. to approve the account."
                : "Registration successful. Check your inbox to confirm your email address."
            : "Registration successful, but the confirmation email could not be sent. Use /auth/resend-verification once SMTP is configured.",
        user: User.publicUser(user),
        token: sign({id: user.id, email: user.email, role: user.role}),
        /* The register form has no checkbox: a fresh sign-up starts as a session-only session. */
        rememberMe: false,
        expiresAt: expiresAtFor(false),
        emailVerification: verification,
    });
};

/* ---------------------------------------------------------------------------
 * GET|POST /api/auth/verify-email?token=…
 * The emailed link hits this once. A second visit answers ALREADY_VERIFIED.
 * ------------------------------------------------------------------------- */
export const verify = async (req: Request, res: Response) => {
    const token =
        (typeof req.query.token === "string" && req.query.token.trim()) ||
        (typeof req.body?.token === "string" && req.body.token.trim()) ||
        "";

    if (!token) {
        throw new ApiError(400, "A verification token is required.", {
            code: "TOKEN_REQUIRED",
        });
    }

    const record = await Token.findByHash(hashToken(token));
    if (!record) {
        throw new ApiError(400, "This confirmation link is not valid.", {
            code: "TOKEN_INVALID",
        });
    }

    const user = await User.findById(record.user_id);
    if (!user) {
        throw new ApiError(400, "This confirmation link is not valid.", {
            code: "TOKEN_INVALID",
        });
    }

    /* Used before, or the account is already confirmed: not a dead end, just say so. */
    if (record.consumed_at || user.email_verified) {
        res.json({
            success: true,
            code: "ALREADY_VERIFIED",
            message: "This email address was already confirmed.",
            user: User.publicUser(user),
        });
        return;
    }

    if (new Date(record.expires_at).getTime() < Date.now()) {
        throw new ApiError(
            410,
            `This confirmation link has expired. Links stay open for ${VERIFICATION_TTL_HOURS} hours.`,
            {code: "TOKEN_EXPIRED"}
        );
    }

    await Token.consume(record.id);
    const confirmed = await User.markEmailVerified(user.id);

    /*
     * A quiet confirmation email - failure here is not worth failing the request. It says which of the
     * two things happens next: a Temple Admin's account is still reviewed after this click, so a
     * "your account is now active" note would be wrong for them.
     */
    const firstName = confirmed?.first_name ?? user.first_name;
    const followUp =
        (confirmed?.role ?? user.role) === "temple-admin"
            ? awaitingApproval(firstName)
            : emailConfirmed(firstName);
    void mail(user.email, followUp.subject, followUp.html, followUp.text);

    res.json({
        success: true,
        code: "EMAIL_VERIFIED",
        message: "Email address confirmed. Thank you.",
        user: User.publicUser(confirmed),
    });
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/resend-verification
 * Always answers the same way, so it cannot be used to discover accounts.
 * ------------------------------------------------------------------------- */
export const resendVerification = async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";

    if (!email) {
        throw ApiError.badRequest("Email is required.", {
            email: "Enter the email address you registered with.",
        });
    }

    const user = await User.findByEmail(email);
    const generic = {
        success: true,
        message:
            "If that address has an unconfirmed account, a new confirmation email is on its way.",
    };

    if (!user || user.email_verified) {
        res.json(generic);
        return;
    }

    const verification = await sendVerification({
        id: user.id,
        email: user.email,
        firstName: user.first_name,
        templeName: user.temple_name,
    });

    res.json({...generic, emailVerification: verification});
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/forgot-password   { email }
 *
 * Always answers the same way, whether or not that address has an account, so it cannot be used to
 * find out who is registered. A real account gets a single-use link that lives for
 * PASSWORD_RESET_TTL_MINUTES; asking twice replaces the first link.
 * ------------------------------------------------------------------------- */
export const forgotPassword = async (req: Request, res: Response) => {
    const email = typeof req.body?.email === "string" ? req.body.email.trim() : "";

    if (!email) {
        throw ApiError.badRequest("Email is required.", {
            email: "Enter the email address you registered with.",
        });
    }
    if (!isValidEmail(email)) {
        throw ApiError.badRequest("Enter a valid email address.", {
            email: "Enter a valid email address, for example you@example.com.",
        });
    }

    const generic = {
        success: true,
        message:
            "If that address has an account, a link to reset the password is on its way.",
        expiresInMinutes: RESET_TTL_MINUTES,
    };

    const user = await User.findByEmail(email);
    if (!user) {
        res.json(generic);
        return;
    }

    /* A suspended account keeps its password: Quick Solutions (PVT) Ltd. has to lift the suspension. */
    if (user.status === "suspended") {
        res.json(generic);
        return;
    }

    const token = randomToken();
    const expiresAt = new Date(Date.now() + RESET_TTL_MINUTES * 60 * 1000);
    await ResetToken.replace(user.id, hashToken(token), expiresAt);

    const resetUrl = `${frontendUrl()}/auth/reset-password?token=${token}`;
    const template = passwordResetEmail({
        firstName: user.first_name,
        templeName: user.temple_name,
        resetUrl,
        expiresInMinutes: RESET_TTL_MINUTES,
        recipientEmail: user.email,
    });

    const result = await mail(user.email, template.subject, template.html, template.text);

    res.json({
        ...generic,
        reset: {
            sent: result.sent,
            expiresInMinutes: RESET_TTL_MINUTES,
            expiresAt,
            messageId: result.messageId,
            error: result.error,
            ...(exposeLink() ? {resetUrl, token} : {}),
        },
    });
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
export const validateResetToken = async (req: Request, res: Response) => {
    const token = typeof req.query?.token === "string" ? req.query.token.trim() : "";

    const problem = await resetTokenProblem(token);
    if (problem) throw new ApiError(problem.status, problem.message, {code: problem.code});

    const record = await ResetToken.findByHash(hashToken(token));

    res.json({
        success: true,
        valid: true,
        expiresAt: record?.expires_at,
        expiresInMinutes: RESET_TTL_MINUTES,
    });
};

/* ---------------------------------------------------------------------------
 * POST /api/auth/reset-password   { token, password, confirmPassword }
 *
 * The token is single use, and only its hash is in the database. A used or lapsed link answers 400
 * or 410 with a code the reset screen understands, and the password rules are the same ones the
 * registration form describes.
 * ------------------------------------------------------------------------- */
export const resetPassword = async (req: Request, res: Response) => {
    const token = typeof req.body?.token === "string" ? req.body.token.trim() : "";
    const password = typeof req.body?.password === "string" ? req.body.password : "";
    const confirmPassword =
        typeof req.body?.confirmPassword === "string" ? req.body.confirmPassword : "";

    if (!token) {
        throw new ApiError(400, "A reset token is required.", {code: "TOKEN_REQUIRED"});
    }

    const errors: Record<string, string> = {};
    const passwordErrors = validatePassword(password);
    if (passwordErrors.length > 0) errors.password = passwordErrors.join(" ");
    if (!confirmPassword) errors.confirmPassword = "Please confirm your password.";
    else if (password !== confirmPassword)
        errors.confirmPassword = "Passwords do not match.";
    if (Object.keys(errors).length > 0) throw ApiError.badRequest("Validation failed.", errors);

    const problem = await resetTokenProblem(token);
    if (problem) throw new ApiError(problem.status, problem.message, {code: problem.code});

    const record = await ResetToken.findByHash(hashToken(token));
    const user = record ? await User.findById(record.user_id) : undefined;
    if (!record || !user) {
        throw new ApiError(400, "This reset link is not valid.", {code: "TOKEN_INVALID"});
    }

    await User.updatePassword(user.id, await hashPassword(password));
    await ResetToken.consume(record.id);
    /*
     * Any other outstanding link for this account stops working now. The used row stays (marked
     * consumed) so opening the same link again says "already used" rather than "not valid".
     */
    await ResetToken.removeOthers(user.id, record.id);

    res.json({
        success: true,
        message: "Password updated. You can sign in with the new password.",
        user: User.publicUser(user),
    });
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

    if (user.status === "suspended") {
        throw new ApiError(403, "This account is suspended. Contact Quick Solutions (PVT) Ltd.", {
            code: "ACCOUNT_SUSPENDED",
        });
    }

    if (user.status === "rejected") {
        throw new ApiError(
            403,
            "This registration was rejected. Check the reason in the email from Quick Solutions (PVT) Ltd., or register again.",
            {code: "ACCOUNT_REJECTED"}
        );
    }

    /*
     * Confirming the address comes first, because that is the step the person can take themselves;
     * approval comes after it. Telling a Temple Admin "waiting for approval" while the confirmation
     * link is still unopened would hide the one thing they have to do next.
     */
    if (!user.email_verified) {
        throw new ApiError(403, "Confirm your email address before signing in.", {
            code: "EMAIL_NOT_VERIFIED",
        });
    }

    /*
     * A Temple Admin account created by the public registration form signs in before the office
     * approves it: the person can see their own account and the approval state, and nothing else.
     * Every other operation is refused by the auth middleware while status is 'pending'.
     */
    const pendingApproval = user.role === "temple-admin" && user.status === "pending";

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