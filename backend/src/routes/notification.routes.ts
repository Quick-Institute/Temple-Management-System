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

/*
 * The limiter is registered with router.use, so it runs before the auth
 * middleware on every route below. Throttling must happen before any
 * authorization work, otherwise each unauthenticated request still pays the
 * full cost of a token check (CodeQL: js/missing-rate-limiting).
 */
router.use(notificationLimiter);

// Get logged-in user's notifications
router.get(
    "/temples/:templeId/notifications/unread-count",
    auth,
    getUnreadNotificationCount
);

router.get(
    "/temples/:templeId/notifications",
    auth,
    listNotifications
);

// Temple-scoped delivery dashboard (manager permission required in controller).
router.get(
    "/temples/:templeId/notifications/management",
    auth,
    listNotificationManagement
);

router.get("/temples/:templeId/notifications/management/analytics", auth, getNotificationAnalytics);

router.get(
    "/temples/:templeId/notifications/management/:sourceType/:sourceId/attempts",
    auth,
    listNotificationDispatchAttempts
);

router.get(
    "/temples/:templeId/notifications/management/:sourceType/:sourceId/recipients",
    auth,
    listNotificationRecipients
);

router.patch(
    "/temples/:templeId/notifications/read-all",
    auth,
    markAllNotificationsAsRead
);

// Get a single notification
router.get(
    "/temples/:templeId/notifications/:notificationId",
    auth,
    getNotification
);

// Mark notification as read
router.patch(
    "/temples/:templeId/notifications/:notificationId/read",
    auth,
    markNotificationAsRead
);

router.patch(
    "/temples/:templeId/notifications/:notificationId/unread",
    auth,
    markNotificationAsUnread
);

export default router;
