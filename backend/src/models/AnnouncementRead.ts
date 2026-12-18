import {randomUUID} from "node:crypto";
import pool from "../config/database.js";

export interface AnnouncementReadRow {
    id: string;
    announcementId: string;
    templeId: string;
    userId: string;
    readAt: Date;
}

export type AnnouncementReadView =
    Pick<AnnouncementReadRow, "id" | "announcementId" | "templeId" | "userId" | "readAt">
    & { userName: string | null };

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
    templeId: string,
    userId: string
): Promise<AnnouncementReadRow | null> => {
    const {rows} = await pool.query<AnnouncementReadRow>(
        `SELECT ${COLUMNS}
         FROM public.announcement_reads
         WHERE "announcementId" = $1
           AND "templeId" = $2
           AND "userId" = $3
         LIMIT 1`,
        [announcementId, templeId, userId]
    );

    return rows[0] ?? null;
};

export const listByAnnouncement = async (
    announcementId: string,
    templeId: string
): Promise<AnnouncementReadRow[]> => {
    const {rows} = await pool.query<AnnouncementReadRow>(
        `SELECT ${COLUMNS}
         FROM public.announcement_reads
         WHERE "announcementId" = $1
           AND "templeId" = $2
         ORDER BY "readAt" DESC`,
        [announcementId, templeId]
    );

    return rows.map(publicAnnouncementRead);
};

export const listReadDetailsByAnnouncement = async (
    announcementId: string,
    templeId: string,
    eligibleRecipientIds: string[]
): Promise<AnnouncementReadView[]> => {
    if (!eligibleRecipientIds.length) return [];
    const {rows} = await pool.query<AnnouncementReadView>(
        `SELECT r."id",
                r."announcementId",
                r."templeId",
                r."userId",
                r."readAt",
                NULLIF(BTRIM(CONCAT_WS(' ', u.first_name, u.last_name)), '') AS "userName"
         FROM public.announcement_reads r
                  LEFT JOIN public.users u ON u.id::text = r."userId"
         WHERE r."announcementId" = $1
           AND r."templeId" = $2
           AND r."userId" = ANY ($3::text[])
         ORDER BY r."readAt" DESC`,
        [announcementId, templeId, eligibleRecipientIds]
    );
    return rows;
};

/** Resolve the active, temple-scoped audience used to calculate authorized read totals. */
export const listEligibleRecipientIds = async (
    templeId: string,
    audienceType: string,
    audienceDetails: Record<string, unknown> | null
): Promise<string[]> => {
    const ids = Array.isArray(audienceDetails?.userIds)
        ? audienceDetails.userIds.filter((id): id is string => typeof id === "string")
        : [];
    const village = typeof audienceDetails?.village === "string" ? audienceDetails.village.trim() : "";
    const {rows} = await pool.query<{ id: string }>(
        `SELECT u.id::text AS id
         FROM public.users u
                  JOIN public.temples rt ON rt.id = u.temple_id
                  JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
         WHERE pt.id = $1
           AND u.status = 'active'
           AND (($2 = 'all_families' AND u.role IN ('family-user', 'committee-member'))
             OR ($2 = 'committee' AND u.role = 'committee-member')
             OR ($2 = 'village' AND $3 <> '' AND u.role IN ('family-user', 'committee-member')
                 AND LOWER(BTRIM(COALESCE(u.village, ''))) = LOWER($3))
             OR ($2 = 'specific_families' AND u.role = 'family-user' AND u.id::text = ANY ($4::text[])))
         ORDER BY u.id`,
        [templeId, audienceType, village, ids]
    );
    return rows.map((row) => row.id);
};

export const listReadAnnouncementIds = async (
    templeId: string,
    userId: string
): Promise<Set<string>> => {
    const {rows} = await pool.query<{ announcementId: string }>(
        `SELECT "announcementId"
         FROM public.announcement_reads
         WHERE "templeId" = $1
           AND "userId" = $2`,
        [templeId, userId]
    );
    return new Set(rows.map((row) => row.announcementId));
};

export const markAsRead = async (
    announcementId: string,
    templeId: string,
    userId: string
): Promise<AnnouncementReadRow> => {
    const {rows} = await pool.query<AnnouncementReadRow>(
        `INSERT INTO public.announcement_reads ("id",
                                                "announcementId",
                                                "templeId",
                                                "userId",
                                                "readAt")
         VALUES ($1, $2, $3, $4, NOW())
         ON CONFLICT ("announcementId", "userId")
             DO UPDATE SET "readAt" = NOW()
         RETURNING ${COLUMNS}`,
        [randomUUID(), announcementId, templeId, userId]
    );

    return publicAnnouncementRead(rows[0]);
};

/** Commit the read receipt and its in-app notification state together. */
export const markAsReadAndSyncNotifications = async (
    announcementId: string,
    templeId: string,
    userId: string
): Promise<AnnouncementReadRow> => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const {rows} = await client.query<AnnouncementReadRow>(
            `INSERT INTO public.announcement_reads ("id", "announcementId", "templeId", "userId", "readAt")
             VALUES ($1, $2, $3, $4, NOW())
             ON CONFLICT ("announcementId", "userId")
                 DO UPDATE SET "readAt" = NOW()
             RETURNING ${COLUMNS}`,
            [randomUUID(), announcementId, templeId, userId]
        );
        await client.query(
            `UPDATE public.communication_notifications
             SET "status" = 'read',
                 "readAt" = COALESCE("readAt", NOW())
             WHERE "templeId" = $1
               AND "relatedEntityType" IN ('announcement', 'announcement_cancelled')
               AND "relatedEntityId" = $2
               AND "recipientUserId" = $3
               AND "channel" = 'in_app'`,
            [templeId, announcementId, userId]
        );
        await client.query("COMMIT");
        return publicAnnouncementRead(rows[0]);
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};