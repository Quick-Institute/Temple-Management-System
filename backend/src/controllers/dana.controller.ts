
import type { Response } from "express";
import type { AuthedRequest } from "../middleware/auth.js";
import {
    getDanaAvailability,
    createDanaBooking,
    getFamilyDanaBookings,
    cancelFamilyDanaBooking,
} from "../services/dana.service.js";
import ApiError from "../utils/errors.js";

// Ensure the request belongs to an authenticated family user.
const getFamilyEmail = (req: AuthedRequest): string => {
    if (!req.user) {
        throw ApiError.unauthorized("Authentication is required.");
    }

    if (req.user.role !== "family-user") {
        throw ApiError.unauthorized(
            "Only family users can access Dana bookings."
        );
    }

    return req.user.email;
};

/** GET /api/dana/availability */
export const availability = async (
    req: AuthedRequest,
    res: Response
) => {
    const email = getFamilyEmail(req);
    const bookingDate = String(req.query.bookingDate ?? "");
    const danaType = String(req.query.danaType ?? "");

    if (danaType !== "morning" && danaType !== "midday") {
        throw ApiError.badRequest("Please select a valid Dana session.");
    }

    const result = await getDanaAvailability(
        email,
        bookingDate,
        danaType
    );

    res.json({
        success: true,
        availability: result,
    });
};

/** POST /api/dana/bookings */

export const createBooking = async (
    req: AuthedRequest,
    res: Response
) => {
    const email = getFamilyEmail(req);

    const {
        bookingDate,
        danaType,
        participants,
        notes,
        contactNumber,
    } = req.body ?? {};

    if (
        typeof bookingDate !== "string" ||
        typeof danaType !== "string" ||
        typeof participants !== "number" ||
        (notes !== undefined && typeof notes !== "string") ||
        typeof contactNumber !== "string"
    ) {
        throw ApiError.badRequest("Invalid Dana booking details.");
    }

    if (danaType !== "morning" && danaType !== "midday") {
        throw ApiError.badRequest("Please select a valid Dana session.");
    }

    const booking = await createDanaBooking({
        email,
        bookingDate,
        danaType,
        participants,
        notes,
        contactNumber,
    });

    res.status(201).json({
        success: true,
        message: "Dana booking created successfully.",
        booking,
    });
};

/** GET /api/dana/bookings/mine */
export const myBookings = async (
    req: AuthedRequest,
    res: Response
) => {
    const email = getFamilyEmail(req);

    const bookings = await getFamilyDanaBookings(email);

    res.json({
        success: true,
        count: bookings.length,
        bookings,
    });
};

/** PATCH /api/dana/bookings/:id/cancel */
export const cancelBooking = async (
    req: AuthedRequest,
    res: Response
) => {
    const email = getFamilyEmail(req);
    const bookingId = String(req.params.id ?? "").trim();

    if (!bookingId) {
        throw ApiError.badRequest("A valid booking ID is required.");
    }

    const booking = await cancelFamilyDanaBooking(email, bookingId);

    res.json({
        success: true,
        message: "Dana booking cancelled successfully.",
        booking,
    });
};
