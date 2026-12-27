import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { auth } from "../middleware/auth.js";

import {
    listNotifications,
    getNotification,
    markNotificationAsRead,
    markNotificationAsUnread,
    listNotificationManagement,
    markAllNotificationsAsRead,
    listNotificationDispatchAttempts,
    listNotificationRecipients,
    getUnreadNotificationCount,
    getNotificationAnalytics,
} from "../controllers/notification.controller.js";

const router = Router();

const notificationLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to notification service. Please try again later.",
    },
});

// Get logged-in user's notifications
router.get(
    "/temples/:templeId/notifications/unread-count",
    notificationLimiter,
    auth,
    getUnreadNotificationCount
);

router.get(
    "/temples/:templeId/notifications",
    notificationLimiter,
    auth,
    listNotifications
);

// Temple-scoped delivery dashboard (manager permission required in controller).
router.get(
    "/temples/:templeId/notifications/management",
    notificationLimiter,
    auth,
    listNotificationManagement
);

router.get("/temples/:templeId/notifications/management/analytics", notificationLimiter, auth, getNotificationAnalytics);

router.get(
    "/temples/:templeId/notifications/management/:sourceType/:sourceId/attempts",
    notificationLimiter,
    auth,
    listNotificationDispatchAttempts
);

router.get(
    "/temples/:templeId/notifications/management/:sourceType/:sourceId/recipients",
    notificationLimiter,
    auth,
    listNotificationRecipients
);

router.patch(
    "/temples/:templeId/notifications/read-all",
    notificationLimiter,
    auth,
    markAllNotificationsAsRead
);

// Get a single notification
router.get(
    "/temples/:templeId/notifications/:notificationId",
    notificationLimiter,
    auth,
    getNotification
);

// Mark notification as read
router.patch(
    "/temples/:templeId/notifications/:notificationId/read",
    notificationLimiter,
    auth,
    markNotificationAsRead
);

router.patch(
    "/temples/:templeId/notifications/:notificationId/unread",
    notificationLimiter,
    auth,
    markNotificationAsUnread
);

export default router;
