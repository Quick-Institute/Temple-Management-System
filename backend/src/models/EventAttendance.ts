
import { randomUUID } from "node:crypto";
import type {PoolClient} from "pg";
import pool from "../config/database.js";

type AttendanceQueryClient = PoolClient | typeof pool;

export type AttendanceStatus =
    | "registered"
    | "attended"
    | "absent"
    | "cancelled";

export type AttendanceRow = {
    id: string;
    eventId: string;
    templeId: string;
    participantUserId: string | null;
    participantName: string;
    participantEmail: string | null;
    status: AttendanceStatus;
    recordedByUserId: string | null;
    createdAt: Date;
    updatedAt: Date;
};

export type CreateAttendanceInput = {
    eventId: string;
    templeId: string;
    participantUserId?: string | null;
    participantName: string;
    participantEmail?: string | null;
    status?: AttendanceStatus;
    recordedByUserId?: string | null;
};

const COLUMNS = `
    "id",
    "eventId",
    "templeId",
    "participantUserId",
    "participantName",
    "participantEmail",
    "status",
    "recordedByUserId",
    "createdAt",
    "updatedAt"
`;

export const publicAttendance = (row: AttendanceRow) => ({
    id: row.id,
    eventId: row.eventId,
    templeId: row.templeId,
    participantUserId: row.participantUserId,
    participantName: row.participantName,
    participantEmail: row.participantEmail,
    status: row.status,
    recordedByUserId: row.recordedByUserId,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
});

export const listByEvent = async (
    templeId: string,
    eventId: string
): Promise<AttendanceRow[]> => {
    const { rows } = await pool.query<AttendanceRow>(
        `SELECT ${COLUMNS}
         FROM public.event_attendance
         WHERE "templeId" = $1
           AND "eventId" = $2
         ORDER BY "createdAt" DESC`,
        [templeId, eventId]
    );

    return rows;
};

export const findById = async (
    templeId: string,
    eventId: string,
    attendanceId: string
): Promise<AttendanceRow | null> => {
    const { rows } = await pool.query<AttendanceRow>(
        `SELECT ${COLUMNS}
         FROM public.event_attendance
         WHERE "templeId" = $1
           AND "eventId" = $2
           AND "id" = $3
         LIMIT 1`,
        [templeId, eventId, attendanceId]
    );

    return rows[0] ?? null;
};

export const create = async (
    input: CreateAttendanceInput,
    client: AttendanceQueryClient = pool
): Promise<AttendanceRow> => {
    const id = randomUUID();

    const { rows } = await client.query<AttendanceRow>(
        `INSERT INTO public.event_attendance (
            "id",
            "eventId",
            "templeId",
            "participantUserId",
            "participantName",
            "participantEmail",
            "status",
            "recordedByUserId",
            "createdAt",
            "updatedAt"
        )
        VALUES ($1, $2, $3, $4, $5, $6, $7, $8, NOW(), NOW())
        RETURNING ${COLUMNS}`,
        [
            id,
            input.eventId,
            input.templeId,
            input.participantUserId ?? null,
            input.participantName,
            input.participantEmail ?? null,
            input.status ?? "registered",
            input.recordedByUserId ?? null,
        ]
    );

    return rows[0];
};

export const updateStatus = async (
    templeId: string,
    eventId: string,
    attendanceId: string,
    status: AttendanceStatus,
    client: AttendanceQueryClient = pool
): Promise<AttendanceRow | null> => {
    const { rows } = await client.query<AttendanceRow>(
        `UPDATE public.event_attendance
         SET "status" = $4,
             "updatedAt" = NOW()
         WHERE "templeId" = $1
           AND "eventId" = $2
           AND "id" = $3
         RETURNING ${COLUMNS}`,
        [templeId, eventId, attendanceId, status]
    );

    return rows[0] ?? null;
};

export const remove = async (
    templeId: string,
    eventId: string,
    attendanceId: string,
    client: AttendanceQueryClient = pool
): Promise<boolean> => {
    const result = await client.query(
        `DELETE FROM public.event_attendance
         WHERE "templeId" = $1
           AND "eventId" = $2
           AND "id" = $3`,
        [templeId, eventId, attendanceId]
    );

    return result.rowCount === 1;
};
