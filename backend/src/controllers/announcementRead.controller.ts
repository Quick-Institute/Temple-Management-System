
import type { Response, NextFunction } from "express";
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import type { AuthedRequest } from "../middleware/auth.js";
import {
    resolveCommunicationPermissions,
    requireAnnouncementView,
} from "../middleware/communicationPermissions.js";
import * as AnnouncementRead from "../models/AnnouncementRead.js";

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
    templeId: string
): Promise<void> => {
    const { rows } = await pool.query(
        `SELECT 1
         FROM public.communication_announcements
         WHERE "id" = $1
           AND "templeId" = $2
         LIMIT 1`,
        [announcementId, templeId]
    );

    if (rows.length === 0) {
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

        await verifyAnnouncement(announcementId, templeId);

        const readRecord = await AnnouncementRead.markAsRead(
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

        await verifyAnnouncement(announcementId, templeId);

        const readRecord =
            await AnnouncementRead.findByAnnouncementAndUser(
                announcementId,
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
