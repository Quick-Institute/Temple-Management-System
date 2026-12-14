/*
 * Temple Admin approvals - Quick Solutions (PVT) Ltd.'s queue for the public registration form.
 *
 *   GET  /api/temple-admin-requests                the queue, with a count per status
 *   POST /api/temple-admin-requests/:id/approve    the account becomes usable
 *   POST /api/temple-admin-requests/:id/reject     the reason is stored, the account stays closed
 *   POST /api/temple-admin-requests/:id/reopen     back to the queue (undoes either decision)
 *
 * Only the Super Administrator may call any of these: a Temple Admin cannot approve a peer, and no
 * other role has any business reading other people's registrations. The guard is on every handler,
 * so a missing route-level check cannot open a hole.
 */

import type {Request, Response} from "express";
import ApiError from "../utils/errors.js";
import type {AuthedRequest} from "../middleware/auth.js";
import * as User from "../models/User.js";
import {mail} from "../utils/mailer.js";
import approvalEmail, {rejectionEmail} from "../EmailTemplates/ApprovalEmail.js";

/** Where the person signs in, and where they start again - the frontend, not this API. */
const frontendUrl = () =>
    (process.env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/+$/, "");

const callerEmail = (req: AuthedRequest): string => {
    const email = req.user?.email;
    if (!email) throw ApiError.unauthorized("Sign in again to review registrations.");
    return email.toLowerCase();
};

const superAdmins = (): string[] =>
    (process.env.SUPER_ADMIN_EMAILS ?? "superadmin@quicksolution.lk")
        .split(",")
        .map((email) => email.trim().toLowerCase())
        .filter(Boolean);

/** The token's role, or - for a token minted before roles were in it - one of SUPER_ADMIN_EMAILS. */
const isSuperAdmin = (req: AuthedRequest): boolean => {
    if (req.user?.role === "super-admin") return true;
    const email = (req.user?.email ?? "").toLowerCase();
    return Boolean(email) && superAdmins().includes(email);
};

const requireSuperAdmin = (req: AuthedRequest): string => {
    if (!isSuperAdmin(req)) {
        throw new ApiError(403, "Only the system administrator can review Temple Admin registrations.", {
            code: "SUPER_ADMIN_ONLY",
        });
    }
    return callerEmail(req);
};

/** The rows are keyed by uuid; anything else is a request for something that does not exist. */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const strParam = (value: unknown): string | undefined =>
    typeof value === "string" && value.trim() ? value.trim() : undefined;

const intParam = (value: unknown, fallback: number): number => {
    const number = Number(value);
    return Number.isFinite(number) && number > 0 ? Math.floor(number) : fallback;
};

/** GET /api/temple-admin-requests?status=pending&search=…&page=1&limit=10 */
export const list = async (req: Request, res: Response) => {
    requireSuperAdmin(req as AuthedRequest);

    const status = strParam(req.query.status);
    if (status && status !== "all" && !User.TEMPLE_ADMIN_STATUSES.includes(status as never)) {
        throw ApiError.badRequest(
            `status must be one of: all, ${User.TEMPLE_ADMIN_STATUSES.join(", ")}.`
        );
    }

    const answer = await User.listTempleAdminRequests({
        status,
        search: strParam(req.query.search),
        page: intParam(req.query.page, 1),
        limit: intParam(req.query.limit, 10),
    });

    const limit = Math.min(Math.max(intParam(req.query.limit, 10), 1), 50);
    const page = intParam(req.query.page, 1);

    res.json({
        success: true,
        count: answer.requests.length,
        total: answer.total,
        page,
        limit,
        pages: Math.max(Math.ceil(answer.total / limit), 1),
        counts: answer.counts,
        requests: answer.requests,
    });
};

/** Shared body of the four decision handlers: load, refuse a no-op, write, answer. */
const decide = async (
    req: AuthedRequest,
    res: Response,
    next: User.TempleAdminStatus,
    message: (name: string) => string,
    note?: string | null
) => {
    const by = requireSuperAdmin(req);
    const id = String(req.params.id ?? "").trim();
    if (!UUID.test(id)) throw ApiError.notFound("That registration was not found.");
    const request = await User.findTempleAdminRequest(id);
    if (!request) throw ApiError.notFound("That registration was not found.");

    const name = `${request.firstName} ${request.lastName}`.trim();

    if (request.status === next) {
        throw new ApiError(409, `${name} is already ${label(next)}.`, {code: "NO_CHANGE"});
    }

    const saved = await User.decideTempleAdminRequest(id, {status: next, note: note ?? null, by});
    if (!saved) throw ApiError.notFound("That registration was not found.");

    /*
     * The person is told, not left to find out by trying to sign in - but only the two outcomes they
     * need to hear about get an email. Reopening is a decision taken *about* an earlier one, not news
     * for the applicant (they register again themselves), so it stays silent.
     *
     * Sending is deliberately not awaited: an unreachable mail server must not undo a decision that is
     * already saved, and the decision is what this request is about. Failures are logged by the mailer.
     */
    const template =
        next === "active"
            ? approvalEmail({
                firstName: saved.firstName,
                signInUrl: `${frontendUrl()}/auth/login`,
                recipientEmail: saved.email,
            })
            : next === "rejected"
                ? rejectionEmail({
                    firstName: saved.firstName,
                    reason: saved.reviewNote ?? "",
                    registerUrl: `${frontendUrl()}/register/admin`,
                    recipientEmail: saved.email,
                })
                : null;

    if (template) void mail(saved.email, template.subject, template.html, template.text);

    res.json({success: true, message: message(name), request: saved});
};

const label = (status: User.TempleAdminStatus): string =>
    status === "active" ? "approved" : status === "pending" ? "waiting for approval" : status;

/** POST /api/temple-admin-requests/:id/approve */
export const approve = async (req: Request, res: Response) => {
    await decide(
        req as AuthedRequest,
        res,
        "active",
        (name) => `${name} approved. The account can sign in now.`
    );
};

/**
 * POST /api/temple-admin-requests/:id/reject  { note }
 * The reason is required: the person is told why, and the row keeps it for the record.
 */
export const reject = async (req: Request, res: Response) => {
    const note = typeof req.body?.note === "string" ? req.body.note.trim() : "";
    if (note.length < 4) {
        throw ApiError.badRequest("Say why the registration was rejected.", {
            note: "Say why the registration was rejected, in a few words.",
        });
    }

    await decide(
        req as AuthedRequest,
        res,
        "rejected",
        (name) => `${name} rejected. The reason has been saved.`,
        note
    );
};

/** POST /api/temple-admin-requests/:id/reopen - back into the queue, note cleared. */
export const reopen = async (req: Request, res: Response) => {
    await decide(
        req as AuthedRequest,
        res,
        "pending",
        (name) => `${name} is back in the queue for approval.`
    );
};