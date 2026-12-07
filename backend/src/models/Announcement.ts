
import { randomUUID } from "node:crypto";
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
    updatedByUserId: row.updatedByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
});

export const listByTemple = async (
    templeId: string
): Promise<AnnouncementRow[]> => {
    const { rows } = await pool.query<AnnouncementRow>(
        `SELECT ${COLUMNS}
         FROM public.communication_announcements
         WHERE "templeId" = $1
         ORDER BY "createdAt" DESC`,
        [templeId]
    );

    return rows;
};

export const findById = async (
    templeId: string,
    id: string
): Promise<AnnouncementRow | null> => {
    const { rows } = await pool.query<AnnouncementRow>(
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

    const { rows } = await pool.query<AnnouncementRow>(
        `INSERT INTO public.communication_announcements (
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
            "createdByUserId",
            "createdAt",
            "updatedAt"
        )
        VALUES (
            $1, $2, $3, $4, $5, $6, $7, $8,
            $9, $10, $11, $12, NOW(), NOW()
        )
        RETURNING ${COLUMNS}`,
        [
            id,
            input.templeId,
            input.title,
            input.content,
            input.priority ?? "normal",
            input.audienceType ?? "all_families",
            input.audienceDetails ?? null,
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
    const { rows } = await pool.query<AnnouncementRow>(
        `UPDATE public.communication_announcements
         SET
            "title" = COALESCE($3, "title"),
            "content" = COALESCE($4, "content"),
            "priority" = COALESCE($5, "priority"),
            "audienceType" = COALESCE($6, "audienceType"),
            "audienceDetails" = COALESCE($7, "audienceDetails"),
            "status" = COALESCE($8, "status"),
            "scheduledAt" = COALESCE($9, "scheduledAt"),
            "publishedAt" = COALESCE($10, "publishedAt"),
            "expiresAt" = COALESCE($11, "expiresAt"),
            "updatedByUserId" = $12,
            "updatedAt" = NOW()
         WHERE "templeId" = $1
           AND "id" = $2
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
        ]
    );

    return rows[0] ?? null;
};

export const remove = async (
    templeId: string,
    id: string
): Promise<boolean> => {
    const result = await pool.query(
        `DELETE FROM public.communication_announcements
         WHERE "templeId" = $1
           AND "id" = $2`,
        [templeId, id]
    );

    return result.rowCount === 1;
};
