import type {Request} from "express";
import {randomBytes, randomInt} from "crypto";
import pool from "../config/database.js";
import {verify} from "../utils/tokens.js";

const ROLE_LABELS: Record<string, string> = {
    "super-admin": "Super Administrator",
    "temple-admin": "Temple Admin",
    "committee-member": "Committee Representative",
    "family-user": "Family Member",
};

/**
 * Resolves the active administrator identity for audit logs from the verified Bearer JWT first,
 * then request body metadata, falling back cleanly instead of a hardcoded sample name.
 */
export async function resolveAuditActor(
    req: Request,
    fallbackName = "System Administrator",
    fallbackRole = "Temple Administrator"
): Promise<{ adminName: string; adminRole: string }> {
    const header = req.headers.authorization;
    if (header?.startsWith("Bearer ")) {
        try {
            const payload = verify(header.slice(7).trim());
            if (payload?.sub) {
                const {rows} = await pool.query<{
                    first_name: string;
                    last_name: string;
                    role: string;
                    designation: string | null;
                }>(
                    `SELECT first_name, last_name, role, designation
                     FROM public.users
                     WHERE id = $1
                     LIMIT 1`,
                    [payload.sub]
                );
                if (rows.length > 0) {
                    const u = rows[0];
                    const fullName = `${u.first_name || ""} ${u.last_name || ""}`.trim();
                    const roleLabel = u.designation || ROLE_LABELS[u.role] || u.role;
                    if (fullName) return {adminName: fullName, adminRole: roleLabel};
                }
            }
        } catch {
            // Invalid/expired token falls back cleanly below
        }
    }

    const bodyName = typeof req.body?.adminName === "string" ? req.body.adminName.trim() : "";
    const bodyRole = typeof req.body?.adminRole === "string" ? req.body.adminRole.trim() : "";
    if (bodyName) {
        return {adminName: bodyName, adminRole: bodyRole || fallbackRole};
    }

    return {adminName: fallbackName, adminRole: fallbackRole};
}

export interface AuditLogInput {
    templeId?: string | null;
    adminName: string;
    adminRole: string;
    targetType:
        | "User"
        | "Family"
        | "Transfer"
        | "Role"
        | "Announcement"
        | "Event"
        | "Notification"
        | "Temple"
        /* A community suggestion reviewed by a temple's administrator (§10.2.14). */
        | "Suggestion"
        /* The deployment's own settings - changed on Platform Settings, by the Super Administrator. */
        | "Platform Settings";
    targetName: string;
    targetId: string;
    action:
        | "Created"
        | "Updated"
        | "Deleted"
        | "Deactivated"
        | "Reactivated"
        | "Transferred"
        | "RoleChanged"
        | "Published"
        | "Scheduled"
        | "Cancelled"
        | "Archived"
        | "AttachmentAdded"
        | "AttachmentRemoved"
        /* Temple registration decisions (FR-06, FR-14) and oversight reads (§14.4 rule 12). */
        | "Viewed"
        | "Approved"
        | "Rejected"
        | "Suspended";
    reason?: string;
    statusBadge?: string;
}

export async function logAuditTrail(input: AuditLogInput): Promise<void> {
    try {
        const auditCode = `AUD-${new Date().getFullYear()}-${randomInt(1000, 10000)}`;
        const id = `aud-${Date.now()}-${randomBytes(3).toString("hex")}`;

        await pool.query(
            `INSERT INTO audit_logs ("id", "auditCode", "templeId", "adminName", "adminRole",
                                     "targetType", "targetName", "targetId", "action", "reason", "statusBadge",
                                     "timestamp")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, CURRENT_TIMESTAMP)`,
            [
                id,
                auditCode,
                input.templeId || null,
                input.adminName || "System Administrator",
                input.adminRole || "Co-Administrator",
                input.targetType,
                input.targetName,
                input.targetId,
                input.action,
                input.reason || null,
                input.statusBadge || "active"
            ]
        );
    } catch (error) {
        console.error("Failed to record audit log (non-fatal):", error);
    }
}