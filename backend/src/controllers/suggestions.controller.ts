import type {Response} from "express";
import pool from "../config/database.js";
import type {AuthedRequest} from "../middleware/auth.js";
import ApiError from "../utils/errors.js";
import {assertTempleModule} from "../middleware/templeAccess.js";
import {logAuditTrail, resolveAuditActor} from "../services/audit.service.js";

/*
 * Community ideas and suggestions - §10.2.14, AC-17.16.1-5, BR-23.
 *
 * Three rules, and the previous code satisfied none of them:
 *
 *   AC-17.16.1/2  a community member submits, and the mandatory fields are validated here.
 *   AC-17.16.3    authorized temple users *of that temple* review and manage submissions.
 *   AC-17.16.4    nobody reads another temple's suggestions.
 *
 * Before this, `GET /api/suggestions` returned every row from every temple with no token at all -
 * including the submitter's name and email - and any caller could PATCH a status. Submitting is
 * still open to the public (that is the point of a suggestion box); reading and reviewing are not.
 *
 * The module a Co-Administrator needs is "reports": reviewing what the community sent is an
 * administrative/reporting duty, and the Temple Admin owns it by definition.
 */

const CATEGORY_MAX = 50;
const NAME_MAX = 100;
const EMAIL_MAX = 100;
const TEXT_MAX = 2000;

const STATUSES = ["pending", "approved", "rejected"] as const;
type SuggestionStatus = (typeof STATUSES)[number];

type SuggestionRow = {
    id: number;
    name: string;
    email: string | null;
    category: string;
    suggestion_text: string;
    is_anonymous: boolean | null;
    status: string;
    created_at: string;
    templeId: string | null;
    templeName?: string | null;
    reviewedBy?: string | null;
    reviewedAt?: string | null;
    reviewNote?: string | null;
};

const text = (value: unknown, max: number): string =>
    typeof value === "string" ? value.replace(/\s+/g, " ").trim().slice(0, max) : "";

const isEmail = (value: string): boolean => /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value);

/** The temple the caller belongs to, used when the form does not name one. */
const templeIdOfAccount = async (userId: string | undefined): Promise<string | null> => {
    if (!userId) return null;
    const {rows} = await pool.query<{ temple_id: string | null }>(
        `SELECT "temple_id"
         FROM public."users"
         WHERE "id"::text = $1
         LIMIT 1`,
        [userId]
    );
    return rows[0]?.temple_id ?? null;
};

const templeIdOfCode = async (code: string): Promise<string | null> => {
    if (!code) return null;
    const {rows} = await pool.query<{ id: string }>(
        `SELECT "id"
         FROM public."temples"
         WHERE LOWER(BTRIM("code")) = LOWER($1)
         LIMIT 1`,
        [code]
    );
    return rows[0]?.id ?? null;
};

/**
 * POST /api/suggestions - a community member submits an idea.
 *
 * Public on purpose: the suggestion box is for the community, not only for accounts. A signed-in
 * submitter's temple is attached automatically (a family or committee member belongs to one temple);
 * a visitor may name a temple by code, and a submission with no temple at all is readable by the
 * platform role only, which is exactly what "not submitted to a temple" should mean.
 */
export const createSuggestion = async (req: AuthedRequest, res: Response) => {
    const body = (req.body ?? {}) as Record<string, unknown>;

    const category = text(body.category, CATEGORY_MAX);
    const suggestion = text(body.text ?? body.suggestion_text, TEXT_MAX);
    const anonymous = body.anonymous === true || body.is_anonymous === true;
    const name = text(body.name, NAME_MAX);
    const email = text(body.email, EMAIL_MAX).toLowerCase();

    const errors: Record<string, string> = {};
    if (!category) errors.category = "Choose a category.";
    if (!suggestion) errors.suggestion_text = "Write your suggestion.";
    if (!anonymous && !name) errors.name = "Add your name, or submit anonymously.";
    if (email && !isEmail(email)) errors.email = "That email address does not look right.";

    if (Object.keys(errors).length > 0) {
        throw ApiError.badRequest("Please check the highlighted fields.", errors);
    }

    /* A suggested temple may come from the form; otherwise the submitter's own temple is used. */
    const byCode = text(body.templeCode, 64);
    const explicitTempleId = text(body.templeId, 64);
    const templeId =
        explicitTempleId || (byCode ? await templeIdOfCode(byCode) : null) || (await templeIdOfAccount(req.user?.id));

    if (explicitTempleId) {
        const exists = await pool.query(`SELECT 1
                                         FROM public."temples"
                                         WHERE "id" = $1
                                         LIMIT 1`, [explicitTempleId]);
        if (exists.rowCount === 0) throw ApiError.badRequest("That temple does not exist.");
    }

    const {rows} = await pool.query<SuggestionRow>(
        `INSERT INTO public."suggestions"
         ("name", "email", "category", "suggestion_text", "is_anonymous", "status", "templeId")
         VALUES ($1, $2, $3, $4, $5, 'pending', $6)
         RETURNING "id", "name", "category", "suggestion_text", "is_anonymous", "status", "created_at", "templeId"`,
        [
            anonymous ? "Anonymous" : name,
            anonymous ? null : email || null,
            category,
            suggestion,
            anonymous,
            templeId,
        ]
    );

    const row = rows[0];

    /* AC-17.16.5: the screen shows a confirmation because this came back. */
    res.status(201).json({
        success: true,
        message: "Thank you - your suggestion has been recorded.",
        suggestion: {
            id: String(row.id),
            name: row.name,
            category: row.category,
            text: row.suggestion_text,
            anonymous: Boolean(row.is_anonymous),
            status: row.status,
            createdAt: row.created_at,
        },
    });
};

/**
 * GET /api/suggestions - the review queue.
 *
 * The platform role reads everything; a temple account reads only the rows addressed to a temple it
 * administers. `?status=` narrows further; an unknown status is a 400 rather than a silent empty page.
 */
export const listSuggestions = async (req: AuthedRequest, res: Response) => {
    if (!req.user?.email) throw ApiError.unauthorized("Sign in to review suggestions.");

    const wantedStatus = text(req.query.status, 20).toLowerCase();
    if (wantedStatus && !STATUSES.includes(wantedStatus as SuggestionStatus)) {
        throw ApiError.badRequest("Unknown status filter.");
    }

    const params: unknown[] = [];
    const where: string[] = [];

    if (req.user.role !== "super-admin") {
        const email = req.user.email.trim().toLowerCase();
        const {rows: temples} = await pool.query<{ id: string }>(
            `SELECT t."id"
             FROM public."temples" t
             WHERE t."id" IN (SELECT "templeId" FROM public.temple_owners WHERE LOWER("email") = $1)
                OR t."id" IN (SELECT "templeId"
                              FROM public.temple_co_admins
                              WHERE LOWER("email") = $1
                                AND LOWER("status") = 'active'
                                AND COALESCE("permissions" ->> 'reports', 'none') IN ('view', 'full'))`,
            [email]
        );

        if (temples.length === 0) {
            throw new ApiError(
                403,
                "Suggestions are reviewed by a temple's administrators. Ask the Temple Admin for the reports permission.",
                {code: "NOT_ALLOWED"}
            );
        }

        params.push(temples.map((row) => row.id));
        where.push(`s."templeId" = ANY($${params.length}::text[])`);
    }

    if (wantedStatus) {
        params.push(wantedStatus);
        where.push(`LOWER(s."status") = $${params.length}`);
    }

    const clause = where.length > 0 ? `WHERE ${where.join(" AND ")}` : "";

    const {rows} = await pool.query<SuggestionRow>(
        `SELECT s."id",
                s."name",
                s."email",
                s."category",
                s."suggestion_text",
                s."is_anonymous",
                s."status",
                s."created_at",
                s."templeId",
                t."name"             AS "templeName",
                s."reviewedBy",
                s."reviewedAt"::text AS "reviewedAt",
                s."reviewNote"
         FROM public."suggestions" s
                  LEFT JOIN public."temples" t ON t."id" = s."templeId"
             ${clause}
         ORDER BY s."created_at" DESC
         LIMIT 200`,
        params
    );

    res.json({success: true, count: rows.length, suggestions: rows});
};

/**
 * PATCH /api/suggestions/:id/status - approve or reject one submission.
 *
 * The decision is made by someone who administers the temple the suggestion belongs to, and it is
 * written to the audit trail (§10.2.7: "important actions ... recorded where appropriate").
 */
export const updateSuggestionStatus = async (req: AuthedRequest, res: Response) => {
    if (!req.user?.email) throw ApiError.unauthorized("Sign in to review suggestions.");

    const id = Number.parseInt(String(req.params.id ?? ""), 10);
    if (!Number.isFinite(id)) throw ApiError.badRequest("A numeric suggestion id is required.");

    const status = text((req.body ?? {}).status, 20).toLowerCase();
    if (!STATUSES.includes(status as SuggestionStatus)) {
        throw ApiError.badRequest("Status must be pending, approved or rejected.");
    }

    const note = text((req.body ?? {}).reviewNote, 500);

    const {rows} = await pool.query<{ id: number; templeId: string | null; status: string; suggestion_text: string }>(
        `SELECT "id", "templeId", "status", "suggestion_text"
         FROM public."suggestions"
         WHERE "id" = $1
         LIMIT 1`,
        [id]
    );

    const suggestion = rows[0];
    if (!suggestion) throw ApiError.notFound("Suggestion not found.");

    /*
     * A suggestion with no temple belongs to no temple's queue - only the platform role may decide it.
     * A suggestion with a temple needs that temple's administrator.
     */
    if (req.user.role !== "super-admin") {
        if (!suggestion.templeId) {
            throw new ApiError(403, "This suggestion was not submitted to a temple, so only the platform role can decide it.", {
                code: "NOT_ALLOWED",
            });
        }
        await assertTempleModule(req.user, suggestion.templeId, "reports", "full");
    }

    const actor = await resolveAuditActor(req);

    const updated = await pool.query<SuggestionRow>(
        `UPDATE public."suggestions"
         SET "status"     = $2,
             "reviewedBy" = $3,
             "reviewedAt" = CURRENT_TIMESTAMP,
             "reviewNote" = $4
         WHERE "id" = $1
         RETURNING "id", "name", "category", "suggestion_text", "is_anonymous", "status",
             "created_at", "templeId", "reviewedBy", "reviewedAt"::text AS "reviewedAt", "reviewNote"`,
        [id, status, actor.adminName, note || null]
    );

    await logAuditTrail({
        templeId: suggestion.templeId,
        adminName: actor.adminName,
        adminRole: actor.adminRole,
        targetType: "Suggestion",
        targetName: suggestion.suggestion_text.slice(0, 60),
        targetId: String(id),
        action: status === "approved" ? "Approved" : status === "rejected" ? "Rejected" : "Updated",
        reason: note || `Suggestion marked ${status}.`,
        statusBadge: "active",
    });

    res.json({success: true, message: `Suggestion marked ${status}.`, suggestion: updated.rows[0]});
};