
import type { Request, Response, NextFunction } from "express";
import ApiError from "../utils/errors.js";
import type { AuthedRequest } from "../middleware/auth.js";
import { resolveCommunicationPermissions } from "../middleware/communicationPermissions.js";
import * as Notification from "../models/Notification.js";
import * as AnnouncementRead from "../models/AnnouncementRead.js";
import pool from "../config/database.js";
import {requireAnnouncementManage, requireAnnouncementView} from "../middleware/communicationPermissions.js";
import {mailConfigured} from "../utils/mailer.js";

const getRouteParam = (
    value: string | string[] | undefined
): string => Array.isArray(value) ? value[0] : value ?? "";

const getUser = (req: Request) => {
    const user = (req as AuthedRequest).user;

    if (!user) {
        throw new ApiError(401, "Authentication required.");
    }

    return user;
};

// GET: Temple-scoped delivery log for users who may manage announcements.
export const listNotificationManagement = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        if (!templeId) throw new ApiError(400, "Temple ID is required.");

        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);

        const [totalsResult, channelsResult, recentResult] = await Promise.all([
            pool.query(
                `SELECT COUNT(*)::int AS all,
                        COUNT(*) FILTER (WHERE "channel" = 'in_app' AND "status" <> 'read')::int AS unread,
                        COUNT(*) FILTER (WHERE "status" = 'failed')::int AS failed,
                        COUNT(*) FILTER (WHERE "status" IN ('sent', 'delivered', 'read'))::int AS delivered
                 FROM public.communication_notifications WHERE "templeId" = $1`,
                [templeId]
            ),
            pool.query(
                `SELECT "channel", COUNT(*)::int AS count,
                        COUNT(*) FILTER (WHERE "status" = 'failed')::int AS failed
                 FROM public.communication_notifications WHERE "templeId" = $1
                 GROUP BY "channel" ORDER BY "channel"`,
                [templeId]
            ),
            pool.query(
                `SELECT n."id", n."templeId", n."recipientUserId", n."channel", n."title", n."message",
                        n."relatedEntityType", n."relatedEntityId", n."status", n."scheduledAt", n."sentAt", n."readAt", n."createdAt",
                        delivery."provider" AS "deliveryProvider", delivery."status" AS "deliveryStatus",
                        delivery."errorMessage" AS "deliveryError", delivery."attemptCount" AS "deliveryAttempts"
                 FROM public.communication_notifications n
                 LEFT JOIN LATERAL (
                    SELECT d."provider", d."status", d."errorMessage", d."attemptCount"
                    FROM public.notification_deliveries d
                    WHERE d."notificationId" = n."id"
                    ORDER BY d."createdAt" DESC LIMIT 1
                 ) delivery ON TRUE
                 WHERE n."templeId" = $1
                 ORDER BY n."createdAt" DESC LIMIT 100`,
                [templeId]
            ),
        ]);
        res.status(200).json({
            success: true,
            data: {
                totals: totalsResult.rows[0],
                channels: channelsResult.rows,
                recent: recentResult.rows,
                providers: {
                    in_app: true,
                    email: mailConfigured(),
                    sms: false,
                    whatsapp: false,
                    push: false,
                },
            },
        });
    } catch (error) {
        next(error);
    }
};

// GET: Logged-in user's notifications
export const listNotifications = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);

        if (!templeId) {
            throw new ApiError(400, "Temple ID is required.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const notifications = await Notification.listByRecipient(
            templeId,
            user.id
        );

        res.status(200).json({
            success: true,
            count: notifications.length,
            data: notifications,
        });
    } catch (error) {
        next(error);
    }
};

// GET: Single notification
export const getNotification = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const notificationId = getRouteParam(req.params.notificationId);

        if (!templeId || !notificationId) {
            throw new ApiError(400, "Required route parameters are missing.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const notification = await Notification.findById(
            notificationId,
            templeId
        );

        if (
            !notification ||
            notification.recipientUserId !== user.id ||
            notification.channel !== "in_app"
        ) {
            throw new ApiError(404, "Notification not found.");
        }

        res.status(200).json({
            success: true,
            data: notification,
        });
    } catch (error) {
        next(error);
    }
};

// PATCH: Mark own notification as read
export const markNotificationAsRead = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const notificationId = getRouteParam(req.params.notificationId);

        if (!templeId || !notificationId) {
            throw new ApiError(400, "Required route parameters are missing.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        const existing = await Notification.findById(notificationId, templeId);
        if (!existing || existing.recipientUserId !== user.id || existing.channel !== "in_app") {
            throw new ApiError(404, "Notification not found.");
        }
        let notification: Notification.Notification | null;
        if (existing.relatedEntityType === "announcement" && existing.relatedEntityId) {
            await AnnouncementRead.markAsReadAndSyncNotifications(existing.relatedEntityId, templeId, user.id);
            notification = await Notification.findById(notificationId, templeId);
        } else {
            notification = await Notification.markAsRead(notificationId, templeId, user.id);
        }
        if (!notification) throw new ApiError(404, "Notification not found.");

        res.status(200).json({
            success: true,
            message: "Notification marked as read.",
            data: notification,
        });
    } catch (error) {
        next(error);
    }
};
