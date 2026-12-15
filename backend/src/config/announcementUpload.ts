import multer from "multer";
import path from "node:path";
import {randomUUID} from "node:crypto";
import {mkdirSync} from "node:fs";
import {uploadDirFor} from "./paths.js";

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

    filename: (_req, file, callback) => {
        const extension = path.extname(file.originalname).toLowerCase();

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
        callback(
            new Error("Only JPEG, PNG, WebP and PDF files are allowed.")
        );
        return;
    }

    callback(null, true);
};

export const announcementUpload = multer({
    storage,
    fileFilter,
    limits: {
        fileSize: 5 * 1024 * 1024,
        files: 5,
    },
});