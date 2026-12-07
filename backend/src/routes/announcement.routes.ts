
import { Router } from "express";
import { auth } from "../middleware/auth.js";

import {
    listAnnouncements,
    getAnnouncement,
    createAnnouncement,
    updateAnnouncement,
    deleteAnnouncement,
} from "../controllers/announcement.controller.js";

import {
    markAnnouncementAsRead,
    getAnnouncementReadStatus,
} from "../controllers/announcementRead.controller.js";

import { announcementUpload } from "../config/announcementUpload.js";

import {
    uploadAnnouncementAttachments,
    listAnnouncementAttachments,
    downloadAnnouncementAttachment,
    deleteAnnouncementAttachment,
} from "../controllers/announcementAttachment.controller.js";

const router = Router();

// Announcement Management

router.get(
    "/temples/:templeId/announcements",
    auth,
    listAnnouncements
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

// Announcement Attachments

router.post(
    "/temples/:templeId/announcements/:announcementId/attachments",
    auth,
    announcementUpload.array("files", 5),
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
