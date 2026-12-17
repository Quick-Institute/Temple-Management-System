import { randomUUID } from "node:crypto";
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
    "relatedEntityType", "relatedEntityId", "status", "scheduledAt", "sentAt", "readAt", "createdAt"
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
    const { rows } = await pool.query<Notification>(
        `INSERT INTO public.communication_notifications (
            "id", "templeId", "recipientUserId", "recipientAddress", "channel", "title", "message",
            "relatedEntityType", "relatedEntityId", "status", "scheduledAt"
        ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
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
        `INSERT INTO public.communication_notifications (
            "id", "templeId", "recipientUserId", "recipientAddress", "channel", "title", "message",
            "relatedEntityType", "relatedEntityId", "status", "sentAt"
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11)
         ON CONFLICT DO NOTHING
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [randomUUID(), data.templeId, data.recipientUserId, data.recipientAddress ?? null,
            data.channel, data.title, data.message, data.relatedEntityType,
            data.relatedEntityId, data.status ?? "pending", data.status === "sent" ? new Date() : null]
    );
    return rows[0] ?? null;
};

/** Create the first SMTP notification, or atomically reclaim a failed one for a retry. */
export const claimEmailNotification = async (data: {
    templeId: string;
    recipientUserId: string;
    recipientAddress: string;
    title: string;
    message: string;
    relatedEntityType: string;
    relatedEntityId: string;
}): Promise<Notification | null> => {
    const {rows} = await pool.query<Notification>(
        `INSERT INTO public.communication_notifications AS existing (
            "id", "templeId", "recipientUserId", "recipientAddress", "channel", "title", "message",
            "relatedEntityType", "relatedEntityId", "status"
         ) VALUES ($1,$2,$3,$4,'email',$5,$6,$7,$8,'processing')
         ON CONFLICT ("templeId", "recipientUserId", "channel", "relatedEntityType", "relatedEntityId")
           WHERE "relatedEntityType" IN ('announcement', 'event', 'event_cancelled')
             AND "relatedEntityId" IS NOT NULL AND "recipientUserId" IS NOT NULL
         DO UPDATE SET "status" = 'processing', "sentAt" = NULL,
                       "recipientAddress" = EXCLUDED."recipientAddress",
                       "title" = EXCLUDED."title", "message" = EXCLUDED."message"
         WHERE existing."status" = 'failed'
           AND (SELECT COUNT(*) FROM public.notification_deliveries d WHERE d."notificationId" = existing."id") < 3
           AND COALESCE(
                (SELECT MAX(d."attemptedAt") FROM public.notification_deliveries d WHERE d."notificationId" = existing."id"),
                existing."createdAt"
           ) < NOW() - INTERVAL '5 minutes'
         RETURNING ${NOTIFICATION_COLUMNS}`,
        [randomUUID(), data.templeId, data.recipientUserId, data.recipientAddress,
            data.title, data.message, data.relatedEntityType, data.relatedEntityId]
    );
    return rows[0] ?? null;
};

export const claimFailedEmailRetries = async (limit = 50): Promise<Notification[]> => {
    const {rows} = await pool.query<Notification>(
        `WITH retryable AS (
            SELECT n."id"
            FROM public.communication_notifications n
            WHERE n."channel" = 'email' AND n."status" = 'failed'
              AND n."recipientAddress" IS NOT NULL
              AND n."relatedEntityType" IN ('event', 'event_cancelled')
              AND (SELECT COUNT(*) FROM public.notification_deliveries d WHERE d."notificationId" = n."id") < 3
              AND COALESCE(
                    (SELECT MAX(d."attemptedAt") FROM public.notification_deliveries d WHERE d."notificationId" = n."id"),
                    n."createdAt"
                  ) < NOW() - INTERVAL '5 minutes'
            ORDER BY n."createdAt" ASC
            LIMIT $1
            FOR UPDATE SKIP LOCKED
         )
         UPDATE public.communication_notifications n
         SET "status" = 'processing'
         FROM retryable r
         WHERE n."id" = r."id" AND n."status" = 'failed'
         RETURNING n."id", n."templeId", n."recipientUserId", n."recipientAddress",
                   n."channel", n."title", n."message", n."relatedEntityType",
                   n."relatedEntityId", n."status", n."scheduledAt", n."sentAt",
                   n."readAt", n."createdAt"`,
        [limit]
    );
    return rows;
};

export const listByRecipient = async (templeId: string, recipientUserId: string): Promise<Notification[]> => {
    const { rows } = await pool.query<Notification>(
        `SELECT ${NOTIFICATION_COLUMNS} FROM public.communication_notifications
         WHERE "templeId" = $1 AND "recipientUserId" = $2 ORDER BY "createdAt" DESC`,
        [templeId, recipientUserId]
    );
    return rows;
};

export const findById = async (notificationId: string, templeId: string): Promise<Notification | null> => {
    const { rows } = await pool.query<Notification>(
        `SELECT ${NOTIFICATION_COLUMNS} FROM public.communication_notifications
         WHERE "id" = $1 AND "templeId" = $2 LIMIT 1`,
        [notificationId, templeId]
    );
    return rows[0] ?? null;
};

export const markAsRead = async (
    notificationId: string,
    templeId: string,
    recipientUserId: string
): Promise<Notification | null> => {
    const { rows } = await pool.query<Notification>(
        `UPDATE public.communication_notifications SET "status" = 'read', "readAt" = NOW()
         WHERE "id" = $1 AND "templeId" = $2 AND "recipientUserId" = $3 AND "channel" = 'in_app'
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
        `UPDATE public.communication_notifications SET "status" = 'read', "readAt" = COALESCE("readAt", NOW())
         WHERE "templeId" = $1 AND "relatedEntityType" = $2 AND "relatedEntityId" = $3
           AND "recipientUserId" = $4 AND "channel" = 'in_app'`,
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
        `UPDATE public.communication_notifications SET "status" = $3, "sentAt" = $4
         WHERE "id" = $1 AND "templeId" = $2`,
        [notificationId, templeId, status, sentAt]
    );
};

export const createDelivery = async (data: {
    notificationId: string;
    channel: NotificationChannel;
    provider?: string | null;
    status?: DeliveryStatus;
}): Promise<NotificationDelivery> => {
    const { rows } = await pool.query<NotificationDelivery>(
        `INSERT INTO public.notification_deliveries ("id", "notificationId", "channel", "provider", "status")
         VALUES ($1,$2,$3,$4,$5) RETURNING ${DELIVERY_COLUMNS}`,
        [randomUUID(), data.notificationId, data.channel, data.provider ?? null, data.status ?? "pending"]
    );
    return rows[0];
};

export const listDeliveries = async (notificationId: string): Promise<NotificationDelivery[]> => {
    const { rows } = await pool.query<NotificationDelivery>(
        `SELECT ${DELIVERY_COLUMNS} FROM public.notification_deliveries
         WHERE "notificationId" = $1 ORDER BY "createdAt" DESC`,
        [notificationId]
    );
    return rows;
};

export const updateDeliveryStatus = async (
    deliveryId: string,
    data: {status: DeliveryStatus; providerReference?: string | null; errorMessage?: string | null}
): Promise<NotificationDelivery | null> => {
    const { rows } = await pool.query<NotificationDelivery>(
        `UPDATE public.notification_deliveries SET "status" = $2, "providerReference" = $3,
             "errorMessage" = $4, "attemptCount" = "attemptCount" + 1, "attemptedAt" = NOW()
         WHERE "id" = $1 RETURNING ${DELIVERY_COLUMNS}`,
        [deliveryId, data.status, data.providerReference ?? null, data.errorMessage ?? null]
    );
    return rows[0] ?? null;
};
