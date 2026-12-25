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
                NULLIF(BTRIM(CONCAT_WS(' ', u."firstName", u."lastName")), '') AS "userName"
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
        `WITH accounts AS (
             SELECT u.id::text AS id, u.role, u.status, u."templeId" AS temple_id, NULL::text AS village
             FROM public.users u
             UNION ALL
             SELECT u.id::text AS id, u.role, u.status, pt.id AS temple_id, u.village
             FROM registration.users u
                      JOIN registration.temples rt ON rt.id = u.temple_id
                      JOIN public."temples" pt ON LOWER(pt.code) = LOWER(rt.code)
         )
         SELECT id FROM accounts
         WHERE temple_id = $1 AND status = 'active'
           AND (($2 = 'all_families' AND role IN ('family-user', 'committee-member'))
             OR ($2 = 'committee' AND role = 'committee-member')
             OR ($2 = 'village' AND $3 <> '' AND role IN ('family-user', 'committee-member')
                 AND LOWER(BTRIM(COALESCE(village, ''))) = LOWER($3))
             OR ($2 = 'specific_families' AND role = 'family-user' AND id = ANY ($4::text[])))
         ORDER BY id`,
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
               AND "relatedEntityType" LIKE 'announcement%'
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

/** Clear the linked announcement receipt and notification state together. */
export const markNotificationAsUnreadAndSync = async (
    notificationId: string,
    templeId: string,
    userId: string
) => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const notification = await client.query<{ relatedEntityId: string | null }>(
            `SELECT "relatedEntityId"
             FROM public.communication_notifications
             WHERE "id" = $1
               AND "templeId" = $2
               AND "recipientUserId" = $3
               AND "channel" = 'in_app'
               AND "relatedEntityType" LIKE 'announcement%'
                 FOR UPDATE`,
            [notificationId, templeId, userId]
        );
        if (!notification.rowCount) {
            await client.query("ROLLBACK");
            return null;
        }
        const relatedEntityId = notification.rows[0].relatedEntityId;
        if (relatedEntityId) {
            await client.query(
                `DELETE
                 FROM public.announcement_reads
                 WHERE "announcementId" = $1
                   AND "templeId" = $2
                   AND "userId" = $3`,
                [relatedEntityId, templeId, userId]
            );
        }
        const {rows} = await client.query(
            `UPDATE public.communication_notifications
             SET "status" = 'sent',
                 "readAt" = NULL
             WHERE "id" = $1
               AND "templeId" = $2
               AND "recipientUserId" = $3
               AND "channel" = 'in_app'
             RETURNING "id", "templeId", "recipientUserId", "recipientAddress", "channel", "title", "message",
                 "relatedEntityType", "relatedEntityId", "status", "processingAt", "scheduledAt", "sentAt", "readAt", "createdAt"`,
            [notificationId, templeId, userId]
        );
        await client.query("COMMIT");
        return rows[0] ?? null;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

/** Mark the signed-in user's in-app notifications as read and persist any linked announcement receipts atomically. */
export const markAllAsReadAndSyncNotifications = async (
    templeId: string,
    userId: string
): Promise<Array<{
    id: string;
    templeId: string;
    recipientUserId: string | null;
    recipientAddress: string | null;
    channel: string;
    title: string;
    message: string;
    relatedEntityType: string | null;
    relatedEntityId: string | null;
    status: string;
    processingAt: Date | null;
    scheduledAt: Date | null;
    sentAt: Date | null;
    readAt: Date | null;
    createdAt: Date;
}>> => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const unread = await client.query<{ relatedEntityId: string }>(
            `SELECT n."relatedEntityId"
             FROM public.communication_notifications n
                      JOIN public.communication_announcements a
                           ON a."id" = n."relatedEntityId" AND a."templeId" = n."templeId"
             WHERE n."templeId" = $1
               AND n."recipientUserId" = $2
               AND n."channel" = 'in_app'
               AND n."relatedEntityType" LIKE 'announcement%'
               AND n."relatedEntityId" IS NOT NULL
               AND (n."status" <> 'read' OR n."readAt" IS NULL)
                 FOR UPDATE OF n`,
            [templeId, userId]
        );
        const announcementIds = [...new Set(unread.rows.map((row) => row.relatedEntityId))];
        if (announcementIds.length) {
            const values: unknown[] = [];
            const placeholders = announcementIds.map((announcementId) => {
                const offset = values.length;
                values.push(randomUUID(), announcementId, templeId, userId);
                return `($${offset + 1}, $${offset + 2}, $${offset + 3}, $${offset + 4}, NOW())`;
            });
            await client.query(
                `INSERT INTO public.announcement_reads ("id", "announcementId", "templeId", "userId", "readAt")
                VALUES
                ${placeholders.join(", ")}
                 ON CONFLICT ("announcementId", "userId")
                DO UPDATE SET "readAt" = NOW()`,
                values
            );
        }

        const {rows} = await client.query(
            `UPDATE public.communication_notifications
             SET "status" = 'read',
                 "readAt" = COALESCE("readAt", NOW())
             WHERE "templeId" = $1
               AND "recipientUserId" = $2
               AND "channel" = 'in_app'
               AND ("status" <> 'read' OR "readAt" IS NULL)
             RETURNING "id", "templeId", "recipientUserId", "recipientAddress", "channel", "title", "message",
                 "relatedEntityType", "relatedEntityId", "status", "processingAt", "scheduledAt", "sentAt", "readAt", "createdAt"`,
            [templeId, userId]
        );
        await client.query("COMMIT");
        return rows;
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};
