import type {Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import ApiError from "../utils/errors.js";
import {assertTempleModule, type ModuleLevel} from "../middleware/templeAccess.js";

import {
    createAdminDanaBooking,
    type CreateAdminDanaBookingInput,
    type DanaBookingStatus,
    type DanaSlotStatus,
    type DanaType,
    deleteDanaAdminSlot,
    getDanaAdminBookings,
    getDanaAdminSlots,
    saveDanaAdminSlot,
    type SaveDanaSlotInput,
    updateAdminDanaBooking,
    type UpdateAdminDanaBookingInput,
    updateDanaAdminBookingStatus,
    updateDanaSlotCapacity as updateDanaSlotCapacityService,
    updateDanaSlotStatus,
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
 * May this account administer Dana for this temple?
 *
 * The temple id in the request is only a *requested* resource - it is never proof of authorization.
 * The answer comes from `assertTempleModule`, the same guard the other temple modules use, so the
 * Co-Administrator the Temple Admin appointed with the "dana" permission can actually use it:
 *
 *   Temple Admin           their own temple, always
 *   Co-Administrator       "dana: view" reads the schedule and the bookings, "dana: full" changes
 *                          slots, capacities and booking statuses
 *   Super Administrator    any temple
 *
 * Before this, the guard asked `TempleRecord.isOwner` alone and the comment above it claimed the
 * database had no Dana permission to check - `CO_ADMIN_MODULES` has carried "dana" all along, so an
 * appointed Co-Administrator was refused the module they had been granted while the Temple Admin's
 * own dashboard offered it to them.
 */
const authorizeTemple = async (
    req: AuthedRequest,
    templeId: string,
    need: ModuleLevel
): Promise<void> => {
    getCallerEmail(req);

    if (!templeId?.trim()) {
        throw ApiError.badRequest("A temple ID is required.");
    }

    await assertTempleModule(req.user, templeId, "dana", need);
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
        await authorizeTemple(req, templeId, "view");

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
        await authorizeTemple(req, templeId, "full");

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
        await authorizeTemple(req, templeId, "full");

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
        await authorizeTemple(req, templeId, "full");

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
        await authorizeTemple(req, templeId, "full");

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
        await authorizeTemple(req, templeId, "view");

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
        await authorizeTemple(req, templeId, "full");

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
        await authorizeTemple(req, templeId, "full");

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
        await authorizeTemple(req, templeId, "full");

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