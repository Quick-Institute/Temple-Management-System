import {randomUUID} from "node:crypto";
import pool from "../config/database.js";

export type AnnouncementPriority =
    | "low"
    | "normal"
    | "high"
    | "urgent";

export type AnnouncementAudience =
    | "all_families"
    | "committee"
    | "village"
    | "specific_families";

export type AnnouncementStatus =
    | "draft"
    | "scheduled"
    | "published"
    | "archived"
    | "cancelled";

export type AnnouncementRow = {
    id: string;
    templeId: string;
    title: string;
    content: string;
    priority: AnnouncementPriority;
    audienceType: AnnouncementAudience;
    audienceDetails: Record<string, unknown> | null;
    status: AnnouncementStatus;
    scheduledAt: Date | null;
    publishedAt: Date | null;
    expiresAt: Date | null;
    dispatchCompletedAt: Date | null;
    notificationDispatchType: string | null;
    cancellationReason: string | null;
    cancelledByUserId: string | null;
    cancelledAt: Date | null;
    cancellationDispatchCompletedAt: Date | null;
    createdByName?: string | null;
    createdByUserId: string;
    updatedByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
};

export type CreateAnnouncementInput = {
    templeId: string;
    title: string;
    content: string;
    priority?: AnnouncementPriority;
    audienceType?: AnnouncementAudience;
    audienceDetails?: Record<string, unknown> | null;
    status?: AnnouncementStatus;
    scheduledAt?: Date | null;
    publishedAt?: Date | null;
    expiresAt?: Date | null;
    createdByUserId: string;
};

export type UpdateAnnouncementInput = {
    title?: string;
    content?: string;
    priority?: AnnouncementPriority;
    audienceType?: AnnouncementAudience;
    audienceDetails?: Record<string, unknown> | null;
    status?: AnnouncementStatus;
    scheduledAt?: Date | null;
    publishedAt?: Date | null;
    expiresAt?: Date | null;
    updatedByUserId: string;
    expectedStatus?: AnnouncementStatus;
};

const COLUMNS = `
    "id",
    "templeId",
    "title",
    "content",
    "priority",
    "audienceType",
    "audienceDetails",
    "status",
    "scheduledAt",
    "publishedAt",
    "expiresAt",
    "dispatchCompletedAt",
    "notificationDispatchType",
    "cancellationReason",
    "cancelledByUserId",
    "cancelledAt",
    "cancellationDispatchCompletedAt",
    "createdByUserId",
    "updatedByUserId",
    "createdAt",
    "updatedAt"
`;

export const publicAnnouncement = (row: AnnouncementRow) => ({
    id: row.id,
    templeId: row.templeId,
    title: row.title,
    content: row.content,
    priority: row.priority,
    audienceType: row.audienceType,
    audienceDetails: row.audienceDetails,
    status: row.status,
    scheduledAt: row.scheduledAt,
    publishedAt: row.publishedAt,
    expiresAt: row.expiresAt,
    createdByUserId: row.createdByUserId,
    createdByName: row.createdByName ?? null,
    updatedByUserId: row.updatedByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    cancellationReason: row.cancellationReason,
    cancelledByUserId: row.cancelledByUserId,
    cancelledAt: row.cancelledAt,
});

/** Audience-safe response shape for ordinary temple members. */
export const publicAnnouncementForUser = (row: AnnouncementRow) => ({
    id: row.id,
    templeId: row.templeId,
    title: row.title,
    content: row.content,
    priority: row.priority,
    audienceType: row.audienceType,
    status: row.status,
    scheduledAt: row.scheduledAt,
    publishedAt: row.publishedAt,
    expiresAt: row.expiresAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
    cancellationReason: row.cancellationReason,
    cancelledAt: row.cancelledAt,
});

export const listByTemple = async (
    templeId: string
): Promise<AnnouncementRow[]> => {
    const {rows} = await pool.query<AnnouncementRow>(
        `SELECT a.*, NULLIF(BTRIM(CONCAT_WS(' ', u."first_name", u."last_name")), '') AS "createdByName"
         FROM public.communication_announcements a
                  LEFT JOIN public.users u ON u.id::text = a."createdByUserId"
         WHERE a."templeId" = $1
         ORDER BY a."createdAt" DESC`,
        [templeId]
    );

    return rows;
};

export const findById = async (
    templeId: string,
    id: string
): Promise<AnnouncementRow | null> => {
    const {rows} = await pool.query<AnnouncementRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_announcements
         WHERE "templeId" = $1
           AND "id" = $2
         LIMIT 1`,
        [templeId, id]
    );

    return rows[0] ?? null;
};

export const create = async (
    input: CreateAnnouncementInput
): Promise<AnnouncementRow> => {
    const id = randomUUID();

    const {rows} = await pool.query<AnnouncementRow>(
        `INSERT INTO public.communication_announcements ("id",
                                                         "templeId",
                                                         "title",
                                                         "content",
                                                         "priority",
                                                         "audienceType",
                                                         "audienceDetails",
                                                         "status",
                                                         "scheduledAt",
                                                         "publishedAt",
                                                         "expiresAt",
                                                         "createdByUserId",
                                                         "createdAt",
                                                         "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8,
                 $9, $10, $11, $12, NOW(), NOW())
         RETURNING ${COLUMNS}`,
        [
            id,
            input.templeId,
            input.title,
            input.content,
            input.priority ?? "normal",
            input.audienceType ?? "all_families",
            input.audienceDetails ?? {},
            input.status ?? "draft",
            input.scheduledAt ?? null,
            input.publishedAt ?? null,
            input.expiresAt ?? null,
            input.createdByUserId,
        ]
    );

    return rows[0];
};

export const update = async (
    templeId: string,
    id: string,
    input: UpdateAnnouncementInput
): Promise<AnnouncementRow | null> => {
    const {rows} = await pool.query<AnnouncementRow>(
        `UPDATE public.communication_announcements
         SET "title"                    = COALESCE($3, "title"),
             "content"                  = COALESCE($4, "content"),
             "priority"                 = COALESCE($5, "priority"),
             "audienceType"             = COALESCE($6, "audienceType"),
             "audienceDetails"          = COALESCE($7, "audienceDetails"),
             "status"                   = COALESCE($8, "status"),
             "scheduledAt"              = CASE WHEN $13 THEN $9 ELSE "scheduledAt" END,
             "publishedAt"              = COALESCE($10, "publishedAt"),
             "expiresAt"                = CASE WHEN $14 THEN $11 ELSE "expiresAt" END,
             "notificationDispatchType" = CASE
                                              WHEN COALESCE($8, "status") = 'published' AND
                                                   "status" IS DISTINCT FROM 'published' THEN 'announcement'
                                              WHEN "status" = 'published' AND COALESCE($8, "status") = 'published' AND (
                                                  ($3 IS NOT NULL AND $3 IS DISTINCT FROM "title") OR
                                                  ($4 IS NOT NULL AND $4 IS DISTINCT FROM "content") OR
                                                  ($5 IS NOT NULL AND $5 IS DISTINCT FROM "priority") OR
                                                  ($6 IS NOT NULL AND $6 IS DISTINCT FROM "audienceType") OR
                                                  ($7 IS NOT NULL AND $7 IS DISTINCT FROM "audienceDetails") OR
                                                  ($13 AND $9 IS DISTINCT FROM "scheduledAt") OR
                                                  ($14 AND $11 IS DISTINCT FROM "expiresAt")
                                                  ) THEN 'announcement_update:' ||
                                                         to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS') ||
                                                         substr(md5(random()::text), 1, 8)
                                              ELSE "notificationDispatchType"
                 END,
             "dispatchCompletedAt"      = CASE
                                              WHEN COALESCE($8, "status") = 'published' AND (
                                                  "status" IS DISTINCT FROM 'published' OR
                                                  ($3 IS NOT NULL AND $3 IS DISTINCT FROM "title") OR
                                                  ($4 IS NOT NULL AND $4 IS DISTINCT FROM "content") OR
                                                  ($5 IS NOT NULL AND $5 IS DISTINCT FROM "priority") OR
                                                  ($6 IS NOT NULL AND $6 IS DISTINCT FROM "audienceType") OR
                                                  ($7 IS NOT NULL AND $7 IS DISTINCT FROM "audienceDetails") OR
                                                  ($13 AND $9 IS DISTINCT FROM "scheduledAt") OR
                                                  ($14 AND $11 IS DISTINCT FROM "expiresAt")
                                                  ) THEN NULL
                                              ELSE "dispatchCompletedAt"
                 END,
             "updatedByUserId"          = $12,
             "updatedAt"                = NOW()
         WHERE "templeId" = $1
           AND "id" = $2
           AND ($15::text IS NULL OR "status" = $15)
         RETURNING ${COLUMNS}`,
        [
            templeId,
            id,
            input.title ?? null,
            input.content ?? null,
            input.priority ?? null,
            input.audienceType ?? null,
            input.audienceDetails ?? null,
            input.status ?? null,
            input.scheduledAt ?? null,
            input.publishedAt ?? null,
            input.expiresAt ?? null,
            input.updatedByUserId,
            Object.hasOwn(input, "scheduledAt"),
            Object.hasOwn(input, "expiresAt"),
            input.expectedStatus ?? null,
        ]
    );

    return rows[0] ?? null;
};

export const cancel = async (
    templeId: string,
    id: string,
    reason: string,
    cancelledByUserId: string,
    expectedStatus: AnnouncementStatus
): Promise<AnnouncementRow | null> => {
    const {rows} = await pool.query<AnnouncementRow>(
        `UPDATE public.communication_announcements
         SET "status"                          = 'cancelled',
             "cancellationReason"              = $4,
             "cancelledByUserId"               = $5,
             "cancelledAt"                     = NOW(),
             "cancellationDispatchCompletedAt" = CASE WHEN "publishedAt" IS NULL THEN NOW() END,
             "updatedByUserId"                 = $5,
             "updatedAt"                       = NOW()
         WHERE "templeId" = $1
           AND "id" = $2
           AND "status" = $3
           AND "status" IN ('scheduled', 'published')
         RETURNING ${COLUMNS}`,
        [templeId, id, expectedStatus, reason, cancelledByUserId]
    );
    return rows[0] ?? null;
};

export const publishDue = async (announcementIds?: readonly string[]): Promise<AnnouncementRow[]> => {
    const scope = announcementIds === undefined ? "" : `AND "id" = ANY($1::text[])`;
    const values = announcementIds === undefined ? [] : [announcementIds];
    const {rows} = await pool.query<AnnouncementRow>(
        `UPDATE public.communication_announcements
         SET "status"                   = 'published',
             "publishedAt"              = NOW(),
             "notificationDispatchType" = 'announcement',
             "dispatchCompletedAt"      = NULL,
             "updatedAt"                = NOW()
         WHERE "status" = 'scheduled'
           AND "scheduledAt" <= NOW()
           AND ("expiresAt" IS NULL OR "expiresAt" > NOW()) ${scope}
         RETURNING ${COLUMNS}`,
        values
    );
    return rows;
};

/** Archive expired rows and return them so lifecycle changes can be audited. */
export const archiveExpired = async (announcementIds?: readonly string[]): Promise<AnnouncementRow[]> => {
    const scope = announcementIds === undefined ? "" : `AND "id" = ANY($1::text[])`;
    const values = announcementIds === undefined ? [] : [announcementIds];
    const {rows} = await pool.query<AnnouncementRow>(
        `UPDATE public.communication_announcements
         SET "status"    = 'archived',
             "updatedAt" = NOW()
         WHERE "status" IN ('scheduled', 'published')
           AND "expiresAt" IS NOT NULL
           AND "expiresAt" <= NOW()
             ${scope}
         RETURNING ${COLUMNS}`,
        values
    );
    return rows;
};

/** Published notices remain retryable until all audience dispatch work has completed. */
export const listPendingDispatch = async (): Promise<AnnouncementRow[]> => {
    const {rows} = await pool.query<AnnouncementRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_announcements
         WHERE "status" = 'published'
           AND "dispatchCompletedAt" IS NULL
         ORDER BY "publishedAt" ASC NULLS FIRST`
    );
    return rows;
};

export const listPendingCancellationDispatch = async (): Promise<AnnouncementRow[]> => {
    const {rows} = await pool.query<AnnouncementRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_announcements
         WHERE "status" = 'cancelled'
           AND "publishedAt" IS NOT NULL
           AND "cancellationDispatchCompletedAt" IS NULL
         ORDER BY "cancelledAt" ASC NULLS FIRST`
    );
    return rows;
};

export const markCancellationDispatchCompleted = async (templeId: string, id: string): Promise<void> => {
    await pool.query(
        `UPDATE public.communication_announcements
         SET "cancellationDispatchCompletedAt" = NOW(),
             "updatedAt"                       = NOW()
         WHERE "templeId" = $1
           AND "id" = $2
           AND "status" = 'cancelled'`,
        [templeId, id]
    );
};

export const markDispatchCompleted = async (templeId: string, id: string): Promise<void> => {
    await pool.query(
        `UPDATE public.communication_announcements
         SET "dispatchCompletedAt" = NOW(),
             "updatedAt"           = NOW()
         WHERE "templeId" = $1
           AND "id" = $2
           AND "status" = 'published'`,
        [templeId, id]
    );
};

export const remove = async (
    templeId: string,
    id: string
): Promise<boolean> => {
    const result = await pool.query(
        `DELETE
         FROM public.communication_announcements
         WHERE "templeId" = $1
           AND "id" = $2`,
        [templeId, id]
    );

    return result.rowCount === 1;
};