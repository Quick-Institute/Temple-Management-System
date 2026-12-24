import type {AuthedRequest} from "./auth.js";
import {randomUUID} from "node:crypto";
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import {type CommunicationRole, resolveCommunicationPermissions} from "./communicationPermissions.js";

/** Event capabilities are derived from the authoritative role/tenant resolver without
 * changing announcement permissions or relying on client supplied role information. */
export interface EventPermissionResult {
    role: CommunicationRole;
    templeId: string;
    village: string | null;
    canViewEvents: boolean;
    canManageEvents: boolean;
    canParticipate: boolean;
}

export const resolveEventPermissions = async (
    req: AuthedRequest,
    templeId: string
): Promise<EventPermissionResult> => {
    if (!templeId) throw ApiError.badRequest("Temple ID is required.");
    if (!req.user) throw ApiError.unauthorized("Authentication is required.");

    // Event administration has its own explicit platform policy. Resolve the selected
    // tenant here and never borrow the announcement permission result for event writes.
    if (req.user.role === "super-admin") {
        const account = await pool.query(
            `SELECT 1
             FROM public.users
             WHERE id = $1
               AND LOWER(email) = LOWER($2)
               AND role = 'super-admin'
               AND status = 'active'
             LIMIT 1`,
            [req.user.id, req.user.email]
        );
        if (!account.rowCount) throw new ApiError(403, "An active Super Admin account is required.", {code: "EVENT_PLATFORM_ACCESS_DENIED"});
        const {rowCount} = await pool.query(`SELECT 1
                                             FROM public."temples"
                                             WHERE "id" = $1
                                             LIMIT 1`, [templeId]);
        if (!rowCount) throw ApiError.notFound("Temple not found.");
        return {
            role: "superAdmin",
            templeId,
            village: null,
            canViewEvents: true,
            canManageEvents: true,
            canParticipate: false
        };
    }

    const shared = await resolveCommunicationPermissions(req, templeId);
    // Event policy intentionally gives Temple Admins and Co-Admins equivalent management
    // capabilities within the tenant that the shared resolver has already verified.
    const canManageEvents = shared.role === "templeAdmin" || shared.role === "coAdmin";
    const canViewEvents = canManageEvents || shared.manageAnnouncements !== "none";
    return {
        role: shared.role,
        templeId,
        village: shared.village,
        canViewEvents,
        canManageEvents,
        canParticipate: shared.role === "family",
    };
};

export const requireEventView = (permissions: EventPermissionResult): void => {
    if (!permissions.canViewEvents) throw new ApiError(403, "You do not have permission to view events.", {code: "EVENT_VIEW_DENIED"});
};

export const requireEventManage = (permissions: EventPermissionResult): void => {
    if (!permissions.canManageEvents) throw new ApiError(403, "You do not have permission to manage events for this temple.", {code: "EVENT_MANAGE_DENIED"});
};

export const requireEventParticipation = (permissions: EventPermissionResult): void => {
    if (!permissions.canParticipate) throw new ApiError(403, "Only family and community accounts may manage their event participation.", {code: "EVENT_PARTICIPATION_DENIED"});
};

/** Keep privileged platform reads in the same tenant-tagged event audit stream as mutations. */
export const recordPlatformEventAccess = async (
    permissions: EventPermissionResult,
    actorUserId: string,
    eventId: string,
    action: string,
    details: Record<string, unknown> = {}
): Promise<void> => {
    if (permissions.role !== "superAdmin") return;
    await pool.query(
        `INSERT INTO public.event_history("id", "templeId", "eventId", "userId", "action", "changes")
         VALUES ($1, $2, $3, $4, $5, $6::jsonb)`,
        [randomUUID(), permissions.templeId, eventId, actorUserId, action, JSON.stringify(details)]
    );
};