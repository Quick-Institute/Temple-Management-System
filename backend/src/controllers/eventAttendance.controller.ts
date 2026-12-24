
import type { NextFunction, Request, Response } from "express";
import ApiError from "../utils/errors.js";
import { isValidEmail } from "../utils/validation.js";
import * as Event from "../models/Event.js";
import * as Attendance from "../models/EventAttendance.js";
import type { AttendanceStatus } from "../models/EventAttendance.js";
import {randomUUID} from "node:crypto";
import pool from "../config/database.js";
import type { AuthedRequest } from "../middleware/auth.js";
import {requireEventManage, resolveEventPermissions, recordPlatformEventAccess, type EventPermissionResult} from "../middleware/eventPermissions.js";

const ATTENDANCE_STATUSES: AttendanceStatus[] = [
    "registered",
    "attended",
    "absent",
    "cancelled",
];

const getParam = (req: Request, name: string): string => {
    const value = req.params[name];
    return Array.isArray(value) ? value[0] ?? "" : value ?? "";
};

const getUser = (req: Request) => {
    const user = (req as AuthedRequest).user;

    if (!user) {
        throw ApiError.unauthorized("Authentication is required.");
    }

    return user;
};

const checkTempleAccess = async (
    templeId: string,
    req: AuthedRequest
): Promise<EventPermissionResult> => {
    const permissions = await resolveEventPermissions(req, templeId);
    requireEventManage(permissions);
    return permissions;
};

const getEventOrThrow = async (
    templeId: string,
    eventId: string
) => {
    const event = await Event.findById(templeId, eventId);

    if (!event) {
        throw ApiError.notFound("Event not found.");
    }

    return event;
};

const attendanceResponse = (record: Attendance.AttendanceRow, role: string) => {
    if (role !== "superAdmin") return Attendance.publicAttendance(record);
    // Platform oversight needs attendance state, not family contact information.
    return {id: record.id, eventId: record.eventId, templeId: record.templeId, status: record.status, createdAt: record.createdAt, updatedAt: record.updatedAt};
};

/**
 * GET /api/temples/:templeId/events/:eventId/attendance
 */
export const listAttendance = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getParam(req, "templeId");
        const eventId = getParam(req, "eventId");

        if (!templeId || !eventId) {
            throw ApiError.badRequest("Temple ID and Event ID are required.");
        }

        const permissions = await checkTempleAccess(templeId, req as AuthedRequest);
        await getEventOrThrow(templeId, eventId);
        await recordPlatformEventAccess(permissions, user.id, eventId, "platform_attendance_viewed");

        const records = await Attendance.listByEvent(templeId, eventId);

        res.status(200).json({
            success: true,
            count: records.length,
            data: records.map((record) => attendanceResponse(record, (req as AuthedRequest).user?.role === "super-admin" ? "superAdmin" : "templeUser")),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * POST /api/temples/:templeId/events/:eventId/attendance
 */
export const createAttendance = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getParam(req, "templeId");
        const eventId = getParam(req, "eventId");

        if (!templeId || !eventId) {
            throw ApiError.badRequest("Temple ID and Event ID are required.");
        }

        await checkTempleAccess(templeId, req as AuthedRequest);
        await getEventOrThrow(templeId, eventId);

        const body: unknown = req.body;

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body)
        ) {
            throw ApiError.badRequest("A valid attendance request body is required.");
        }

        const data = body as Record<string, unknown>;
        const participantName =
            typeof data.participantName === "string"
                ? data.participantName.trim()
                : "";

        if (!participantName) {
            throw ApiError.badRequest("Participant name is required.", {
                participantName: "Participant name is required.",
            });
        }

        if (participantName.length > 200) {
            throw ApiError.badRequest("Participant name cannot exceed 200 characters.");
        }

        if (
            data.participantEmail !== undefined &&
            data.participantEmail !== null &&
            (typeof data.participantEmail !== "string" ||
                !isValidEmail(data.participantEmail))
        ) {
            throw ApiError.badRequest("Please provide a valid participant email.");
        }

        if (
            data.participantUserId !== undefined &&
            data.participantUserId !== null &&
            typeof data.participantUserId !== "string"
        ) {
            throw ApiError.badRequest("Participant user ID must be text or null.");
        }

        const client = await pool.connect();
        let record: Attendance.AttendanceRow;
        try {
            await client.query("BEGIN");
            record = await Attendance.create({
                eventId, templeId, participantName,
                participantUserId: typeof data.participantUserId === "string" ? data.participantUserId : null,
                participantEmail: typeof data.participantEmail === "string" ? data.participantEmail.trim().toLowerCase() : null,
                status: "registered", recordedByUserId: user.id,
            }, client);
            await client.query(`INSERT INTO public.event_history("id","templeId","eventId","userId","action","changes") VALUES($1,$2,$3,$4,'attendance_created',$5::jsonb)`,
                [randomUUID(), templeId, eventId, user.id, JSON.stringify({attendanceId: record.id, participantUserId: record.participantUserId, status: record.status})]);
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw error;
        } finally { client.release(); }

        res.status(201).json({
            success: true,
            message: "Participant registered successfully.",
            data: attendanceResponse(record, (req as AuthedRequest).user?.role === "super-admin" ? "superAdmin" : "templeUser"),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * PATCH /api/temples/:templeId/events/:eventId/attendance/:attendanceId
 */
export const updateAttendanceStatus = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getParam(req, "templeId");
        const eventId = getParam(req, "eventId");
        const attendanceId = getParam(req, "attendanceId");

        if (!templeId || !eventId || !attendanceId) {
            throw ApiError.badRequest(
                "Temple ID, Event ID and Attendance ID are required."
            );
        }

        await checkTempleAccess(templeId, req as AuthedRequest);
        await getEventOrThrow(templeId, eventId);

        const body: unknown = req.body;

        if (
            typeof body !== "object" ||
            body === null ||
            Array.isArray(body)
        ) {
            throw ApiError.badRequest("A valid update request body is required.");
        }

        const status = (body as Record<string, unknown>).status;

        if (
            typeof status !== "string" ||
            !ATTENDANCE_STATUSES.includes(status as AttendanceStatus)
        ) {
            throw ApiError.badRequest("A valid attendance status is required.", {
                status: "Use registered, attended, absent or cancelled.",
            });
        }

        const client = await pool.connect();
        let updated: Attendance.AttendanceRow | null;
        try {
            await client.query("BEGIN");
            const before = await Attendance.findById(templeId, eventId, attendanceId);
            if (!before) throw ApiError.notFound("Attendance record not found.");
            updated = await Attendance.updateStatus(templeId, eventId, attendanceId, status as AttendanceStatus, client);
            if (!updated) throw ApiError.notFound("Attendance record not found.");
            await client.query(`INSERT INTO public.event_history("id","templeId","eventId","userId","action","changes") VALUES($1,$2,$3,$4,'attendance_status_updated',$5::jsonb)`,
                [randomUUID(), templeId, eventId, user.id, JSON.stringify({attendanceId, from: before.status, to: updated.status})]);
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw error;
        } finally { client.release(); }

        if (!updated) {
            throw ApiError.notFound("Attendance record not found.");
        }

        res.status(200).json({
            success: true,
            message: "Attendance status updated successfully.",
            data: attendanceResponse(updated, (req as AuthedRequest).user?.role === "super-admin" ? "superAdmin" : "templeUser"),
        });
    } catch (error) {
        next(error);
    }
};

/**
 * DELETE /api/temples/:templeId/events/:eventId/attendance/:attendanceId
 */
export const deleteAttendance = async (
    req: Request,
    res: Response,
    next: NextFunction
) => {
    try {
        const user = getUser(req);
        const templeId = getParam(req, "templeId");
        const eventId = getParam(req, "eventId");
        const attendanceId = getParam(req, "attendanceId");

        if (!templeId || !eventId || !attendanceId) {
            throw ApiError.badRequest(
                "Temple ID, Event ID and Attendance ID are required."
            );
        }

        await checkTempleAccess(templeId, req as AuthedRequest);
        await getEventOrThrow(templeId, eventId);

        const client = await pool.connect();
        let deleted: boolean;
        try {
            await client.query("BEGIN");
            const before = await Attendance.findById(templeId, eventId, attendanceId);
            if (!before) throw ApiError.notFound("Attendance record not found.");
            await client.query(`INSERT INTO public.event_history("id","templeId","eventId","userId","action","changes") VALUES($1,$2,$3,$4,'attendance_deleted',$5::jsonb)`,
                [randomUUID(), templeId, eventId, user.id, JSON.stringify({attendanceId, participantUserId: before.participantUserId, status: before.status})]);
            deleted = await Attendance.remove(templeId, eventId, attendanceId, client);
            if (!deleted) throw ApiError.notFound("Attendance record not found.");
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK").catch(() => undefined);
            throw error;
        } finally { client.release(); }

        if (!deleted) {
            throw ApiError.notFound("Attendance record not found.");
        }

        res.status(200).json({
            success: true,
            message: "Attendance record deleted successfully.",
        });
    } catch (error) {
        next(error);
    }
};
