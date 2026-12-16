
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

/** Insert once per stable upload URL; retries return the original attachment row. */
export const createIdempotent = async (data: {
    announcementId: string;
    templeId: string;
    fileName: string;
    fileUrl: string;
    mimeType: string;
    fileSize: number;
    uploadedByUserId: string;
}): Promise<{attachment: AnnouncementAttachment; created: boolean}> => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [data.fileUrl]);
        const existing = await client.query<AnnouncementAttachment>(
            `SELECT ${COLUMNS} FROM public.announcement_attachments
             WHERE "announcementId" = $1 AND "templeId" = $2 AND "fileUrl" = $3 LIMIT 1`,
            [data.announcementId, data.templeId, data.fileUrl]
        );
        if (existing.rows[0]) {
            await client.query("COMMIT");
            return {attachment: publicAttachment(existing.rows[0]), created: false};
        }
        const inserted = await client.query<AnnouncementAttachment>(
            `INSERT INTO public.announcement_attachments (
                "id", "announcementId", "templeId", "fileName", "fileUrl", "mimeType", "fileSize", "uploadedByUserId"
             ) VALUES ($1, $2, $3, $4, $5, $6, $7, $8) RETURNING ${COLUMNS}`,
            [randomUUID(), data.announcementId, data.templeId, data.fileName, data.fileUrl, data.mimeType, data.fileSize, data.uploadedByUserId]
        );
        await client.query("COMMIT");
        return {attachment: publicAttachment(inserted.rows[0]), created: true};
    } catch (error) {
        try { await client.query("ROLLBACK"); } catch { /* Preserve the original database error. */ }
        throw error;
    } finally {
        client.release();
    }
};

export const findByFileUrl = async (
    fileUrl: string,
    announcementId: string,
    templeId: string
): Promise<AnnouncementAttachment | null> => {
    const {rows} = await pool.query<AnnouncementAttachment>(
        `SELECT ${COLUMNS} FROM public.announcement_attachments
         WHERE "fileUrl" = $1 AND "announcementId" = $2 AND "templeId" = $3 LIMIT 1`,
        [fileUrl, announcementId, templeId]
    );
    return rows[0] ? publicAttachment(rows[0]) : null;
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
