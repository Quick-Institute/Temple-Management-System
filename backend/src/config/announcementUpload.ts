import multer from "multer";
import path from "node:path";
import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { uploadDirFor } from "./paths.js";
import type { ErrorRequestHandler } from "express";
import ApiError from "../utils/errors.js";
import type {AuthedRequest} from "../middleware/auth.js";
import {announcementUploadFilename, isValidAnnouncementUploadIdentity} from "../services/announcementUploadIdempotency.js";
import {
    ANNOUNCEMENT_MAX_FILES,
    ANNOUNCEMENT_MAX_FILE_SIZE_BYTES,
} from "../services/announcementFileValidation.js";

/*
 * Attachments are written to disk, which is fine locally and inside /tmp on Vercel - but /tmp does
 * not survive a cold start, so a hosted deployment should move these to Cloudinary or a bucket.
 * DEPLOYMENT.md says the same in one line.
 */
const uploadDirectory = uploadDirFor("announcements");

// Ensure upload directory exists.
mkdirSync(uploadDirectory, {recursive: true});

const allowedMimeTypes = [
    "image/jpeg",
    "image/png",
    "image/webp",
    "application/pdf",
];

const allowedExtensions = [
    ".jpg",
    ".jpeg",
    ".png",
    ".webp",
    ".pdf",
];

const storage = multer.diskStorage({
    destination: (_req, _file, callback) => {
        callback(null, uploadDirectory);
    },

    filename: (req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();
        const uploadIdHeader: unknown = req.headers["x-upload-id"];
        const contentHashHeader: unknown = req.headers["x-upload-content-sha256"];
        if (
            (uploadIdHeader !== undefined && typeof uploadIdHeader !== "string") ||
            (contentHashHeader !== undefined && typeof contentHashHeader !== "string")
        ) {
            callback(ApiError.badRequest("The attachment retry token is invalid."), "");
            return;
        }
        const uploadId = typeof uploadIdHeader === "string" ? uploadIdHeader.trim() : "";
        const contentHash = typeof contentHashHeader === "string" ? contentHashHeader.trim() : "";
        if (uploadId || contentHash) {
            const user = (req as AuthedRequest).user;
            const identity = {
                templeId: String(req.params.templeId ?? ""),
                announcementId: String(req.params.announcementId ?? ""),
                userId: user?.id ?? "",
                uploadId,
                contentHash,
                originalName: file.originalname,
            };
            if (!user || !isValidAnnouncementUploadIdentity(identity)) {
                callback(ApiError.badRequest("The attachment retry token is invalid."), "");
                return;
            }
            callback(null, announcementUploadFilename(identity));
            return;
        }
        callback(null, `${randomUUID()}${extension}`);
    },
});

const fileFilter: multer.Options["fileFilter"] = (
    _req,
    file,
    callback
) => {
    const extension = path.extname(file.originalname).toLowerCase();

    if (
        !allowedMimeTypes.includes(file.mimetype) ||
        !allowedExtensions.includes(extension)
    ) {
        callback(ApiError.badRequest("Only JPEG, PNG, WebP and PDF files are allowed."));
        return;
    }

    callback(null, true);
};

export const announcementUpload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: ANNOUNCEMENT_MAX_FILE_SIZE_BYTES,
        files: ANNOUNCEMENT_MAX_FILES,
    },
});

export const announcementUploadErrorHandler: ErrorRequestHandler = (error, _req, _res, next) => {
    if (error instanceof multer.MulterError) {
        const message = error.code === "LIMIT_FILE_SIZE"
            ? "Each attachment must be no larger than 5 MB."
            : error.code === "LIMIT_FILE_COUNT"
                ? "You can attach at most five files at a time."
                : "The attachment upload is invalid.";
        next(ApiError.badRequest(message));
        return;
    }
    next(error);
};
