import path from "node:path";
import {uploadDirFor} from "../config/paths.js";
import ApiError from "../utils/errors.js";

const SAFE_UPLOAD_FILENAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,200}\.(?:jpe?g|png|webp|pdf)$/i;

/**
 * Resolve an attachment URL to a file inside the announcement upload directory.
 * The basename allow-list prevents a database value from escaping that directory.
 */
export const resolveAnnouncementAttachmentPath = (fileUrl: string): string => {
    const fileName = path.basename(fileUrl);
    if (!SAFE_UPLOAD_FILENAME.test(fileName)) {
        throw ApiError.notFound("Attachment file not found.");
    }

    const uploadDirectory = path.resolve(uploadDirFor("announcements"));
    const filePath = path.resolve(uploadDirectory, fileName);
    if (!filePath.startsWith(`${uploadDirectory}${path.sep}`)) {
        throw ApiError.notFound("Attachment file not found.");
    }

    return filePath;
};

/** Resolve the path Multer supplied for an upload, constrained to the announcement upload directory. */
export const resolveAnnouncementUploadedFilePath = (uploadedPath: string): string => {
    const fileName = path.basename(uploadedPath);
    if (!SAFE_UPLOAD_FILENAME.test(fileName)) {
        throw ApiError.badRequest("The attachment upload path is invalid.");
    }

    const uploadDirectory = path.resolve(uploadDirFor("announcements"));
    const filePath = path.resolve(uploadDirectory, fileName);
    const relativePath = path.relative(uploadDirectory, filePath);
    if (!relativePath || relativePath.startsWith("..") || path.isAbsolute(relativePath)) {
        throw ApiError.badRequest("The attachment upload path is invalid.");
    }

    return filePath;
};
