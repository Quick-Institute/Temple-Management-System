
import { randomUUID } from "node:crypto";
import pool from "../config/database.js";

export interface AnnouncementReadRow {
    id: string;
    announcementId: string;
    templeId: string;
    userId: string;
    readAt: Date;
}

const COLUMNS = `
    "id",
    "announcementId",
    "templeId",
    "userId",
    "readAt"
`;

export const publicAnnouncementRead = (
    row: AnnouncementReadRow
): AnnouncementReadRow => ({
    id: row.id,
    announcementId: row.announcementId,
    templeId: row.templeId,
    userId: row.userId,
    readAt: row.readAt,
});

export const findByAnnouncementAndUser = async (
    announcementId: string,
    userId: string
): Promise<AnnouncementReadRow | null> => {
    const { rows } = await pool.query<AnnouncementReadRow>(
        `SELECT ${COLUMNS}
         FROM public.announcement_reads
         WHERE "announcementId" = $1
           AND "userId" = $2
         LIMIT 1`,
        [announcementId, userId]
    );

    return rows[0] ?? null;
};

export const listByAnnouncement = async (
    announcementId: string,
    templeId: string
): Promise<AnnouncementReadRow[]> => {
    const { rows } = await pool.query<AnnouncementReadRow>(
        `SELECT ${COLUMNS}
         FROM public.announcement_reads
         WHERE "announcementId" = $1
           AND "templeId" = $2
         ORDER BY "readAt" DESC`,
        [announcementId, templeId]
    );

    return rows.map(publicAnnouncementRead);
};

export const markAsRead = async (
    announcementId: string,
    templeId: string,
    userId: string
): Promise<AnnouncementReadRow> => {
    const { rows } = await pool.query<AnnouncementReadRow>(
        `INSERT INTO public.announcement_reads (
            "id",
            "announcementId",
            "templeId",
            "userId",
            "readAt"
        )
        VALUES ($1, $2, $3, $4, NOW())
        ON CONFLICT ("announcementId", "userId")
        DO UPDATE SET "readAt" = NOW()
        RETURNING ${COLUMNS}`,
        [randomUUID(), announcementId, templeId, userId]
    );

    return publicAnnouncementRead(rows[0]);
};
