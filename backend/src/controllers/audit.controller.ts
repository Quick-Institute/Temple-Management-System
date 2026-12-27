import type {Response} from "express";
import pool from "../config/database.js";
import type {AuthedRequest} from "../middleware/auth.js";
import ApiError from "../utils/errors.js";

/*
 * GET /api/audit-logs - the audit trail (FR-14, §10.2.7).
 *
 * "Access to audit records must be restricted to authorized users" (§10.2.7, AC-17.11.12). The read
 * used to carry no authentication at all: anybody who could reach the API could page through every
 * temple's administrator names, targets and reasons, and the audit screen in the browser was the only
 * thing hiding it. The restriction now lives here:
 *
 *   Super Administrator       every record - the platform role's oversight
 *   Temple Admin              their own temple's records
 *   Co-Administrator          their temple's records, when the Temple Admin granted "reports"
 *   Committee, family         nothing (403)
 *
 * A temple filter in the query is a filter, never the authorization: whatever id, code or name the
 * caller asks for is intersected with the temples they may read, so naming somebody else's temple
 * returns nothing rather than somebody else's history.
 */

type TempleScope = { ids: string[]; codes: string[] };

/**
 * The temples whose audit records this account may read, or `null` for "every temple" (the platform
 * role). An empty list is a refusal, not an empty page: the caller is signed in but holds no
 * relationship that includes reports.
 */
const auditScopeOf = async (user: NonNullable<AuthedRequest["user"]>): Promise<TempleScope | null> => {
    if (user.role === "super-admin") return null;

    const email = (user.email ?? "").trim().toLowerCase();
    if (!email) throw ApiError.unauthorized("Sign in to read the audit trail.");

    if (user.role !== "temple-admin" && user.role !== "committee-member") {
        /* A family account has no temple administration records - §14.3. */
        throw new ApiError(403, "Audit records are available to temple administrators only.", {
            code: "NOT_ALLOWED",
        });
    }

    const {rows} = await pool.query<{ id: string; code: string | null }>(
        `SELECT t."id", t."code"
         FROM temples t
         WHERE t."id" IN (SELECT "templeId" FROM temple_owners WHERE LOWER("email") = $1)
            OR t."id" IN (SELECT "templeId"
                          FROM temple_co_admins
                          WHERE LOWER("email") = $1
                            AND LOWER("status") = 'active'
                            AND COALESCE("permissions" ->> 'reports', 'none') IN ('view', 'full'))`,
        [email]
    );

    if (rows.length === 0) {
        throw new ApiError(
            403,
            "Audit records are available to this temple's administrators. Ask the Temple Admin for the reports permission.",
            {code: "NOT_ALLOWED"}
        );
    }

    return {
        ids: rows.map((row) => row.id),
        codes: rows.map((row) => row.code ?? "").filter(Boolean),
    };
};

// GET /api/audit-logs - List audit trail records (FR-14)
export async function getAuditLogs(req: AuthedRequest, res: Response) {
    if (!req.user?.email) throw ApiError.unauthorized("Sign in to read the audit trail.");

    const scope = await auditScopeOf(req.user);

    try {
        const {targetType, action, templeId, templeCode, templeName, q, limit = 100} = req.query;

        let queryText = `
            SELECT a."id",
                   a."auditCode",
                   a."templeId",
                   t."name" as "templeName",
                   t."code" as "templeCode",
                   a."adminName",
                   a."adminRole",
                   a."targetType",
                   a."targetName",
                   a."targetId",
                   a."action",
                   a."reason",
                   a."statusBadge",
                   a."timestamp"
            FROM audit_logs a
                     LEFT JOIN temples t ON a."templeId" = t."id"
            WHERE 1 = 1
        `;

        const queryParams: unknown[] = [];

        /* The scope comes first, so no filter below can widen it. */
        if (scope) {
            queryParams.push(scope.ids);
            const byId = `$${queryParams.length}::text[]`;
            if (scope.codes.length > 0) {
                queryParams.push(scope.codes);
                const byCode = `$${queryParams.length}::text[]`;
                queryText += ` AND (a."templeId" = ANY(${byId}) OR LOWER(COALESCE(t."code", '')) = ANY(${byCode}))`;
            } else {
                queryText += ` AND a."templeId" = ANY(${byId})`;
            }
        }

        if (targetType && typeof targetType === "string" && targetType !== "all") {
            queryParams.push(targetType);
            queryText += ` AND LOWER(a."targetType") = LOWER($${queryParams.length})`;
        }

        if (action && typeof action === "string" && action !== "all") {
            queryParams.push(action);
            queryText += ` AND LOWER(a."action") = LOWER($${queryParams.length})`;
        }

        const cleanId = typeof templeId === "string" ? templeId.trim() : "";
        const cleanCode = typeof templeCode === "string" ? templeCode.trim() : "";
        const cleanName = typeof templeName === "string" ? templeName.trim() : "";

        if (cleanId || cleanCode || cleanName) {
            const templeConds: string[] = [];
            if (cleanId) {
                queryParams.push(cleanId);
                templeConds.push(`a."templeId" = $${queryParams.length}`);
            }
            if (cleanCode) {
                queryParams.push(cleanCode);
                templeConds.push(`LOWER(COALESCE(t."code", '')) = LOWER($${queryParams.length})`);
            }
            if (cleanName) {
                queryParams.push(cleanName);
                templeConds.push(`LOWER(COALESCE(t."name", '')) = LOWER($${queryParams.length})`);
            }
            queryText += ` AND (${templeConds.join(" OR ")})`;
        }

        if (q && typeof q === "string" && q.trim() !== "") {
            queryParams.push(`%${q.trim().toLowerCase()}%`);
            const idx = queryParams.length;
            queryText += ` AND (
        LOWER(COALESCE(a."auditCode", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."adminName", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."adminRole", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."targetName", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."targetId", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."action", '')) LIKE $${idx} OR
        LOWER(COALESCE(a."reason", '')) LIKE $${idx} OR
        LOWER(COALESCE(t."name", '')) LIKE $${idx}
      )`;
        }

        const parsedLimit = Math.min(Math.max(Number(limit) || 100, 1), 500);
        queryText += ` ORDER BY a."timestamp" DESC LIMIT $${queryParams.length + 1}`;
        queryParams.push(parsedLimit);

        const result = await pool.query(queryText, queryParams);

        res.json({
            success: true,
            count: result.rows.length,
            /* What the screen may show as "all temples" - the platform role only. */
            scope: scope ? "temple" : "platform",
            data: result.rows,
        });
    } catch (error) {
        if (error instanceof ApiError) throw error;
        console.error("Error fetching audit logs:", error);
        res.status(500).json({success: false, message: "Internal server error fetching audit logs"});
    }
}