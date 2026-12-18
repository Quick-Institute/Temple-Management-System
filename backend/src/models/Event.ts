
import { randomUUID } from "node:crypto";
import pool from "../config/database.js";

export type EventStatus =
    | "draft"
    | "pending_approval"
    | "approved"
    | "published"
    | "cancelled"
    | "rejected";

export type EventRow = {
    id: string;
    templeId: string;
    title: string;
    description: string | null;
    category: string | null;
    venue: string | null;
    startAt: Date;
    endAt: Date | null;
    isRecurring: boolean;
    recurrenceRule: Record<string, unknown>;
    audience: Record<string, unknown>;
    status: EventStatus;
    notificationDispatchPending: boolean;
    notificationDispatchType: string | null;
    createdByUserId: string;
    createdByRole: string;
    approvedByUserId: string | null;
    approvedAt: Date | null;
    publishedAt: Date | null;
    createdAt: Date;
    updatedAt: Date;
};

export type CreateEventInput = {
    templeId: string;
    title: string;
    description?: string | null;
    category?: string | null;
    venue?: string | null;
    startAt: Date;
    endAt?: Date | null;
    isRecurring?: boolean;
    recurrenceRule?: Record<string, unknown>;
    audience?: Record<string, unknown>;
    status?: EventStatus;
    createdByUserId: string;
    createdByRole: string;
};

export type UpdateEventInput = {
    title?: string;
    description?: string | null;
    category?: string | null;
    venue?: string | null;
    startAt?: Date;
    endAt?: Date | null;
    isRecurring?: boolean;
    recurrenceRule?: Record<string, unknown>;
    audience?: Record<string, unknown>;
    status?: EventStatus;
};

const COLUMNS = `
    "id", "templeId", "title", "description", "category",
    "venue", "startAt", "endAt", "isRecurring",
    "recurrenceRule", "audience", "status",
    "createdByUserId", "createdByRole",
    "approvedByUserId", "approvedAt", "publishedAt", "notificationDispatchPending", "notificationDispatchType",
    "createdAt", "updatedAt"
`;

export const publicEvent = (row: EventRow) => ({
    id: row.id,
    templeId: row.templeId,
    title: row.title,
    description: row.description,
    category: row.category,
    venue: row.venue,
    startAt: row.startAt,
    endAt: row.endAt,
    isRecurring: row.isRecurring,
    recurrenceRule: row.recurrenceRule,
    audience: row.audience,
    status: row.status,
    createdByUserId: row.createdByUserId,
    createdByRole: row.createdByRole,
    approvedByUserId: row.approvedByUserId,
    approvedAt: row.approvedAt,
    publishedAt: row.publishedAt,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
});

export const findById = async (
    templeId: string,
    id: string
): Promise<EventRow | undefined> => {
    const { rows } = await pool.query<EventRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_events
         WHERE "templeId" = $1 AND "id" = $2`,
        [templeId, id]
    );

    return rows[0];
};

export const listByTemple = async (
    templeId: string
): Promise<EventRow[]> => {
    const { rows } = await pool.query<EventRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_events
         WHERE "templeId" = $1
         ORDER BY "startAt" DESC`,
        [templeId]
    );

    return rows;
};

export const create = async (
    input: CreateEventInput
): Promise<EventRow> => {
    const id = randomUUID();

    const { rows } = await pool.query<EventRow>(
        `INSERT INTO public.communication_events (
            "id", "templeId", "title", "description", "category",
            "venue", "startAt", "endAt", "isRecurring",
            "recurrenceRule", "audience", "status",
            "createdByUserId", "createdByRole"
         )
         VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8, $9,
            $10::jsonb, $11::jsonb, $12, $13, $14
         )
         RETURNING ${COLUMNS}`,
        [
            id,
            input.templeId,
            input.title,
            input.description ?? null,
            input.category ?? null,
            input.venue ?? null,
            input.startAt,
            input.endAt ?? null,
            input.isRecurring ?? false,
            JSON.stringify(input.recurrenceRule ?? {}),
            JSON.stringify(input.audience ?? { type: "all_families" }),
            input.status ?? "draft",
            input.createdByUserId,
            input.createdByRole,
        ]
    );

    return rows[0];
};

export const update = async (
    templeId: string,
    id: string,
    input: UpdateEventInput
): Promise<EventRow | undefined> => {
    const { rows } = await pool.query<EventRow>(
        `UPDATE public.communication_events
         SET
            "title" = COALESCE($3, "title"),
            "description" = CASE WHEN $4::boolean THEN $5::text ELSE "description" END,
            "category" = CASE WHEN $6::boolean THEN $7::text ELSE "category" END,
            "venue" = CASE WHEN $8::boolean THEN $9::text ELSE "venue" END,
            "startAt" = COALESCE($10::timestamptz, "startAt"),
            "endAt" = CASE WHEN $11::boolean THEN $12::timestamptz ELSE "endAt" END,
            "isRecurring" = COALESCE($13::boolean, "isRecurring"),
            "recurrenceRule" = COALESCE($14::jsonb, "recurrenceRule"),
            "audience" = COALESCE($15::jsonb, "audience"),
            "status" = COALESCE($16::varchar, "status"),
            "notificationDispatchPending" = CASE
                WHEN ($16::varchar IN ('published', 'cancelled') AND $16::varchar IS DISTINCT FROM "status")
                  OR ("status" = 'published' AND COALESCE($16::varchar, "status") = 'published' AND (
                    ($3 IS NOT NULL AND $3 IS DISTINCT FROM "title") OR
                    ($4::boolean AND $5::text IS DISTINCT FROM "description") OR
                    ($6::boolean AND $7::text IS DISTINCT FROM "category") OR
                    ($8::boolean AND $9::text IS DISTINCT FROM "venue") OR
                    ($10::timestamptz IS NOT NULL AND $10::timestamptz IS DISTINCT FROM "startAt") OR
                    ($11::boolean AND $12::timestamptz IS DISTINCT FROM "endAt") OR
                    ($13::boolean IS NOT NULL AND $13::boolean IS DISTINCT FROM "isRecurring") OR
                    ($14::jsonb IS NOT NULL AND $14::jsonb IS DISTINCT FROM "recurrenceRule") OR
                    ($15::jsonb IS NOT NULL AND $15::jsonb IS DISTINCT FROM "audience")
                  )) THEN TRUE
                ELSE "notificationDispatchPending"
            END,
            "notificationDispatchType" = CASE
                WHEN $16::varchar IN ('published', 'cancelled') AND $16::varchar IS DISTINCT FROM "status"
                    THEN CASE WHEN $16::varchar = 'cancelled' THEN 'event_cancelled' ELSE 'event' END
                WHEN "status" = 'published' AND COALESCE($16::varchar, "status") = 'published' AND (
                    ($3 IS NOT NULL AND $3 IS DISTINCT FROM "title") OR
                    ($4::boolean AND $5::text IS DISTINCT FROM "description") OR
                    ($6::boolean AND $7::text IS DISTINCT FROM "category") OR
                    ($8::boolean AND $9::text IS DISTINCT FROM "venue") OR
                    ($10::timestamptz IS NOT NULL AND $10::timestamptz IS DISTINCT FROM "startAt") OR
                    ($11::boolean AND $12::timestamptz IS DISTINCT FROM "endAt") OR
                    ($13::boolean IS NOT NULL AND $13::boolean IS DISTINCT FROM "isRecurring") OR
                    ($14::jsonb IS NOT NULL AND $14::jsonb IS DISTINCT FROM "recurrenceRule") OR
                    ($15::jsonb IS NOT NULL AND $15::jsonb IS DISTINCT FROM "audience")
                  ) THEN 'event_update:' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS') || substr(md5(random()::text), 1, 8)
                ELSE "notificationDispatchType"
            END,
            "updatedAt" = NOW()
         WHERE "templeId" = $1 AND "id" = $2
         RETURNING ${COLUMNS}`,
        [
            templeId,
            id,
            input.title ?? null,
            Object.hasOwn(input, "description"),
            input.description ?? null,
            Object.hasOwn(input, "category"),
            input.category ?? null,
            Object.hasOwn(input, "venue"),
            input.venue ?? null,
            input.startAt ?? null,
            Object.hasOwn(input, "endAt"),
            input.endAt ?? null,
            input.isRecurring ?? null,
            input.recurrenceRule ? JSON.stringify(input.recurrenceRule) : null,
            input.audience ? JSON.stringify(input.audience) : null,
            input.status ?? null,
        ]
    );

    return rows[0];
};

export const listPendingNotificationDispatch = async (limit = 50): Promise<EventRow[]> => {
    const {rows} = await pool.query<EventRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_events
         WHERE "notificationDispatchPending" = TRUE
           AND "status" IN ('published', 'cancelled')
         ORDER BY "updatedAt" ASC
         LIMIT $1`,
        [Math.min(Math.max(limit, 1), 200)]
    );
    return rows;
};

export const markNotificationDispatchCompleted = async (templeId: string, id: string): Promise<void> => {
    await pool.query(
        `UPDATE public.communication_events
         SET "notificationDispatchPending" = FALSE, "updatedAt" = NOW()
         WHERE "templeId" = $1 AND "id" = $2`,
        [templeId, id]
    );
};

export const remove = async (
    templeId: string,
    id: string
): Promise<boolean> => {
    const { rowCount } = await pool.query(
        `DELETE FROM public.communication_events
         WHERE "templeId" = $1 AND "id" = $2`,
        [templeId, id]
    );

    return (rowCount ?? 0) > 0;
};
