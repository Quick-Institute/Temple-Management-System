
import { Router } from "express";
import { auth } from "../middleware/auth.js";

import {
    listNotifications,
    getNotification,
    markNotificationAsRead,
} from "../controllers/notification.controller.js";

const router = Router();

// Get logged-in user's notifications
router.get(
    "/temples/:templeId/notifications",
    auth,
    listNotifications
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

export default router;
