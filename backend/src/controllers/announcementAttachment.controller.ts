
import type { Request, Response, NextFunction } from "express";
import path from "node:path";
import { unlink } from "node:fs/promises";
import ApiError from "../utils/errors.js";
import type { AuthedRequest } from "../middleware/auth.js";
import {
    resolveCommunicationPermissions,
    requireAnnouncementView,
    requireAnnouncementManage,
} from "../middleware/communicationPermissions.js";
import * as Announcement from "../models/Announcement.js";
import * as Attachment from "../models/AnnouncementAttachment.js";

const getRouteParam = (value: string | string[] | undefined): string =>
    Array.isArray(value) ? value[0] : value ?? "";

const getUser = (req: Request) => {
    const user = (req as AuthedRequest).user;

    if (!user) {
        throw new ApiError(401, "Authentication required.");
    }

    return user;
};

const verifyAnnouncement = async (
    templeId: string,
    announcementId: string
): Promise<void> => {
    const announcement = await Announcement.findById(
        templeId,
        announcementId
    );

    if (!announcement) {
        throw new ApiError(404, "Announcement not found.");
    }
};

const removeUploadedFile = async (filePath: string): Promise<void> => {
    try {
        await unlink(filePath);
    } catch {
        // Ignore cleanup errors.
    }
};

export const uploadAnnouncementAttachments = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
    const savedAttachmentIds: string[] = [];

    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);

        if (!templeId || !announcementId) {
            throw new ApiError(
                400,
                "Temple ID and announcement ID are required."
            );
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementManage(permissions);

        await verifyAnnouncement(templeId, announcementId);

        if (uploadedFiles.length === 0) {
            throw new ApiError(400, "Please select at least one file.");
        }

        const attachments = [];

        for (const file of uploadedFiles) {
            const attachment = await Attachment.create({
                announcementId,
                templeId,
                fileName: file.originalname,
                fileUrl: `/uploads/announcements/${file.filename}`,
                mimeType: file.mimetype,
                fileSize: file.size,
                uploadedByUserId: user.id,
            });

            savedAttachmentIds.push(attachment.id);
            attachments.push(attachment);
        }

        res.status(201).json({
            success: true,
            message: "Announcement attachments uploaded successfully.",
            data: attachments.map(Attachment.publicAttachment),
        });
    } catch (error) {
        // Roll back database records and uploaded files if the request fails.
        for (const attachmentId of savedAttachmentIds) {
            try {
                const attachment = await Attachment.findById(
                    attachmentId,
                    getRouteParam(req.params.templeId)
                );

                if (attachment) {
                    await Attachment.remove(
                        attachmentId,
                        getRouteParam(req.params.templeId)
                    );
                }
            } catch {
                // Continue cleaning up remaining files.
            }
        }

        for (const file of uploadedFiles) {
            await removeUploadedFile(file.path);
        }

        next(error);
    }
};

export const listAnnouncementAttachments = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);

        if (!templeId || !announcementId) {
            throw new ApiError(
                400,
                "Temple ID and announcement ID are required."
            );
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );

        requireAnnouncementView(permissions);

        await verifyAnnouncement(templeId, announcementId);

        const attachments = await Attachment.listByAnnouncement(
            announcementId,
            templeId
        );

        res.status(200).json({
            success: true,
            data: attachments.map((attachment) => ({
                ...Attachment.publicAttachment(attachment),
                downloadUrl: `/api/temples/${templeId}/announcements/${announcementId}/attachments/${attachment.id}/download`,
            })),
        });
    } catch (error) {
        next(error);
    }
};
export const downloadAnnouncementAttachment = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);
        const attachmentId = getRouteParam(req.params.attachmentId);

        if (!templeId || !announcementId || !attachmentId) {
            throw new ApiError(400, "Required route parameters are missing.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementView(permissions);

        await verifyAnnouncement(templeId, announcementId);

        const attachment = await Attachment.findById(
            attachmentId,
            templeId
        );

        if (!attachment || attachment.announcementId !== announcementId) {
            throw new ApiError(404, "Attachment not found.");
        }

        const filePath = path.resolve(
            process.cwd(),
            "uploads",
            "announcements",
            path.basename(attachment.fileUrl)
        );

        res.download(filePath, attachment.fileName, (error) => {
            if (error) {
                next(error);
            }
        });
    } catch (error) {
        next(error);
    }
};

export const deleteAnnouncementAttachment = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);
        const attachmentId = getRouteParam(req.params.attachmentId);

        if (!templeId || !announcementId || !attachmentId) {
            throw new ApiError(400, "Required route parameters are missing.");
        }

        const permissions = await resolveCommunicationPermissions(
            req as AuthedRequest,
            templeId
        );
        requireAnnouncementManage(permissions);

        await verifyAnnouncement(templeId, announcementId);

        const attachment = await Attachment.findById(
            attachmentId,
            templeId
        );

        if (!attachment || attachment.announcementId !== announcementId) {
            throw new ApiError(404, "Attachment not found.");
        }

        await Attachment.remove(attachmentId, templeId);

        const filePath = path.resolve(
            process.cwd(),
            "uploads",
            "announcements",
            path.basename(attachment.fileUrl)
        );

        await removeUploadedFile(filePath);

        res.status(200).json({
            success: true,
            message: "Attachment deleted successfully.",
        });
    } catch (error) {
        next(error);
    }
};