
import type { NextFunction, Request, Response } from "express";
import ApiError from "../utils/errors.js";
import { isValidEmail } from "../utils/validation.js";
import * as Event from "../models/Event.js";
import * as Attendance from "../models/EventAttendance.js";
import type { AttendanceStatus } from "../models/EventAttendance.js";
import type { AuthedRequest } from "../middleware/auth.js";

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
    user: { id: string; email: string; role: string }
): Promise<void> => {
    if (user.role === "super-admin") return;

    const { default: pool } = await import("../config/database.js");

    const { rows } = await pool.query(
        `SELECT
            EXISTS (
                SELECT 1
                FROM public."temple_owners"
                WHERE "templeId" = $1
                  AND LOWER("email") = LOWER($2)
            ) AS is_owner,
            EXISTS (
                SELECT 1
                FROM public."temple_co_admins"
                WHERE "templeId" = $1
                  AND LOWER("email") = LOWER($2)
                  AND "status" = 'Active'
            ) AS is_active_co_admin`,
        [templeId, user.email]
    );

    const access = rows[0];

    if (!access || (!access.is_owner && !access.is_active_co_admin)) {
        throw new ApiError(
            403,
            "You do not have permission to manage attendance for this temple.",
            { code: "TEMPLE_ACCESS_DENIED" }
        );
    }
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

        await checkTempleAccess(templeId, user);
        await getEventOrThrow(templeId, eventId);

        const records = await Attendance.listByEvent(templeId, eventId);

        res.status(200).json({
            success: true,
            count: records.length,
            data: records.map(Attendance.publicAttendance),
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

        await checkTempleAccess(templeId, user);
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

        const record = await Attendance.create({
            eventId,
            templeId,
            participantName,
            participantUserId:
                typeof data.participantUserId === "string"
                    ? data.participantUserId
                    : null,
            participantEmail:
                typeof data.participantEmail === "string"
                    ? data.participantEmail.trim().toLowerCase()
                    : null,
            status: "registered",
            recordedByUserId: user.id,
        });

        res.status(201).json({
            success: true,
            message: "Participant registered successfully.",
            data: Attendance.publicAttendance(record),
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

        await checkTempleAccess(templeId, user);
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

        const updated = await Attendance.updateStatus(
            templeId,
            eventId,
            attendanceId,
            status as AttendanceStatus
        );

        if (!updated) {
            throw ApiError.notFound("Attendance record not found.");
        }

        res.status(200).json({
            success: true,
            message: "Attendance status updated successfully.",
            data: Attendance.publicAttendance(updated),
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

        await checkTempleAccess(templeId, user);
        await getEventOrThrow(templeId, eventId);

        const deleted = await Attendance.remove(
            templeId,
            eventId,
            attendanceId
        );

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
