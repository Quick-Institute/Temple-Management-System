import type {Request} from "express";
import {logAuditTrail, resolveAuditActor} from "./audit.service.js";

export type CommunicationAuditAction = "Created" | "Updated" | "Deleted" | "Published" | "Scheduled" | "Cancelled" | "Archived" | "AttachmentAdded" | "AttachmentRemoved";
export type CommunicationAuditEntity = "Announcement" | "Event" | "Notification";

export const logCommunicationAudit = async (input: {
    req: Request;
    templeId: string;
    entity: CommunicationAuditEntity;
    entityId: string;
    name: string;
    action: CommunicationAuditAction;
    status?: string;
    reason?: string;
}): Promise<void> => {
    const actor = await resolveAuditActor(input.req, "Communications Administrator");
    await logAuditTrail({
        templeId: input.templeId,
        adminName: actor.adminName,
        adminRole: actor.adminRole,
        targetType: input.entity,
        targetName: input.name,
        targetId: input.entityId,
        action: input.action,
        reason: input.reason ?? `Communications ${input.entity.toLowerCase()} ${input.action.toLowerCase()}.`,
        statusBadge: input.status ?? "active",
    });
};

/** Record lifecycle changes performed by the backend scheduler with a stable system actor. */
export const logSystemCommunicationAudit = async (input: {
    templeId: string;
    entityId: string;
    name: string;
    action: Extract<CommunicationAuditAction, "Published" | "Archived">;
    status: string;
}): Promise<void> => {
    await logAuditTrail({
        templeId: input.templeId,
        adminName: "Announcement Scheduler",
        adminRole: "System",
        targetType: "Announcement",
        targetName: input.name,
        targetId: input.entityId,
        action: input.action,
        reason: `Announcement ${input.action.toLowerCase()} automatically by the scheduler.`,
        statusBadge: input.status,
    });
};

