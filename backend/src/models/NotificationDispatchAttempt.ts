import {randomUUID} from "node:crypto";
import pool from "../config/database.js";

export type DispatchAttempt = {
    id: string;
    templeId: string;
    sourceType: "announcement" | "event";
    sourceId: string;
    attemptNumber: number;
    status: "processing" | "completed" | "failed";
    eligibleRecipients: number;
    createdNotifications: number;
    duplicatesSkipped: number;
    failureReason: string | null;
    startedAt: Date;
    completedAt: Date | null;
};

const COLUMNS = `"id", "templeId", "sourceType", "sourceId", "attemptNumber", "status",
    "eligibleRecipients", "createdNotifications", "duplicatesSkipped", "failureReason", "startedAt", "completedAt"`;

export const start = async (templeId: string, sourceType: DispatchAttempt["sourceType"], sourceId: string): Promise<DispatchAttempt> => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");
        const lockKey = `${templeId}:${sourceType}:${sourceId}`;
        await client.query("SELECT pg_advisory_xact_lock(hashtextextended($1, 0))", [lockKey]);
        const {rows} = await client.query<DispatchAttempt>(
            `INSERT INTO public.communication_notification_dispatch_attempts (
                "id", "templeId", "sourceType", "sourceId", "attemptNumber", "status"
             ) SELECT $1, $2, $3, $4, COALESCE(MAX("attemptNumber"), 0) + 1, 'processing'
               FROM public.communication_notification_dispatch_attempts
              WHERE "templeId" = $2 AND "sourceType" = $3 AND "sourceId" = $4
             RETURNING ${COLUMNS}`,
            [randomUUID(), templeId, sourceType, sourceId]
        );
        await client.query("COMMIT");
        return rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

export const finish = async (id: string, result: {
    status: "completed" | "failed";
    eligibleRecipients: number;
    createdNotifications: number;
    duplicatesSkipped: number;
    failureReason?: string | null;
}): Promise<void> => {
    await pool.query(
        `UPDATE public.communication_notification_dispatch_attempts
            SET "status" = $2, "eligibleRecipients" = $3, "createdNotifications" = $4,
                "duplicatesSkipped" = $5, "failureReason" = $6, "completedAt" = NOW()
          WHERE "id" = $1 AND "status" = 'processing'`,
        [id, result.status, result.eligibleRecipients, result.createdNotifications,
            result.duplicatesSkipped, result.failureReason?.slice(0, 2000) ?? null]
    );
};

export const listBySource = async (templeId: string, sourceType: DispatchAttempt["sourceType"], sourceId: string): Promise<DispatchAttempt[]> => {
    const {rows} = await pool.query<DispatchAttempt>(
        `SELECT ${COLUMNS} FROM public.communication_notification_dispatch_attempts
          WHERE "templeId" = $1 AND "sourceType" = $2 AND "sourceId" = $3
          ORDER BY "attemptNumber" DESC LIMIT 50`,
        [templeId, sourceType, sourceId]
    );
    return rows;
};
