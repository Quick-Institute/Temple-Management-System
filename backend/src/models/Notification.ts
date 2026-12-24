import {randomUUID} from "node:crypto";
import pool from "../config/database.js";

export type NotificationChannel =
    | "in_app"
    | "email"
    | "sms"
    | "whatsapp"
    | "push";

export type NotificationStatus =
    | "pending"
    | "processing"
    | "sent"
    | "delivered"
    | "failed"
    | "read";

export type DeliveryStatus = "pending" | "sent" | "delivered" | "failed";

export interface Notification {
    id: string;
    templeId: string;
    recipientUserId: string | null;
    recipientAddress: string | null;
    channel: NotificationChannel;
    title: string;
    message: string;
    relatedEntityType: string | null;
    relatedEntityId: string | null;
    status: NotificationStatus;
    processingAt: Date | null;
    scheduledAt: Date | null;
    sentAt: Date | null;
    readAt: Date | null;
    createdAt: Date;
}

export interface NotificationDelivery {
    id: string;
    notificationId: string;
    channel: NotificationChannel;
    provider: string | null;
    providerReference: string | null;
    status: DeliveryStatus;
    attemptCount: number;
    errorMessage: string | null;
    attemptedAt: Date | null;
    createdAt: Date;
}

const NOTIFICATION_COLUMNS = `
    "id", "templeId", "recipientUserId", "recipientAddress", "channel", "title", "message",
    "relatedEntityType", "relatedEntityId", "status", "processingAt", "scheduledAt", "sentAt", "readAt", "createdAt"
`;

const DELIVERY_COLUMNS = `
    "id", "notificationId", "channel", "provider", "providerReference", "status",
    "attemptCount", "errorMessage", "attemptedAt", "createdAt"
`;

export const createNotification = async (data: {
    templeId: string;
    recipientUserId?: string | null;
    recipientAddress?: string | null;
    channel: NotificationChannel;
    title: string;
    message: string;
    relatedEntityType?: string | null;
    relatedEntityId?: string | null;
    status?: NotificationStatus;
    scheduledAt?: Date | null;
}): Promise<Notification> => {
    const {rows} = await pool.query<Notification>(
        `INSERT INTO public.communication_notifications ("id", "templeId", "recipientUserId", "recipientAddress",
                                                         "channel", "title", "message",
                                                         "relatedEntityType", "relatedEntityId", "status",
                                                         "scheduledAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [randomUUID(), data.templeId, data.recipientUserId ?? null, data.recipientAddress ?? null,
            data.channel, data.title, data.message, data.relatedEntityType ?? null,
            data.relatedEntityId ?? null, data.status ?? "pending", data.scheduledAt ?? null]
    );
    return rows[0];
};

export const createOnce = async (data: {
    templeId: string;
    recipientUserId: string;
    recipientAddress?: string | null;
    channel: NotificationChannel;
    title: string;
    message: string;
    relatedEntityType: string;
    relatedEntityId: string;
    status?: NotificationStatus;
}): Promise<Notification | null> => {
    const {rows} = await pool.query<Notification>(
        `INSERT INTO public.communication_notifications ("id", "templeId", "recipientUserId", "recipientAddress",
                                                         "channel", "title", "message",
                                                         "relatedEntityType", "relatedEntityId", "status", "sentAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         ON CONFLICT DO NOTHING
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [randomUUID(), data.templeId, data.recipientUserId, data.recipientAddress ?? null,
            data.channel, data.title, data.message, data.relatedEntityType,
            data.relatedEntityId, data.status ?? "pending", data.status === "sent" ? new Date() : null]
    );
    return rows[0] ?? null;
};

/** Create the first SMTP notification, or atomically reclaim an eligible failed one. */
export const claimEmailNotification = async (data: {
    templeId: string;
    recipientUserId: string;
    recipientAddress: string;
    title: string;
    message: string;
    relatedEntityType: string;
    relatedEntityId: string;
}): Promise<Notification | null> => {
    const inserted = await pool.query<Notification>(
        `INSERT INTO public.communication_notifications ("id", "templeId", "recipientUserId", "recipientAddress",
                                                         "channel", "title", "message",
                                                         "relatedEntityType", "relatedEntityId", "status",
                                                         "processingAt")
         VALUES ($1, $2, $3, $4, 'email', $5, $6, $7, $8, 'processing', NOW())
         ON CONFLICT DO NOTHING
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [randomUUID(), data.templeId, data.recipientUserId, data.recipientAddress,
            data.title, data.message, data.relatedEntityType, data.relatedEntityId]
    );
    if (inserted.rows[0]) return inserted.rows[0];

    const {rows} = await pool.query<Notification>(
        `UPDATE public.communication_notifications existing
         SET "status"           = 'processing',
             "processingAt"     = NOW(),
             "sentAt"           = NULL,
             "recipientAddress" = $3,
             "title" = $4,
             "message" = $5
         WHERE existing."templeId" = $1
           AND existing."recipientUserId" = $2
           AND existing."channel" = 'email'
           AND existing."relatedEntityType" = $6
           AND existing."relatedEntityId" = $7
           AND existing."status" = 'failed'
           AND (SELECT COALESCE(SUM(d."attemptCount"), 0)
                FROM public.notification_deliveries d
                WHERE d."notificationId" = existing."id") < 3
           AND COALESCE(
                       (SELECT MAX(d."attemptedAt")
                        FROM public.notification_deliveries d
                        WHERE d."notificationId" = existing."id"),
                       existing."createdAt"
               ) < NOW() - INTERVAL '5 minutes'
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [data.templeId, data.recipientUserId, data.recipientAddress,
            data.title, data.message, data.relatedEntityType, data.relatedEntityId]
    );
    return rows[0] ?? null;
};

export const claimFailedEmailRetries = async (limit = 50, maxAttempts = 3): Promise<Notification[]> => {
    const {rows} = await pool.query<Notification>(
        `WITH retryable AS (SELECT n."id"
                            FROM public.communication_notifications n
                            WHERE n."channel" = 'email'
                              AND n."recipientAddress" IS NOT NULL
                              AND n."relatedEntityType" IN
                                  ('announcement', 'announcement_cancelled', 'event', 'event_cancelled')
                              AND (SELECT COALESCE(SUM(d."attemptCount"), 0)
                                   FROM public.notification_deliveries d
                                   WHERE d."notificationId" = n."id") < $2
                              AND ((n."status" = 'failed' AND COALESCE(
                                                                      (SELECT MAX(d."attemptedAt")
                                                                       FROM public.notification_deliveries d
                                                                       WHERE d."notificationId" = n."id"),
                                                                      n."createdAt"
                                                              ) < NOW() - INTERVAL '5 minutes')
                                OR (n."status" = 'processing' AND
                                    COALESCE(n."processingAt", n."createdAt") < NOW() - INTERVAL '15 minutes'))
                            ORDER BY n."createdAt" ASC
                            LIMIT $1 FOR UPDATE SKIP LOCKED)
         UPDATE public.communication_notifications n
         SET "status" = 'processing',
             "processingAt" = NOW()
         FROM retryable r
         WHERE n."id" = r."id"
           AND n."status" IN ('failed', 'processing')
         RETURNING n."id", n."templeId", n."recipientUserId", n."recipientAddress",
             n."channel", n."title", n."message", n."relatedEntityType",
             n."relatedEntityId", n."status", n."processingAt", n."scheduledAt", n."sentAt",
             n."readAt", n."createdAt"`,
        [limit, maxAttempts]
    );
    return rows;
};

export const listByRecipient = async (templeId: string, recipientUserId: string, page = 1, pageSize = 30, search = "", status = "all", category = "all", sort: "newest" | "oldest" = "newest"): Promise<{
    items: Notification[];
    total: number;
    unread: number;
    totalAll: number
}> => {
    const values: unknown[] = [templeId, recipientUserId];
    const filters = [`"templeId"=$1`, `"recipientUserId"=$2`, `"channel"='in_app'`];
    if (search) {
        values.push(`%${search}%`);
        filters.push(`("title" ILIKE $${values.length} OR "message" ILIKE $${values.length})`);
    }
    if (status === "read") filters.push(`("status"='read' OR "readAt" IS NOT NULL)`);
    if (status === "unread") filters.push(`("status"<>'read' AND "readAt" IS NULL)`);
    if (category === "announcement") filters.push(`"relatedEntityType" LIKE 'announcement%'`);
    if (category === "event") filters.push(`"relatedEntityType" LIKE 'event%'`);
    if (category === "other") filters.push(`("relatedEntityType" IS NULL OR ("relatedEntityType" NOT LIKE 'announcement%' AND "relatedEntityType" NOT LIKE 'event%'))`);
    const where = filters.join(" AND ");
    const offset = (page - 1) * pageSize;
    const direction = sort === "oldest" ? "ASC" : "DESC";
    const {rows} = await pool.query<Notification>(`SELECT ${NOTIFICATION_COLUMNS}
                                                   FROM public.communication_notifications
                                                   WHERE ${where}
                                                   ORDER BY "createdAt" ${direction}, "id" ASC
                                                   LIMIT $${values.length + 1} OFFSET $${values.length + 2}`, [...values, pageSize, offset]);
    const [totals, allTotals] = await Promise.all([
        pool.query<{ total: number }>(`SELECT COUNT(*)::int total
                                       FROM public.communication_notifications
                                       WHERE ${where}`, values),
        pool.query<{ totalAll: number; unread: number }>(`SELECT COUNT(*)::int                                                        "totalAll",
                                                                 COUNT(*) FILTER (WHERE "status" <> 'read' AND "readAt" IS NULL)::int unread
                                                          FROM public.communication_notifications
                                                          WHERE "templeId" = $1
                                                            AND "recipientUserId" = $2
                                                            AND "channel" = 'in_app'`, [templeId, recipientUserId]),
    ]);
    return {items: rows, total: totals.rows[0].total, ...allTotals.rows[0]};
};

export const unreadCount = async (templeId: string, recipientUserId: string): Promise<number> => {
    const {rows} = await pool.query<{ count: number }>(`SELECT COUNT(*)::int count
                                                        FROM public.communication_notifications
                                                        WHERE "templeId" = $1
                                                          AND "recipientUserId" = $2
                                                          AND "channel" = 'in_app'
                                                          AND "status" <> 'read'
                                                          AND "readAt" IS NULL`, [templeId, recipientUserId]);
    return rows[0].count;
};

/* legacy query removed */
/*
export const listByRecipient = async (templeId: string, recipientUserId: string): Promise<Notification[]> => {
    const { rows } = await pool.query<Notification>(
        `SELECT ${NOTIFICATION_COLUMNS} FROM public.communication_notifications
         WHERE "templeId" = $1 AND "recipientUserId" = $2 AND "channel" = 'in_app'
         ORDER BY "createdAt" DESC`,
        [templeId, recipientUserId]
    );
    return rows;
};
*/

export const findById = async (notificationId: string, templeId: string): Promise<Notification | null> => {
    const {rows} = await pool.query<Notification>(
        `SELECT ${NOTIFICATION_COLUMNS}
         FROM public.communication_notifications
         WHERE "id" = $1
           AND "templeId" = $2
         LIMIT 1`,
        [notificationId, templeId]
    );
    return rows[0] ?? null;
};

export const markAsRead = async (
    notificationId: string,
    templeId: string,
    recipientUserId: string
): Promise<Notification | null> => {
    const {rows} = await pool.query<Notification>(
        `UPDATE public.communication_notifications
         SET "status" = 'read',
             "readAt" = NOW()
         WHERE "id" = $1
           AND "templeId" = $2
           AND "recipientUserId" = $3
           AND "channel" = 'in_app'
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [notificationId, templeId, recipientUserId]
    );
    return rows[0] ?? null;
};

export const markAsUnread = async (
    notificationId: string,
    templeId: string,
    recipientUserId: string
): Promise<Notification | null> => {
    const {rows} = await pool.query<Notification>(
        `UPDATE public.communication_notifications
         SET "status" = 'sent',
             "readAt" = NULL
         WHERE "id" = $1
           AND "templeId" = $2
           AND "recipientUserId" = $3
           AND "channel" = 'in_app'
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [notificationId, templeId, recipientUserId]
    );
    return rows[0] ?? null;
};

export const markEntityAsRead = async (
    templeId: string,
    relatedEntityType: string,
    relatedEntityId: string,
    recipientUserId: string
): Promise<void> => {
    await pool.query(
        `UPDATE public.communication_notifications
         SET "status" = 'read',
             "readAt" = COALESCE("readAt", NOW())
         WHERE "templeId" = $1
           AND "relatedEntityType" = $2
           AND "relatedEntityId" = $3
           AND "recipientUserId" = $4
           AND "channel" = 'in_app'`,
        [templeId, relatedEntityType, relatedEntityId, recipientUserId]
    );
};

export const updateStatus = async (
    notificationId: string,
    templeId: string,
    status: NotificationStatus,
    sentAt: Date | null = null
): Promise<void> => {
    await pool.query(
        `UPDATE public.communication_notifications
         SET "status"       = $3,
             "sentAt"       = $4,
             "processingAt" = CASE WHEN $3 = 'processing' THEN COALESCE("processingAt", NOW()) ELSE NULL END
         WHERE "id" = $1
           AND "templeId" = $2`,
        [notificationId, templeId, status, sentAt]
    );
};

export const createDelivery = async (data: {
    notificationId: string;
    channel: NotificationChannel;
    provider?: string | null;
    status?: DeliveryStatus;
}): Promise<NotificationDelivery> => {
    const {rows} = await pool.query<NotificationDelivery>(
        `INSERT INTO public.notification_deliveries ("id", "notificationId", "channel", "provider", "status",
                                                     "attemptCount", "attemptedAt")
         VALUES ($1, $2, $3, $4, $5, 1, NOW())
         RETURNING ${DELIVERY_COLUMNS}`,
        [randomUUID(), data.notificationId, data.channel, data.provider ?? null, data.status ?? "pending"]
    );
    return rows[0];
};

export const listDeliveries = async (notificationId: string): Promise<NotificationDelivery[]> => {
    const {rows} = await pool.query<NotificationDelivery>(
        `SELECT ${DELIVERY_COLUMNS}
         FROM public.notification_deliveries
         WHERE "notificationId" = $1
         ORDER BY "createdAt" DESC`,
        [notificationId]
    );
    return rows;
};

export const updateDeliveryStatus = async (
    deliveryId: string,
    data: { status: DeliveryStatus; providerReference?: string | null; errorMessage?: string | null }
): Promise<NotificationDelivery | null> => {
    const {rows} = await pool.query<NotificationDelivery>(
        `UPDATE public.notification_deliveries
         SET "status" = $2,
             "providerReference" = $3,
             "errorMessage"      = $4,
             "attemptedAt"       = NOW()
         WHERE "id" = $1
         RETURNING ${DELIVERY_COLUMNS}`,
        [deliveryId, data.status, data.providerReference ?? null, data.errorMessage ?? null]
    );
    return rows[0] ?? null;
};