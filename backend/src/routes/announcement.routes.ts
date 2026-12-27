import { Router } from "express";
import { rateLimit } from "express-rate-limit";
import { auth } from "../middleware/auth.js";

import {
    getAnnouncementAccess,
    listAnnouncements,
    getAnnouncement,
    createAnnouncement,
    updateAnnouncement,
    cancelAnnouncement,
    deleteAnnouncement,
    listAnnouncementRecipients,
    listAnnouncementVillages,
} from "../controllers/announcement.controller.js";

import {
    markAnnouncementAsRead,
    getAnnouncementReadStatus,
    listAnnouncementReadReceipts,
} from "../controllers/announcementRead.controller.js";

import { announcementUpload, announcementUploadErrorHandler } from "../config/announcementUpload.js";

import {
    uploadAnnouncementAttachments,
    listAnnouncementAttachments,
    downloadAnnouncementAttachment,
    deleteAnnouncementAttachment,
    authorizeAnnouncementAttachmentUpload,
} from "../controllers/announcementAttachment.controller.js";

const router = Router();

const announcementLimiter = rateLimit({
    windowMs: 15 * 60 * 1000,
    limit: 300,
    standardHeaders: true,
    legacyHeaders: false,
    message: {
        success: false,
        message: "Too many requests to announcement service. Please try again later.",
    },
});

/*
 * The limiter is registered with router.use, so it runs before the auth
 * middleware on every route below. Throttling must happen before any
 * authorization work, otherwise each unauthenticated request still pays the
 * full cost of a token check, and attachment routes also touch the file
 * system (CodeQL: js/missing-rate-limiting).
 */
router.use(announcementLimiter);

// Announcement Management

router.get(
    "/temples/:templeId/announcements/access",
    auth,
    getAnnouncementAccess
);

router.get(
    "/temples/:templeId/announcements",
    auth,
    listAnnouncements
);

router.get(
    "/temples/:templeId/announcements/recipients",
    auth,
    listAnnouncementRecipients
);

router.get(
    "/temples/:templeId/announcements/villages",
    auth,
    listAnnouncementVillages
);

router.get(
    "/temples/:templeId/announcements/:announcementId",
    auth,
    getAnnouncement
);

router.post(
    "/temples/:templeId/announcements",
    auth,
    createAnnouncement
);

router.patch(
    "/temples/:templeId/announcements/:announcementId",
    auth,
    updateAnnouncement
);

router.post(
    "/temples/:templeId/announcements/:announcementId/cancel",
    auth,
    cancelAnnouncement
);

router.delete(
    "/temples/:templeId/announcements/:announcementId",
    auth,
    deleteAnnouncement
);

// Announcement Read Tracking

router.post(
    "/temples/:templeId/announcements/:announcementId/read",
    auth,
    markAnnouncementAsRead
);

router.get(
    "/temples/:templeId/announcements/:announcementId/read",
    auth,
    getAnnouncementReadStatus
);

router.get(
    "/temples/:templeId/announcements/:announcementId/reads",
    auth,
    listAnnouncementReadReceipts
);

// Announcement Attachments

router.post(
    "/temples/:templeId/announcements/:announcementId/attachments",
    auth,
    authorizeAnnouncementAttachmentUpload,
    announcementUpload.array("files", 5),
    announcementUploadErrorHandler,
    uploadAnnouncementAttachments
);

router.get(
    "/temples/:templeId/announcements/:announcementId/attachments",
    auth,
    listAnnouncementAttachments
);

router.get(
    "/temples/:templeId/announcements/:announcementId/attachments/:attachmentId/download",
    auth,
    downloadAnnouncementAttachment
);

router.delete(
    "/temples/:templeId/announcements/:announcementId/attachments/:attachmentId",
    auth,
    deleteAnnouncementAttachment
);

export default router;
