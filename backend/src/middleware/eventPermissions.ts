import type {AuthedRequest} from "./auth.js";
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

    const shared = await resolveCommunicationPermissions(req, templeId);
    // Active Co-Administrators appointed to this tenant have the same event capabilities as its
    // Temple Admin. resolveCommunicationPermissions has already verified the active appointment
    // against this exact temple ID; other Co-Admin module grants do not narrow event management.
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
