
import type { Response } from "express";
import type { AuthedRequest } from "../middleware/auth.js";
import ApiError from "../utils/errors.js";
import * as TempleRecord from "../models/TempleRecord.js";

import {
    getDanaAdminSlots,
    saveDanaAdminSlot,
    updateDanaSlotStatus,
    updateDanaSlotCapacity as updateDanaSlotCapacityService,
    deleteDanaAdminSlot,
    getDanaAdminBookings,
    createAdminDanaBooking,
    updateAdminDanaBooking,
    updateDanaAdminBookingStatus,
    type DanaSlotStatus,
    type DanaBookingStatus,
    type DanaType,
    type SaveDanaSlotInput,
    type CreateAdminDanaBookingInput,
    type UpdateAdminDanaBookingInput,
} from "../services/danaAdmin.service.js";

/* -------------------------------------------------------------------------- */
/* Authorization                                                              */
/* -------------------------------------------------------------------------- */

const getCallerEmail = (req: AuthedRequest): string => {
    const email = req.user?.email?.trim().toLowerCase();

    if (!email) {
        throw ApiError.unauthorized("Please sign in again.");
    }

    return email;
};

const isSuperAdmin = (req: AuthedRequest): boolean => {
    if (req.user?.role === "super-admin") {
        return true;
    }

    const email = (req.user?.email ?? "").trim().toLowerCase();

    const allowedEmails = (
        process.env.SUPER_ADMIN_EMAILS ??
        "superadmin@quicksolution.lk"
    )
        .split(",")
        .map((value) => value.trim().toLowerCase())
        .filter(Boolean);

    return Boolean(email) && allowedEmails.includes(email);
};

/**
 * A temple ID supplied by the request is only a requested resource.
 * It is never treated as proof of authorization.
 *
 * Temple owners can manage their own temple.
 * Super-admins can manage any temple.
 *
 * Co-administrator write permissions are deliberately not granted here:
 * the current database does not establish a Dana permission for them.
 */
const authorizeTemple = async (
    req: AuthedRequest,
    templeId: string
): Promise<void> => {
    const email = getCallerEmail(req);

    if (!templeId?.trim()) {
        throw ApiError.badRequest("A temple ID is required.");
    }

    if (isSuperAdmin(req)) {
        return;
    }

    const isTempleOwner = await TempleRecord.isOwner(
        templeId,
        email
    );

    if (!isTempleOwner) {
        throw new ApiError(
            403,
            "You are not authorized to manage Dana for this temple.",
            { code: "NOT_ALLOWED" }
        );
    }
};

/* -------------------------------------------------------------------------- */
/* Request helpers                                                            */
/* -------------------------------------------------------------------------- */

const getTempleId = (req: AuthedRequest): string => {
    const value =
        req.params.templeId ??
        req.body?.templeId ??
        req.query.templeId;

    return typeof value === "string" ? value.trim() : "";
};

const getString = (value: unknown): string => {
    return typeof value === "string" ? value.trim() : "";
};

const handleServiceError = (error: unknown): never => {
    if (error instanceof ApiError) {
        throw error;
    }

    if (error instanceof Error) {
        if (error.message.toLowerCase().includes("not found")) {
            throw ApiError.notFound(error.message);
        }

        throw ApiError.badRequest(error.message);
    }

    throw error;
};

/* -------------------------------------------------------------------------- */
/* GET Dana slots                                                             */
/* -------------------------------------------------------------------------- */

/**
 * GET /api/dana-admin/slots
 *
 * Query:
 * templeId
 * fromDate
 * toDate
 */
export const getSlots = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const fromDate = getString(req.query.fromDate);
        const toDate = getString(req.query.toDate);

        if (!fromDate || !toDate) {
            throw ApiError.badRequest(
                "Both fromDate and toDate are required."
            );
        }

        const slots = await getDanaAdminSlots(
            templeId,
            fromDate,
            toDate
        );

        res.json({
            success: true,
            slots,
        });
    } catch (error) {
        handleServiceError(error);
    }
};

/* -------------------------------------------------------------------------- */
/* CREATE or UPDATE a Dana slot                                               */
/* -------------------------------------------------------------------------- */

/**
 * POST /api/dana-admin/slots
 *
 * Body:
 * templeId, slotDate, danaType, capacity,
 * startTime, endTime, note
 */
export const saveSlot = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const input: SaveDanaSlotInput = {
            templeId,
            slotDate: getString(req.body?.slotDate),
            danaType: req.body?.danaType,
            capacity: Number(req.body?.capacity),
            startTime: getString(req.body?.startTime),
            endTime: getString(req.body?.endTime),
            note:
                typeof req.body?.note === "string"
                    ? req.body.note
                    : null,
        };

        const slot = await saveDanaAdminSlot(input);

        res.status(200).json({
            success: true,
            message: "Dana slot saved successfully.",
            slot,
        });
    } catch (error) {
        handleServiceError(error);
    }
};

/* -------------------------------------------------------------------------- */
/* OPEN or CLOSE a Dana slot                                                  */
/* -------------------------------------------------------------------------- */

/**
 * PATCH /api/dana-admin/slots/:id/status
 *
 * Body:
 * templeId, status
 */

export const updateSlotStatus = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const slotId = getString(req.params.id);
        const status = getString(req.body?.status);

        if (!slotId) {
            throw ApiError.badRequest("A slot ID is required.");
        }

        if (status !== "Open" && status !== "Closed") {
            throw ApiError.badRequest(
                "Status must be Open or Closed."
            );
        }

        await updateDanaSlotStatus(
            templeId,
            slotId,
            status as DanaSlotStatus
        );

        res.json({
            success: true,
            message: `Dana slot ${status.toLowerCase()} successfully.`,
        });
    } catch (error) {
        handleServiceError(error);
    }
};



export const updateDanaSlotCapacity = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const slotId = getString(req.params.id);
        const capacity = Number(req.body?.capacity);

        if (!slotId) {
            throw ApiError.badRequest("A slot ID is required.");
        }

        if (!Number.isInteger(capacity) || capacity <= 0) {
            throw ApiError.badRequest(
                "Capacity must be a positive whole number."
            );
        }

        await updateDanaSlotCapacityService(
            templeId,
            slotId,
            capacity
        );

        res.json({
            success: true,
            message: "Dana slot capacity updated successfully.",
        });
    } catch (error) {
        handleServiceError(error);
    }
};


/* -------------------------------------------------------------------------- */
/* DELETE a Dana slot                                                         */
/* -------------------------------------------------------------------------- */

/**
 * DELETE /api/dana-admin/slots/:id
 *
 * Body or query:
 * templeId
 */
export const deleteSlot = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const slotId = getString(req.params.id);

        if (!slotId) {
            throw ApiError.badRequest("A slot ID is required.");
        }

        await deleteDanaAdminSlot(
            templeId,
            slotId
        );

        res.json({
            success: true,
            message: "Dana slot deleted successfully.",
        });
    } catch (error) {
        handleServiceError(error);
    }
};

/* -------------------------------------------------------------------------- */
/* GET Dana bookings                                                          */
/* -------------------------------------------------------------------------- */

/**
 * GET /api/dana-admin/bookings
 *
 * Query:
 * templeId
 * fromDate
 * toDate
 */
export const getBookings = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const fromDate = getString(req.query.fromDate);
        const toDate = getString(req.query.toDate);

        if (!fromDate || !toDate) {
            throw ApiError.badRequest(
                "Both fromDate and toDate are required."
            );
        }

        const bookings = await getDanaAdminBookings(
            templeId,
            fromDate,
            toDate
        );

        res.json({
            success: true,
            bookings,
        });
    } catch (error) {
        handleServiceError(error);
    }
};


/* -------------------------------------------------------------------------- */
/* CREATE an Admin-assigned Dana booking                                      */
/* -------------------------------------------------------------------------- */

/**
 * POST /api/dana-admin/bookings
 *
 * Body:
 * templeId, familyId, familyName, contactNumber,
 * village, bookingDate, danaType, participants, notes
 */
export const createBooking = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const input: CreateAdminDanaBookingInput = {
            templeId,
            familyId:
                typeof req.body?.familyId === "string"
                    ? req.body.familyId.trim() || null
                    : null,
            familyName: getString(req.body?.familyName),
            contactNumber: getString(req.body?.contactNumber),
            village: getString(req.body?.village) || null,
            bookingDate: getString(req.body?.bookingDate),
            danaType: getString(req.body?.danaType) as DanaType,
            participants: Number(req.body?.participants),
            notes:
                typeof req.body?.notes === "string"
                    ? req.body.notes
                    : null,
        };

        const booking = await createAdminDanaBooking(input);

        res.status(201).json({
            success: true,
            message: "Dana booking assigned successfully.",
            booking,
        });
    } catch (error) {
        handleServiceError(error);
    }
};


/* -------------------------------------------------------------------------- */
/* UPDATE participants of an Admin Dana booking                               */
/* -------------------------------------------------------------------------- */

/**
 * PATCH /api/dana-admin/bookings/:id/participants
 *
 * Body:
 * templeId, participants
 */
export const updateBookingParticipants = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const bookingId = getString(req.params.id);

        if (!bookingId) {
            throw ApiError.badRequest("A booking ID is required.");
        }

        const input: UpdateAdminDanaBookingInput = {
            templeId,
            bookingId,
            participants: Number(req.body?.participants),
        };

        const booking = await updateAdminDanaBooking(input);

        res.json({
            success: true,
            message: "Dana booking participants updated successfully.",
            booking,
        });
    } catch (error) {
        handleServiceError(error);
    }
};

/* -------------------------------------------------------------------------- */
/* UPDATE a Dana booking status                                               */
/* -------------------------------------------------------------------------- */

/**
 * PATCH /api/dana-admin/bookings/:id/status
 *
 * Body:
 * templeId, status
 */
export const updateBookingStatus = async (
    req: AuthedRequest,
    res: Response
) => {
    try {
        const templeId = getTempleId(req);
        await authorizeTemple(req, templeId);

        const bookingId = getString(req.params.id);
        const status = getString(req.body?.status);

        const allowedStatuses: DanaBookingStatus[] = [
            "Pending",
            "Approved",
            "Rejected",
            "Cancelled",
            "Completed",
        ];

        if (!bookingId) {
            throw ApiError.badRequest("A booking ID is required.");
        }

        if (!allowedStatuses.includes(status as DanaBookingStatus)) {
            throw ApiError.badRequest(
                "Invalid Dana booking status."
            );
        }

        const booking = await updateDanaAdminBookingStatus(
            templeId,
            bookingId,
            status as DanaBookingStatus
        );

        res.json({
            success: true,
            message: "Dana booking status updated successfully.",
            booking,
        });
    } catch (error) {
        handleServiceError(error);
    }
};
