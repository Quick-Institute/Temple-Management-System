import type {NextFunction, Request, Response} from "express";
import {unlink} from "node:fs/promises";
import {
    requireAnnouncementManage,
    requireAnnouncementView,
    resolveCommunicationPermissions,
} from "../middleware/communicationPermissions.js";
import ApiError from "../utils/errors.js";
import type {AnnouncementAudience, AnnouncementPriority, AnnouncementStatus,} from "../models/Announcement.js";
import * as Announcement from "../models/Announcement.js";
import type {AuthedRequest} from "../middleware/auth.js";
import * as AnnouncementRead from "../models/AnnouncementRead.js";
import * as AnnouncementAttachment from "../models/AnnouncementAttachment.js";
import {canViewAnnouncement} from "../services/communicationAudience.js";
import {
    notifyCancelledAnnouncement,
    notifyCommunicationAudience,
    notifyPublishedAnnouncement
} from "../services/announcementNotification.service.js";
import pool from "../config/database.js";
import {logCommunicationAudit} from "../services/communicationAudit.service.js";
import {
    canTransitionAnnouncement,
    isEditableAnnouncement,
    normalizeCancellationReason
} from "../services/announcementLifecycle.js";
import {resolveAnnouncementAttachmentPath} from "../services/announcementAttachmentPath.js";

const getRouteParam = (value: string | string[] | undefined): string => {
    return Array.isArray(value) ? value[0] : value ?? "";
};


const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const validateAnnouncementAudience = async (
    templeId: string,
    audienceType: AnnouncementAudience,
    audienceDetails: Record<string, unknown> | null | undefined
): Promise<Record<string, unknown>> => {
    const details = audienceDetails ?? {};
    if (audienceType === "specific_families") {
        const rawIds = Array.isArray(details.userIds) ? details.userIds : [];
        if (rawIds.length === 0 || rawIds.length > 500 || rawIds.some((id) => typeof id !== "string" || id.length > 80)) {
            throw ApiError.badRequest("Choose between 1 and 500 active family accounts from this temple.");
        }
        const userIds = [...new Set(rawIds as string[])];
        if (userIds.length !== rawIds.length) {
            throw ApiError.badRequest("The recipient list contains duplicates.");
        }
        const {rows} = await pool.query<{ id: string }>(
            `WITH accounts AS (
                 SELECT u.id::text AS id, u.role, u.status, u."templeId" AS temple_id
                 FROM public.users u
                 UNION ALL
                 SELECT u.id::text AS id, u.role, u.status, pt.id AS temple_id
                 FROM registration.users u
                          JOIN registration.temples rt ON rt.id = u.temple_id
                          JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             )
             SELECT id FROM accounts
             WHERE temple_id = $1 AND status = 'active' AND role = 'family-user'
               AND id = ANY ($2::text[])`,
            [templeId, userIds]
        );
        if (rows.length !== userIds.length) {
            throw ApiError.badRequest("Every selected recipient must be an active family account belonging to this temple.");
        }
        return {userIds};
    }
    if (audienceType === "village") {
        const village = typeof details.village === "string" ? details.village.trim() : "";
        if (!village || village.length > 150) {
            throw ApiError.badRequest("Select a village for this announcement.");
        }
        const {rowCount} = await pool.query(
            `SELECT 1
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt.id = $1
               AND u.status = 'active'
               AND u.role IN ('family-user', 'committee-member')
               AND LOWER(BTRIM(COALESCE(u.village, ''))) = LOWER($2)
             LIMIT 1`,
            [templeId, village]
        );
        if (!rowCount) throw ApiError.badRequest("The selected village has no active community accounts in this temple.");
        return {village};
    }
    return {};
};

const getUser = (req: Request) => {
    const user = (req as AuthedRequest).user;

    if (!user) {
        throw new ApiError(401, "Authentication required.");
    }

    return user;
};


const priorities: AnnouncementPriority[] = [
    "low",
    "normal",
    "high",
    "urgent",
];

const audiences: AnnouncementAudience[] = [
    "all_families",
    "committee",
    "village",
    "specific_families",
];

const statuses: AnnouncementStatus[] = [
    "draft",
    "scheduled",
    "published",
    "archived",
    "cancelled",
];

export const getAnnouncementAccess = async (req: Request, res: Response, next: NextFunction) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw ApiError.badRequest("Temple ID is required.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        res.status(200).json({
            success: true,
            data: {
                canView: permissions.manageAnnouncements !== "none",
                canManage: permissions.manageAnnouncements === "full" || permissions.manageAnnouncements === "ownTemple",
            },
        });
    } catch (error) {
        next(error);
    }
};

export const listAnnouncements = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const user = getUser(req);

        if (!templeId) {
            throw ApiError.badRequest("Temple ID is required.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementView(permissions);

        const announcements = (await Announcement.listByTemple(templeId)).filter((item) =>
            canViewAnnouncement(item, permissions.role, user.id, permissions.village)
        );
        const readIds = await AnnouncementRead.listReadAnnouncementIds(templeId, user.id);

        res.status(200).json({
            success: true,
            data: announcements.map((item) => ({
                ...(permissions.manageAnnouncements === "full" || permissions.manageAnnouncements === "ownTemple"
                    ? Announcement.publicAnnouncement(item)
                    : Announcement.publicAnnouncementForUser(item)),
                isRead: readIds.has(item.id),
            })),
        });
    } catch (error) {
        next(error);
    }
};

export const getAnnouncement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);
        const user = getUser(req);

        if (!templeId || !announcementId) {
            throw ApiError.badRequest(
                "Temple ID and announcement ID are required."
            );
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementView(permissions);

        const announcement = await Announcement.findById(
            templeId,
            announcementId
        );

        if (!announcement || !canViewAnnouncement(announcement, permissions.role, user.id, permissions.village)) {
            throw new ApiError(404, "Announcement not found.");
        }

        res.status(200).json({
            success: true,
            data: permissions.manageAnnouncements === "full" || permissions.manageAnnouncements === "ownTemple"
                ? Announcement.publicAnnouncement(announcement)
                : Announcement.publicAnnouncementForUser(announcement),
        });
    } catch (error) {
        next(error);
    }
};

export const listAnnouncementRecipients = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw ApiError.badRequest("Temple ID is required.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);
        const {rows} = await pool.query<{
            id: string;
            firstName: string;
            lastName: string;
            village: string | null;
        }>(
            `SELECT u.id::text AS id, u."firstName", u."lastName", NULL::text AS village
             FROM public.users u
             WHERE u."templeId" = $1 AND u.role = 'family-user' AND u.status = 'active'
             UNION ALL
             SELECT u.id::text AS id, u.first_name AS "firstName", u.last_name AS "lastName", u.village
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt.id = $1 AND u.role = 'family-user' AND u.status = 'active'
             ORDER BY "lastName", "firstName"
             LIMIT 500`,
            [templeId]
        );
        res.status(200).json({
            success: true,
            data: rows.map(({id, firstName, lastName, village}) => ({
                id,
                name: `${firstName} ${lastName}`.trim(),
                village,
            })),
        });
    } catch (error) {
        next(error);
    }
};

export const listAnnouncementVillages = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw ApiError.badRequest("Temple ID is required.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);
        const {rows} = await pool.query<{ village: string }>(
            `SELECT DISTINCT BTRIM(u.village) AS village
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
             WHERE pt.id = $1
               AND u.status = 'active'
               AND u.role IN ('family-user', 'committee-member')
               AND NULLIF(BTRIM(u.village), '') IS NOT NULL
             ORDER BY village`,
            [templeId]
        );
        res.status(200).json({success: true, data: rows.map((row) => row.village)});
    } catch (error) {
        next(error);
    }
};

export const createAnnouncement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const user = getUser(req);

        if (!templeId) {
            throw ApiError.badRequest("Temple ID is required.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementManage(permissions);

        const {
            title,
            content,
            priority,
            audienceType,
            audienceDetails,
            status,
            scheduledAt,
            expiresAt,
        } = req.body;

        if (
            typeof title !== "string" ||
            !title.trim() ||
            typeof content !== "string" ||
            !content.trim()
        ) {
            throw ApiError.badRequest(
                "Announcement title and content are required."
            );
        }

        if (title.trim().length > 200) {
            throw ApiError.badRequest(
                "Announcement title cannot exceed 200 characters."
            );
        }
        if (content.length > 10000) {
            throw ApiError.badRequest("Announcement content cannot exceed 10,000 characters.");
        }
        if (audienceDetails !== undefined && audienceDetails !== null && !isRecord(audienceDetails)) {
            throw ApiError.badRequest("Audience details must be an object.");
        }

        if (priority !== undefined && !priorities.includes(priority)) {
            throw ApiError.badRequest("Invalid announcement priority.");
        }

        if (
            audienceType !== undefined &&
            !audiences.includes(audienceType)
        ) {
            throw ApiError.badRequest("Invalid announcement audience.");
        }

        if (status !== undefined && !["draft", "scheduled", "published"].includes(status)) {
            throw ApiError.badRequest("Invalid announcement status.");
        }

        if (
            status === "published" &&
            scheduledAt &&
            new Date(scheduledAt).getTime() > Date.now()
        ) {
            throw ApiError.badRequest(
                "A future scheduled announcement cannot be published immediately."
            );
        }

        const scheduledDate = scheduledAt
            ? new Date(scheduledAt)
            : null;

        const expiryDate = expiresAt
            ? new Date(expiresAt)
            : null;

        if (
            (scheduledDate && Number.isNaN(scheduledDate.getTime())) ||
            (expiryDate && Number.isNaN(expiryDate.getTime()))
        ) {
            throw ApiError.badRequest("Invalid announcement date.");
        }

        if (status === "published" && expiryDate && expiryDate <= new Date()) {
            throw ApiError.badRequest("An announcement cannot be published after its expiry date.");
        }
        if (
            scheduledDate &&
            expiryDate &&
            expiryDate <= scheduledDate
        ) {
            throw ApiError.badRequest(
                "Expiry date must be later than the scheduled date."
            );
        }
        if (status === "scheduled" && (!scheduledDate || scheduledDate <= new Date())) {
            throw ApiError.badRequest("A scheduled announcement requires a future publication date.");
        }
        const nextAudienceType = (audienceType ?? "all_families") as AnnouncementAudience;
        const validatedAudienceDetails = await validateAnnouncementAudience(
            templeId,
            nextAudienceType,
            isRecord(audienceDetails) ? audienceDetails : null
        );

        const announcement = await Announcement.create({
            templeId,
            title: title.trim(),
            content: content.trim(),
            priority,
            audienceType: nextAudienceType,
            audienceDetails: validatedAudienceDetails,
            status: status ?? "draft",
            scheduledAt: scheduledDate,
            publishedAt: status === "published" ? new Date() : null,
            expiresAt: expiryDate,
            createdByUserId: user.id,
        });
        if (announcement.status === "published") {
            try {
                await notifyPublishedAnnouncement({
                    templeId,
                    announcementId: announcement.id,
                    title: announcement.title,
                    content: announcement.content,
                    audienceType: announcement.audienceType,
                    audienceDetails: announcement.audienceDetails,
                });
                await Announcement.markDispatchCompleted(templeId, announcement.id);
            } catch (notificationError) {
                console.error("Published announcement notification dispatch failed:", notificationError);
            }
        }
        await logCommunicationAudit({
            req, templeId, entity: "Announcement", entityId: announcement.id,
            name: announcement.title,
            action: announcement.status === "published" ? "Published" : announcement.status === "scheduled" ? "Scheduled" : "Created",
            status: announcement.status,
        });

        res.status(201).json({
            success: true,
            message: "Announcement created successfully.",
            data: Announcement.publicAnnouncement(announcement),
        });
    } catch (error) {
        next(error);
    }
};

export const updateAnnouncement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);
        const user = getUser(req);

        if (!templeId || !announcementId) {
            throw ApiError.badRequest(
                "Temple ID and announcement ID are required."
            );
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementManage(permissions);

        const existing = await Announcement.findById(
            templeId,
            announcementId
        );

        if (!existing) {
            throw new ApiError(404, "Announcement not found.");
        }
        if (!isEditableAnnouncement(existing.status)) {
            throw ApiError.conflict("Cancelled and archived announcements are read-only.");
        }

        const {
            title,
            content,
            priority,
            audienceType,
            audienceDetails,
            status,
            scheduledAt,
            expiresAt,
        } = req.body;

        if (title !== undefined &&
            (typeof title !== "string" || !title.trim())) {
            throw ApiError.badRequest("Announcement title cannot be empty.");
        }

        if (content !== undefined &&
            (typeof content !== "string" || !content.trim())) {
            throw ApiError.badRequest("Announcement content cannot be empty.");
        }
        if (content !== undefined && content.length > 10000) {
            throw ApiError.badRequest("Announcement content cannot exceed 10,000 characters.");
        }
        if (audienceDetails !== undefined && audienceDetails !== null && !isRecord(audienceDetails)) {
            throw ApiError.badRequest("Audience details must be an object.");
        }

        if (title !== undefined && title.trim().length > 200) {
            throw ApiError.badRequest(
                "Announcement title cannot exceed 200 characters."
            );
        }

        if (priority !== undefined && !priorities.includes(priority)) {
            throw ApiError.badRequest("Invalid announcement priority.");
        }

        if (
            audienceType !== undefined &&
            !audiences.includes(audienceType)
        ) {
            throw ApiError.badRequest("Invalid announcement audience.");
        }

        if (status !== undefined && !statuses.includes(status)) {
            throw ApiError.badRequest("Invalid announcement status.");
        }
        if (status === "cancelled") {
            throw ApiError.badRequest("Use the cancellation action and provide a reason.");
        }

        const scheduledDate =
            status === "published" && existing.status === "scheduled" && scheduledAt === undefined
                ? null
                : scheduledAt === undefined
                    ? existing.scheduledAt
                    : scheduledAt === null
                        ? null
                        : new Date(scheduledAt);

        const expiryDate =
            expiresAt === undefined
                ? existing.expiresAt
                : expiresAt === null
                    ? null
                    : new Date(expiresAt);

        if (
            (scheduledDate && Number.isNaN(scheduledDate.getTime())) ||
            (expiryDate && Number.isNaN(expiryDate.getTime()))
        ) {
            throw ApiError.badRequest("Invalid announcement date.");
        }

        if (
            scheduledDate &&
            expiryDate &&
            expiryDate <= scheduledDate
        ) {
            throw ApiError.badRequest(
                "Expiry date must be later than the scheduled date."
            );
        }

        const nextStatus = status ?? existing.status;
        if (!canTransitionAnnouncement(existing.status, nextStatus)) {
            throw ApiError.conflict(`An announcement cannot move from ${existing.status} to ${nextStatus}.`);
        }
        const nextAudienceType = (audienceType ?? existing.audienceType) as AnnouncementAudience;
        const nextAudienceDetails = audienceDetails === undefined
            ? existing.audienceDetails
            : audienceDetails;
        if (nextStatus === "scheduled" && (!scheduledDate || scheduledDate <= new Date())) {
            throw ApiError.badRequest("A scheduled announcement requires a future publication date.");
        }
        if (nextStatus === "published" && scheduledDate && scheduledDate > new Date()) {
            throw ApiError.badRequest("A future scheduled announcement cannot be published immediately.");
        }
        if (nextStatus === "published" && expiryDate && expiryDate <= new Date()) {
            throw ApiError.badRequest("An announcement cannot be published after its expiry date.");
        }
        const validatedAudienceDetails = await validateAnnouncementAudience(
            templeId,
            nextAudienceType,
            isRecord(nextAudienceDetails) ? nextAudienceDetails : null
        );

        const publishedAt =
            nextStatus === "published"
                ? existing.publishedAt ?? new Date()
                : existing.publishedAt;

        const announcement = await Announcement.update(
            templeId,
            announcementId,
            {
                title: title?.trim(),
                content: content?.trim(),
                priority,
                audienceType: nextAudienceType,
                audienceDetails: validatedAudienceDetails,
                status,
                scheduledAt: scheduledDate,
                publishedAt,
                expiresAt: expiryDate,
                updatedByUserId: user.id,
                expectedStatus: existing.status,
            }
        );

        if (!announcement) {
            throw ApiError.conflict("The announcement changed while you were editing it. Reload and try again.");
        }
        if (announcement.status === "published" && announcement.dispatchCompletedAt === null && announcement.notificationDispatchType) {
            try {
                const isUpdate = announcement.notificationDispatchType.startsWith("announcement_update:");
                await notifyCommunicationAudience({
                    templeId,
                    entityType: announcement.notificationDispatchType,
                    entityId: announcement.id,
                    title: isUpdate ? `Announcement updated: ${announcement.title}` : announcement.title,
                    content: isUpdate ? "This announcement has been updated. Open it to see the current details." : announcement.content,
                    audienceType: announcement.audienceType,
                    audienceDetails: announcement.audienceDetails,
                });
                await Announcement.markDispatchCompleted(templeId, announcement.id);
            } catch (notificationError) {
                console.error("Published announcement notification dispatch failed:", notificationError);
            }
        }
        const auditAction = existing.status !== announcement.status
            ? announcement.status === "published" ? "Published"
                : announcement.status === "scheduled" ? "Scheduled"
                    : announcement.status === "cancelled" ? "Cancelled"
                        : announcement.status === "archived" ? "Archived" : "Updated"
            : "Updated";
        await logCommunicationAudit({
            req, templeId, entity: "Announcement", entityId: announcement.id,
            name: announcement.title, action: auditAction, status: announcement.status,
        });

        res.status(200).json({
            success: true,
            message: "Announcement updated successfully.",
            data: Announcement.publicAnnouncement(announcement),
        });
    } catch (error) {
        next(error);
    }
};

export const cancelAnnouncement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);
        const user = getUser(req);
        if (!templeId || !announcementId) throw ApiError.badRequest("Temple ID and announcement ID are required.");

        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);

        const existing = await Announcement.findById(templeId, announcementId);
        if (!existing) throw new ApiError(404, "Announcement not found.");
        if (!canTransitionAnnouncement(existing.status, "cancelled") || existing.status === "cancelled") {
            throw ApiError.conflict(`An announcement in ${existing.status} status cannot be cancelled.`);
        }
        const reason = normalizeCancellationReason(req.body?.reason);
        if (!reason) {
            throw ApiError.badRequest("Enter a cancellation reason between 10 and 500 characters.");
        }

        const announcement = await Announcement.cancel(
            templeId, announcementId, reason, user.id, existing.status
        );
        if (!announcement) throw ApiError.conflict("The announcement changed while you were cancelling it. Reload and try again.");

        if (announcement.publishedAt) {
            try {
                await notifyCancelledAnnouncement({
                    templeId,
                    announcementId: announcement.id,
                    title: announcement.title,
                    audienceType: announcement.audienceType,
                    audienceDetails: announcement.audienceDetails,
                    cancellationReason: announcement.cancellationReason ?? reason,
                });
                await Announcement.markCancellationDispatchCompleted(templeId, announcement.id);
            } catch (notificationError) {
                // The scheduler retries this outbox item; cancellation remains durable.
                console.error("Announcement cancellation notification dispatch failed:", notificationError);
            }
        }

        await logCommunicationAudit({
            req, templeId, entity: "Announcement", entityId: announcement.id,
            name: announcement.title, action: "Cancelled", status: announcement.status,
            reason: `Announcement cancelled. Reason: ${announcement.cancellationReason}`,
        });
        res.status(200).json({
            success: true,
            message: "Announcement cancelled and retained in history.",
            data: Announcement.publicAnnouncement(announcement),
        });
    } catch (error) {
        next(error);
    }
};

export const deleteAnnouncement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);

        if (!templeId || !announcementId) {
            throw ApiError.badRequest(
                "Temple ID and announcement ID are required."
            );
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementManage(permissions);

        const existing = await Announcement.findById(templeId, announcementId);
        if (!existing) throw new ApiError(404, "Announcement not found.");
        if (existing.status !== "draft") {
            throw ApiError.conflict("Only draft announcements may be permanently deleted. Use cancellation or archiving to preserve their history.");
        }
        const attachments = await AnnouncementAttachment.listByAnnouncement(
            announcementId,
            templeId
        );
        const deleted = await Announcement.remove(
            templeId,
            announcementId
        );

        if (!deleted) {
            throw new ApiError(404, "Announcement not found.");
        }
        await logCommunicationAudit({
            req, templeId, entity: "Announcement", entityId: announcementId,
            name: existing.title, action: "Deleted", status: "deleted",
        });
        for (const attachment of attachments) {
            const filePath = resolveAnnouncementAttachmentPath(attachment.fileUrl);
            try {
                await unlink(filePath);
            } catch (cleanupError) {
                console.warn("Could not remove deleted announcement attachment file:", cleanupError);
            }
        }

        res.status(200).json({
            success: true,
            message: "Announcement deleted successfully.",
        });
    } catch (error) {
        next(error);
    }
};
