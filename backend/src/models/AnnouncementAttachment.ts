
import { randomUUID } from "node:crypto";
import pool from "../config/database.js";

export interface AnnouncementAttachment {
    id: string;
    announcementId: string;
    templeId: string;
    fileName: string;
    fileUrl: string;
    mimeType: string | null;
    fileSize: number | null;
    uploadedByUserId: string;
    createdAt: Date;
}

const COLUMNS = `
    "id",
    "announcementId",
    "templeId",
    "fileName",
    "fileUrl",
    "mimeType",
    "fileSize",
    "uploadedByUserId",
    "createdAt"
`;

export const publicAttachment = (
    row: AnnouncementAttachment
): AnnouncementAttachment => ({
    ...row,
});

export const create = async (data: {
    announcementId: string;
    templeId: string;
    fileName: string;
    fileUrl: string;
    mimeType: string;
    fileSize: number;
    uploadedByUserId: string;
}): Promise<AnnouncementAttachment> => {
    const { rows } = await pool.query<AnnouncementAttachment>(
        `INSERT INTO public.announcement_attachments (
            "id",
            "announcementId",
            "templeId",
            "fileName",
            "fileUrl",
            "mimeType",
            "fileSize",
            "uploadedByUserId"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
        RETURNING ${COLUMNS}`,
        [
            randomUUID(),
            data.announcementId,
            data.templeId,
            data.fileName,
            data.fileUrl,
            data.mimeType,
            data.fileSize,
            data.uploadedByUserId,
        ]
    );

    return publicAttachment(rows[0]);
};

export const listByAnnouncement = async (
    announcementId: string,
    templeId: string
): Promise<AnnouncementAttachment[]> => {
    const { rows } = await pool.query<AnnouncementAttachment>(
        `SELECT ${COLUMNS}
         FROM public.announcement_attachments
         WHERE "announcementId" = $1
           AND "templeId" = $2
         ORDER BY "createdAt" DESC`,
        [announcementId, templeId]
    );

    return rows.map(publicAttachment);
};

export const findById = async (
    attachmentId: string,
    templeId: string
): Promise<AnnouncementAttachment | null> => {
    const { rows } = await pool.query<AnnouncementAttachment>(
        `SELECT ${COLUMNS}
         FROM public.announcement_attachments
         WHERE "id" = $1
           AND "templeId" = $2
         LIMIT 1`,
        [attachmentId, templeId]
    );

    return rows[0] ? publicAttachment(rows[0]) : null;
};

export const remove = async (
    attachmentId: string,
    templeId: string
): Promise<boolean> => {
    const { rowCount } = await pool.query(
        `DELETE FROM public.announcement_attachments
         WHERE "id" = $1
           AND "templeId" = $2`,
        [attachmentId, templeId]
    );

    return (rowCount ?? 0) > 0;
};
