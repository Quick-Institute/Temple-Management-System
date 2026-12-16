
import type { Response, NextFunction } from "express";
import ApiError from "../utils/errors.js";
import type { AuthedRequest } from "../middleware/auth.js";
import {
    resolveCommunicationPermissions,
    requireAnnouncementView,
    requireAnnouncementManage,
} from "../middleware/communicationPermissions.js";
import * as AnnouncementRead from "../models/AnnouncementRead.js";
import * as Announcement from "../models/Announcement.js";
import {canViewAnnouncement} from "../services/communicationAudience.js";

const getUser = (req: AuthedRequest) => {
    if (!req.user) {
        throw new ApiError(401, "Authentication required.");
    }

    return req.user;
};

const getRouteParam = (value: string | string[] | undefined): string => {
    return Array.isArray(value) ? value[0] : value ?? "";
};

const getParams = (req: AuthedRequest) => {
    const templeId = getRouteParam(req.params.templeId);
    const announcementId = getRouteParam(req.params.announcementId);

    if (!templeId || !announcementId) {
        throw new ApiError(
            400,
            "Temple ID and announcement ID are required."
        );
    }

    return { templeId, announcementId };
};

const verifyAnnouncement = async (
    announcementId: string,
    templeId: string,
    role: string,
    userId: string,
    userVillage?: string | null
): Promise<void> => {
    const announcement = await Announcement.findById(templeId, announcementId);
    if (!announcement || !canViewAnnouncement(announcement, role, userId, userVillage)) {
        throw new ApiError(404, "Announcement not found.");
    }
};

export const markAnnouncementAsRead = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const user = getUser(req);
        const { templeId, announcementId } = getParams(req);

        const permissions = await resolveCommunicationPermissions(
            req,
            templeId
        );

        requireAnnouncementView(permissions);

        await verifyAnnouncement(announcementId, templeId, permissions.role, user.id, permissions.village);

        const readRecord = await AnnouncementRead.markAsReadAndSyncNotifications(
            announcementId,
            templeId,
            user.id
        );

        res.status(200).json({
            success: true,
            message: "Announcement marked as read.",
            data: readRecord,
        });
    } catch (error) {
        next(error);
    }
};

export const getAnnouncementReadStatus = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const user = getUser(req);
        const { templeId, announcementId } = getParams(req);

        const permissions = await resolveCommunicationPermissions(
            req,
            templeId
        );

        requireAnnouncementView(permissions);

        await verifyAnnouncement(announcementId, templeId, permissions.role, user.id, permissions.village);

        const readRecord =
            await AnnouncementRead.findByAnnouncementAndUser(
                announcementId,
                templeId,
                user.id
            );

        res.status(200).json({
            success: true,
            data: {
                isRead: Boolean(readRecord),
                readAt: readRecord?.readAt ?? null,
            },
        });
    } catch (error) {
        next(error);
    }
};

/** Read receipts are visible only to administrators authorized to manage this temple's notices. */
export const listAnnouncementReadReceipts = async (
    req: AuthedRequest,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        getUser(req);
        const {templeId, announcementId} = getParams(req);
        const permissions = await resolveCommunicationPermissions(req, templeId);
        requireAnnouncementManage(permissions);
        const announcement = await Announcement.findById(templeId, announcementId);
        if (!announcement) throw new ApiError(404, "Announcement not found.");
        const eligibleRecipientIds = await AnnouncementRead.listEligibleRecipientIds(
            templeId, announcement.audienceType, announcement.audienceDetails
        );
        const reads = await AnnouncementRead.listReadDetailsByAnnouncement(
            announcementId, templeId, eligibleRecipientIds
        );
        res.status(200).json({
            success: true,
            count: reads.length,
            counts: {
                eligible: eligibleRecipientIds.length,
                read: reads.length,
                unread: Math.max(0, eligibleRecipientIds.length - reads.length),
            },
            data: reads,
        });
    } catch (error) {
        next(error);
    }
};
