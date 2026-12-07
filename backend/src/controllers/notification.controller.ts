
import type { Request, Response, NextFunction } from "express";
import ApiError from "../utils/errors.js";
import type { AuthedRequest } from "../middleware/auth.js";
import { resolveCommunicationPermissions } from "../middleware/communicationPermissions.js";
import * as Notification from "../models/Notification.js";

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

        await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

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

        await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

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

        await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        const notification = await Notification.markAsRead(
            notificationId,
            templeId,
            user.id
        );

        if (!notification) {
            throw new ApiError(404, "Notification not found.");
        }

        res.status(200).json({
            success: true,
            message: "Notification marked as read.",
            data: notification,
        });
    } catch (error) {
        next(error);
    }
};
