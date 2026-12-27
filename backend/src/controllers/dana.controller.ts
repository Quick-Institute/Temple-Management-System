import type {Response} from "express";
import type {AuthedRequest} from "../middleware/auth.js";
import {
    cancelFamilyDanaBooking,
    createDanaBooking,
    getDanaAvailability,
    getFamilyDanaBookings,
} from "../services/dana.service.js";
import ApiError from "../utils/errors.js";

/*
 * The Dana service reports its refusals as plain Errors ("Booking date must use YYYY-MM-DD format.",
 * "Sorry, this Dana session is fully booked.", "Dana session settings have not been configured for
 * your temple."). Without this they reach the error handler as unknown failures and every one of
 * them reaches the page as a bare 500 "Internal server error." - a booking the user could fix, told
 * as if the server had broken. An ApiError keeps its own status; anything else is a 400 carrying the
 * service's own wording.
 */
const asRefusal = (error: unknown): never => {
    if (error instanceof ApiError) throw error;
    const message = error instanceof Error && error.message
        ? error.message
        : "The Dana request could not be completed.";
    throw new ApiError(400, message);
};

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

    let result!: Awaited<ReturnType<typeof getDanaAvailability>>;
    try {
        result = await getDanaAvailability(email, bookingDate, danaType);
    } catch (error) {
        asRefusal(error);
    }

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

    let booking!: Awaited<ReturnType<typeof createDanaBooking>>;
    try {
        booking = await createDanaBooking({
            email,
            bookingDate,
            danaType,
            participants,
            notes,
            contactNumber,
        });
    } catch (error) {
        asRefusal(error);
    }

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

    let bookings!: Awaited<ReturnType<typeof getFamilyDanaBookings>>;
    try {
        bookings = await getFamilyDanaBookings(email);
    } catch (error) {
        asRefusal(error);
    }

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

    let booking!: Awaited<ReturnType<typeof cancelFamilyDanaBooking>>;
    try {
        booking = await cancelFamilyDanaBooking(email, bookingId);
    } catch (error) {
        asRefusal(error);
    }

    res.json({
        success: true,
        message: "Dana booking cancelled successfully.",
        booking,
    });
};