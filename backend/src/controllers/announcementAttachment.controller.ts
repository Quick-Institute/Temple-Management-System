
import type { Request, Response, NextFunction } from "express";
import path from "node:path";
import {createHash} from "node:crypto";
import {readFile} from "node:fs/promises";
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
import {canViewAnnouncement} from "../services/communicationAudience.js";
import {hasAllowedAnnouncementFileSignature} from "../services/announcementFileValidation.js";
import {isValidAnnouncementUploadIdentity} from "../services/announcementUploadIdempotency.js";
import {logCommunicationAudit} from "../services/communicationAudit.service.js";
import {isEditableAnnouncement} from "../services/announcementLifecycle.js";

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
    announcementId: string,
    role: string,
    userId: string,
    userVillage?: string | null
): Promise<Announcement.AnnouncementRow> => {
    const announcement = await Announcement.findById(templeId, announcementId);
    if (!announcement || !canViewAnnouncement(announcement, role, userId, userVillage)) {
        throw new ApiError(404, "Announcement not found.");
    }
    return announcement;
};

const removeUploadedFile = async (filePath: string): Promise<void> => {
    try {
        await unlink(filePath);
    } catch {
        // Ignore cleanup errors.
    }
};

/** Reject unauthorized or missing-announcement uploads before Multer writes files to disk. */
export const authorizeAnnouncementAttachmentUpload = async (
    req: Request,
    _res: Response,
    next: NextFunction
): Promise<void> => {
    try {
        const user = getUser(req);
        const templeId = getRouteParam(req.params.templeId);
        const announcementId = getRouteParam(req.params.announcementId);
        if (!templeId || !announcementId) throw new ApiError(400, "Temple ID and announcement ID are required.");
        const permissions = await resolveCommunicationPermissions(req as AuthedRequest, templeId);
        requireAnnouncementManage(permissions);
        const announcement = await verifyAnnouncement(templeId, announcementId, permissions.role, user.id, permissions.village);
        if (!isEditableAnnouncement(announcement.status)) throw ApiError.conflict("Attachments on cancelled or archived announcements are read-only.");
        next();
    } catch (error) {
        next(error);
    }
};

export const uploadAnnouncementAttachments = async (
    req: Request,
    res: Response,
    next: NextFunction
): Promise<void> => {
    const uploadedFiles = (req.files as Express.Multer.File[] | undefined) ?? [];
    const savedAttachmentIds: string[] = [];
    const attachments: Attachment.AnnouncementAttachment[] = [];
    let idempotent = false;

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

        const announcement = await verifyAnnouncement(templeId, announcementId, permissions.role, user.id, permissions.village);
        if (!isEditableAnnouncement(announcement.status)) throw ApiError.conflict("Attachments on cancelled or archived announcements are read-only.");

        if (uploadedFiles.length === 0) {
            throw new ApiError(400, "Please select at least one file.");
        }
        const uploadId = req.get("x-upload-id");
        const contentHash = req.get("x-upload-content-sha256");
        idempotent = Boolean(uploadId || contentHash);
        if (idempotent && (uploadedFiles.length !== 1 || !isValidAnnouncementUploadIdentity({uploadId: uploadId ?? "", contentHash: contentHash ?? ""}))) {
            throw ApiError.badRequest("The attachment retry token is invalid.");
        }
        if (idempotent) {
            const actualHash = createHash("sha256").update(await readFile(uploadedFiles[0].path)).digest("hex");
            if (actualHash.toLowerCase() !== contentHash!.toLowerCase()) throw ApiError.badRequest("The attachment changed during upload. Please select it again.");
        }

        const existingAttachments = await Attachment.listByAnnouncement(announcementId, templeId);
        const pendingUploads = [] as typeof uploadedFiles;
        for (const file of uploadedFiles) {
            if (!idempotent) {
                pendingUploads.push(file);
                continue;
            }
            const fileUrl = `/uploads/announcements/${file.filename}`;
            const existing = await Attachment.findByFileUrl(fileUrl, announcementId, templeId);
            if (existing) attachments.push(existing);
            else pendingUploads.push(file);
        }
        if (existingAttachments.length + pendingUploads.length > 5) {
            throw ApiError.badRequest("An announcement can have no more than five attachments.");
        }

        for (const file of pendingUploads) {
            if (!(await hasAllowedAnnouncementFileSignature(file))) {
                throw ApiError.badRequest(`The file ${file.originalname} does not match an allowed JPEG, PNG, WebP or PDF file.`);
            }
        }

        for (const file of pendingUploads) {
            const fileUrl = `/uploads/announcements/${file.filename}`;
            const data = {
                announcementId,
                templeId,
                fileName: file.originalname,
                fileUrl,
                mimeType: file.mimetype,
                fileSize: file.size,
                uploadedByUserId: user.id,
            };
            if (idempotent) {
                const result = await Attachment.createIdempotent(data);
                attachments.push(result.attachment);
                if (result.created) {
                    savedAttachmentIds.push(result.attachment.id);
                }
            } else {
                const attachment = await Attachment.create(data);
                savedAttachmentIds.push(attachment.id);
                attachments.push(attachment);
            }
        }

        if (savedAttachmentIds.length) {
            const announcement = await Announcement.findById(templeId, announcementId);
            try {
                await logCommunicationAudit({
                    req,
                    templeId,
                    entity: "Announcement",
                    entityId: announcementId,
                    name: announcement?.title ?? "Announcement attachments",
                    action: "AttachmentAdded",
                    status: announcement?.status,
                });
            } catch (auditError) {
                console.error(`Could not persist attachment audit for announcement ${announcementId}:`, auditError);
            }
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
            const fileUrl = `/uploads/announcements/${file.filename}`;
            let committed = false;
            if (idempotent) {
                try {
                    committed = Boolean(await Attachment.findByFileUrl(fileUrl, getRouteParam(req.params.announcementId), getRouteParam(req.params.templeId)));
                } catch {
                    // Keep the deterministic file when commit state cannot be confirmed; a retry can reconcile it.
                    committed = true;
                }
            }
            if (!committed) await removeUploadedFile(file.path);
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

        requireAnnouncementView(permissions);
        await verifyAnnouncement(
            templeId,
            announcementId,
            permissions.role,
            user.id,
            permissions.village
        );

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
        const user = getUser(req);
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

        await verifyAnnouncement(templeId, announcementId, permissions.role, user.id, permissions.village);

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
        const user = getUser(req);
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

        const announcement = await verifyAnnouncement(templeId, announcementId, permissions.role, user.id, permissions.village);
        if (!isEditableAnnouncement(announcement.status)) throw ApiError.conflict("Attachments on cancelled or archived announcements are read-only.");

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

        try {
            await logCommunicationAudit({
                req,
                templeId,
                entity: "Announcement",
                entityId: announcementId,
                name: announcement.title ?? attachment.fileName,
                action: "AttachmentRemoved",
                status: announcement.status,
            });
        } catch (auditError) {
            console.error(`Could not persist attachment audit for announcement ${announcementId}:`, auditError);
        }

        res.status(200).json({
            success: true,
            message: "Attachment deleted successfully.",
        });
    } catch (error) {
        next(error);
    }
};
