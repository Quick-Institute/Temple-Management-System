import {randomUUID} from "node:crypto";
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import {cancellationDeadlineOf, mayCancelBooking} from "../utils/danaRules.js";

// Dana sessions supported by the system.
export type DanaType = "morning" | "midday";

// Booking statuses used by the frontend.
export type DanaBookingStatus =
    | "Pending"
    | "Approved"
    | "Rejected"
    | "Cancelled"
    | "Completed";


// Details required when a family submits a booking.
export interface CreateDanaBookingInput {
    email: string;
    bookingDate: string;
    danaType: DanaType;
    participants: number;
    notes?: string;
    contactNumber: string;
}


// Booking statuses that occupy a capacity slot.
const OCCUPIED_STATUSES: DanaBookingStatus[] = [
    "Pending",
    "Approved",
    "Completed",
];

interface DanaFamily {
    id: string;
    templeId: string;
    name: string;
    phone: string;
    email: string | null;
    status: string;
}

/**
 * Finds the family record belonging to the authenticated login account.
 * The email must match exactly one family record, and that family must be active.
 */
export async function findActiveFamilyByEmail(
    email: string
): Promise<DanaFamily> {
    const cleanEmail = email.trim().toLowerCase();

    if (!cleanEmail) {
        throw new Error("A valid account email is required.");
    }

    const result = await pool.query<DanaFamily>(
        `SELECT "id",
                "templeId",
                "name",
                "phone",
                "email",
                "status"
         FROM public.families
         WHERE LOWER(BTRIM("email")) = $1`,
        [cleanEmail]
    );

    /*
     * These three are ordinary answers, not crashes: an account can sign in without a family record
     * (the demo family user did), two families can share an address, a family can be deactivated.
     * Thrown as plain Errors they reached the handler as 500 "Unhandled error" - they now carry the
     * status the family screens already know how to show.
     */
    if (result.rows.length === 0) {
        throw ApiError.notFound("No family record is linked to this account.");
    }

    if (result.rows.length > 1) {
        throw ApiError.conflict(
            "Multiple family records use this email. Please contact the temple administrator."
        );
    }

    const family = result.rows[0];

    if (family.status.trim().toLowerCase() !== "active") {
        throw ApiError.conflict("Your family account is not active.");
    }

    return family;
}

export interface DanaAvailability {
    templeId: string;
    bookingDate: string;
    danaType: DanaType;
    capacity: number;
    booked: number;
    available: number;
    startTime: string;
    endTime: string;
}


/**
 * Returns the available booking slot for a family's temple,
 * selected date and Dana session.
 */
export async function getDanaAvailability(
    email: string,
    bookingDate: string,
    danaType: DanaType
): Promise<DanaAvailability | null> {
    // Validate the Dana session.
    if (danaType !== "morning" && danaType !== "midday") {
        throw new Error("Invalid Dana session.");
    }

    // Validate the date format and actual calendar date.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
        throw new Error("Booking date must use YYYY-MM-DD format.");
    }

    const parsedDate = new Date(`${bookingDate}T00:00:00.000Z`);

    if (
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== bookingDate
    ) {
        throw new Error("Please provide a valid booking date.");
    }

    // Find the authenticated family's actual temple.
    const family = await findActiveFamilyByEmail(email);

    // Find the slot configured for this exact date and session.
    const result = await pool.query<{
        capacity: number;
        booked: number;
        startTime: string;
        endTime: string;
    }>(
        `SELECT settings.capacity,
                (SELECT COUNT(*)::INTEGER
                 FROM public.dana_bookings AS bookings
                 WHERE bookings."templeId" = settings."templeId"
                   AND bookings."bookingDate" = settings."slotDate"
                   AND bookings."danaType" = settings."danaType"
                   AND bookings.status = ANY ($3::TEXT[])) AS booked,
                settings."startTime"                       AS "startTime",
                settings."endTime"                         AS "endTime"
         FROM public.dana_slot_settings AS settings
         WHERE settings."templeId" = $1
           AND settings."slotDate" = $2::DATE
           AND settings."danaType" = $4
           AND settings.status = 'Open'`,
        [
            family.templeId,
            bookingDate,
            OCCUPIED_STATUSES,
            danaType,
        ]
    );
    if (result.rows.length === 0) {
        // A closed or unconfigured session is not a server error.
        return null;
    }

    const settings = result.rows[0];

    return {
        templeId: family.templeId,
        bookingDate,
        danaType,
        capacity: settings.capacity,
        booked: settings.booked,
        available: Math.max(0, settings.capacity - settings.booked),
        startTime: settings.startTime,
        endTime: settings.endTime,
    };
}


export interface CreatedDanaBooking {
    id: string;
    reference: string;
    templeId: string;
    familyId: string;
    bookingDate: string;
    danaType: DanaType;
    participants: number;
    notes: string | null;
    status: DanaBookingStatus;
}

export interface FamilyDanaBooking extends CreatedDanaBooking {
    templeName: string;
    startTime: string;
    endTime: string;
}

/**
 * Creates a family Dana booking while safely checking available capacity.
 */
export async function createDanaBooking(
    input: CreateDanaBookingInput
): Promise<CreatedDanaBooking> {
    const {
        email,
        bookingDate,
        danaType,
        participants,
        notes,
        contactNumber,
    } = input;

    // Validate the Dana session.
    if (danaType !== "morning" && danaType !== "midday") {
        throw new Error("Invalid Dana session.");
    }

    // Validate the booking date.
    if (!/^\d{4}-\d{2}-\d{2}$/.test(bookingDate)) {
        throw new Error("Booking date must use YYYY-MM-DD format.");
    }

    const parsedDate = new Date(`${bookingDate}T00:00:00.000Z`);

    if (
        Number.isNaN(parsedDate.getTime()) ||
        parsedDate.toISOString().slice(0, 10) !== bookingDate
    ) {
        throw new Error("Please provide a valid booking date.");
    }

    // Set the maximum participants based on the Dana session.
    const maxParticipants = danaType === "morning" ? 8 : 10;

    // Validate the participant count.
    if (
        !Number.isInteger(participants) ||
        participants < 1 ||
        participants > maxParticipants
    ) {
        throw new Error(
            `A ${danaType} Dana booking must have between 1 and ${maxParticipants} participants.`
        );
    }

    // Validate notes.
    const cleanNotes = notes?.trim() || null;

    if (cleanNotes && cleanNotes.length > 1000) {
        throw new Error("Booking notes cannot exceed 1000 characters.");
    }

    // Validate the booking contact number.
    const cleanContact = contactNumber.trim();

    if (!cleanContact) {
        throw ApiError.badRequest("Contact number is required.");
    }

    if (cleanContact.length > 30) {
        throw ApiError.badRequest(
            "Contact number cannot exceed 30 characters."
        );
    }

    // Find the authenticated family's actual database record.
    const family = await findActiveFamilyByEmail(email);

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Lock the family record so simultaneous booking requests
        // for this family are processed one at a time.
        await client.query(
            `SELECT id
             FROM public.families
             WHERE id = $1
                 FOR UPDATE`,
            [family.id]
        );

        // Prevent the same family from booking Morning and Midday
        // Dana separately on the same date.
        const existingBookingResult = await client.query(
            `SELECT id, "danaType", status
             FROM public.dana_bookings
             WHERE "familyId" = $1
               AND "bookingDate" = $2::DATE
               AND status = ANY ($3::TEXT[])
             LIMIT 1`,
            [
                family.id,
                bookingDate,
                OCCUPIED_STATUSES,
            ]
        );

        if (existingBookingResult.rows.length > 0) {
            throw ApiError.conflict(
                "You already have a Dana booking for this date. Please cancel your existing booking or wait for its status to be updated before making another booking."
            );
        }

        // Lock the exact date-specific Dana slot.

        // Lock the exact date-specific Dana slot.
        // This prevents concurrent bookings from exceeding its capacity.
        const settingsResult = await client.query<{
            capacity: number;
        }>(
            `SELECT capacity
             FROM public.dana_slot_settings
             WHERE "templeId" = $1
               AND "slotDate" = $2::DATE
               AND "danaType" = $3
               AND status = 'Open'
                 FOR UPDATE`,
            [family.templeId, bookingDate, danaType]
        );

        if (settingsResult.rows.length === 0) {
            throw new Error(
                "Dana session settings have not been configured for your temple."
            );
        }

        const capacity = settingsResult.rows[0].capacity;

        // Count bookings that currently occupy a slot.
        const countResult = await client.query<{ booked: number }>(
            `SELECT COUNT(*)::INTEGER AS booked
             FROM public.dana_bookings
             WHERE "templeId" = $1
               AND "bookingDate" = $2::DATE
               AND "danaType" = $3
               AND status = ANY ($4::TEXT[])`,
            [
                family.templeId,
                bookingDate,
                danaType,
                OCCUPIED_STATUSES,
            ]
        );

        const booked = countResult.rows[0].booked;

        if (booked >= capacity) {
            throw new Error("Sorry, this Dana session is fully booked.");
        }

        // Create the booking.
        const id = randomUUID();
        const reference = `DANA-${randomUUID()
            .replace(/-/g, "")
            .slice(0, 10)
            .toUpperCase()}`;

        const insertResult = await client.query<CreatedDanaBooking>(
            `INSERT INTO public.dana_bookings (id,
                                               reference,
                                               "templeId",
                                               "familyId",
                                               "bookingDate",
                                               "danaType",
                                               participants,
                                               notes,
                                               contact,
                                               "bookingSource",
                                               status,
                                               "createdAt",
                                               "updatedAt")
             VALUES ($1, $2, $3, $4, $5::DATE, $6, $7, $8, $9,
                     'family', 'Pending', NOW(), NOW())
             RETURNING
                 id,
                 reference,
                 "templeId" AS "templeId",
                 "familyId" AS "familyId",
                 "bookingDate"::TEXT AS "bookingDate",
                 "danaType" AS "danaType",
                 participants,
                 notes,
                 contact,
                 status`,
            [
                id,
                reference,
                family.templeId,
                family.id,
                bookingDate,
                danaType,
                participants,
                cleanNotes,
                cleanContact,
            ]
        );

        await client.query("COMMIT");

        return insertResult.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

export interface FamilyDanaBookingWithRules extends FamilyDanaBooking {
    /** True while the family may still cancel this booking (BRULE-21). */
    canCancel: boolean;
    /** The moment the cancellation window closes, ISO, or null when the slot has no date. */
    cancelDeadline: string | null;
}

export async function getFamilyDanaBookings(
    email: string
): Promise<FamilyDanaBookingWithRules[]> {
    const family = await findActiveFamilyByEmail(email);

    const result = await pool.query<FamilyDanaBooking>(
        `SELECT b.id,
                b.reference,
                b."templeId"          AS "templeId",
                b."familyId"          AS "familyId",
                b."bookingDate"::TEXT AS "bookingDate",
                b."danaType"          AS "danaType",
                b.participants,
                b.notes,
                b.status,
                t.name                AS "templeName",
                s."startTime"         AS "startTime",
                s."endTime"           AS "endTime"
         FROM public.dana_bookings b
                  INNER JOIN public.temples t
                             ON t.id = b."templeId"
                  INNER JOIN public.dana_slot_settings s
                             ON s."templeId" = b."templeId"
                                 AND s."danaType" = b."danaType"
                                 AND s."slotDate" = b."bookingDate"
         WHERE b."familyId" = $1
         ORDER BY b."bookingDate" DESC, b."createdAt" DESC`,
        [family.id]
    );

    /*
     * The same rule the cancel endpoint enforces, answered in the list so the screen can hide or
     * disable the button instead of offering one the API will refuse (BRULE-21, AC-BOOK-10).
     */
    return result.rows.map((booking) => {
        const verdict = mayCancelBooking(booking);
        const deadline = cancellationDeadlineOf(booking);
        return {
            ...booking,
            canCancel: verdict.ok,
            cancelDeadline: deadline ? deadline.toISOString() : null,
        };
    });
}

/**
 * Cancels a Dana booking belonging to the authenticated family - within the approved rules.
 *
 * BRULE-21 + AC-BOOK-10: cancellation is permitted, but only inside the rule the temple/project owner
 * approves. The rule used to be "Pending only", which refused a family the temple had already
 * approved, and it ignored the calendar entirely - a booking for yesterday's session was still
 * cancellable. Both halves are now decided by utils/danaRules.ts:
 *
 *   status      Pending or Approved
 *   deadline    DANA_CANCELLATION_CUTOFF_HOURS before the session starts (24 by default)
 *
 * The family is resolved from the token, so a booking id alone can never reach somebody else's row.
 */
export async function cancelFamilyDanaBooking(
    email: string,
    bookingId: string
): Promise<CreatedDanaBooking> {
    // Find the active family linked to the authenticated account.
    const family = await findActiveFamilyByEmail(email);

    const existing = await pool.query<{
        id: string;
        status: string;
        bookingDate: string;
        startTime: string | null;
    }>(
        `SELECT b.id,
                b.status,
                b."bookingDate"::TEXT AS "bookingDate",
                s."startTime"         AS "startTime"
         FROM public.dana_bookings b
                  LEFT JOIN public.dana_slot_settings s
                            ON s."templeId" = b."templeId"
                                AND s."danaType" = b."danaType"
                                AND s."slotDate" = b."bookingDate"
         WHERE b.id = $1
           AND b."familyId" = $2
         LIMIT 1`,
        [bookingId, family.id]
    );

    if (existing.rows.length === 0) {
        throw ApiError.notFound("Booking not found, or it does not belong to your family.");
    }

    const booking = existing.rows[0];
    const verdict = mayCancelBooking(booking);

    if (!verdict.ok) {
        throw new ApiError(409, verdict.message, {code: verdict.code});
    }

    const result = await pool.query<CreatedDanaBooking>(
        `UPDATE public.dana_bookings
         SET status        = 'Cancelled',
             "cancelledAt" = NOW(),
             "updatedAt"   = NOW()
         WHERE id = $1
           AND "familyId" = $2
           AND status IN ('Pending', 'Approved')
         RETURNING
             id,
             reference,
             "templeId" AS "templeId",
             "familyId" AS "familyId",
             "bookingDate"::TEXT AS "bookingDate",
             "danaType" AS "danaType",
             participants,
             notes,
             status`,
        [bookingId, family.id]
    );

    if (result.rows.length === 0) {
        /* Raced with an administrator who decided the booking between the read and the write. */
        throw ApiError.conflict(
            "This booking was changed a moment ago and can no longer be cancelled. Reload and check its status."
        );
    }

    return result.rows[0];
}