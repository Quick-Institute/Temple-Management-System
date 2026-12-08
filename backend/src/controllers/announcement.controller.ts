
import type { NextFunction, Request, Response } from "express";
import {
    resolveCommunicationPermissions,
    requireAnnouncementView,
    requireAnnouncementManage,
} from "../middleware/communicationPermissions.js";
import ApiError from "../utils/errors.js";
import * as Announcement from "../models/Announcement.js";
import type {
    AnnouncementPriority,
    AnnouncementAudience,
    AnnouncementStatus,
} from "../models/Announcement.js";
import type { AuthedRequest } from "../middleware/auth.js";

const getRouteParam = (value: string | string[] | undefined): string => {
    return Array.isArray(value) ? value[0] : value ?? "";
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

        const announcements = await Announcement.listByTemple(templeId);

        res.status(200).json({
            success: true,
            data: announcements.map(Announcement.publicAnnouncement),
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

        if (!announcement) {
            throw new ApiError(404, "Announcement not found.");
        }

        res.status(200).json({
            success: true,
            data: Announcement.publicAnnouncement(announcement),
        });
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

        if (
            scheduledDate &&
            expiryDate &&
            expiryDate <= scheduledDate
        ) {
            throw ApiError.badRequest(
                "Expiry date must be later than the scheduled date."
            );
        }

        const announcement = await Announcement.create({
            templeId,
            title: title.trim(),
            content: content.trim(),
            priority,
            audienceType,
            audienceDetails,
            status: status ?? "draft",
            scheduledAt: scheduledDate,
            publishedAt: status === "published" ? new Date() : null,
            expiresAt: expiryDate,
            createdByUserId: user.id,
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

        const scheduledDate =
            scheduledAt === undefined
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
                audienceType,
                audienceDetails,
                status,
                scheduledAt: scheduledDate,
                publishedAt,
                expiresAt: expiryDate,
                updatedByUserId: user.id,
            }
        );

        if (!announcement) {
            throw new ApiError(404, "Announcement not found.");
        }

        res.status(200).json({
            success: true,
            message: "Announcement updated successfully.",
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

        const deleted = await Announcement.remove(
            templeId,
            announcementId
        );

        if (!deleted) {
            throw new ApiError(404, "Announcement not found.");
        }

        res.status(200).json({
            success: true,
            message: "Announcement deleted successfully.",
        });
    } catch (error) {
        next(error);
    }
};

