
import { randomUUID } from "node:crypto";
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";

export type DanaType = "morning" | "midday";
export type DanaSlotStatus = "Open" | "Closed";

export type DanaBookingStatus =
    | "Pending"
    | "Approved"
    | "Rejected"
    | "Cancelled"
    | "Completed";

const OCCUPIED_STATUSES: DanaBookingStatus[] = [
    "Pending",
    "Approved",
    "Completed",
];

const ALL_BOOKING_STATUSES: DanaBookingStatus[] = [
    "Pending",
    "Approved",
    "Rejected",
    "Cancelled",
    "Completed",
];

export interface DanaAdminSlot {
    id: string;
    templeId: string;
    slotDate: string;
    danaType: DanaType;
    capacity: number;
    startTime: string;
    endTime: string;
    status: DanaSlotStatus;
    note: string | null;
    booked: number;
    available: number;
}

export interface SaveDanaSlotInput {
    templeId: string;
    slotDate: string;
    danaType: DanaType;
    capacity: number;
    startTime: string;
    endTime: string;
    note?: string | null;
}

export interface CreateAdminDanaBookingInput {
    templeId: string;
    familyId?: string | null;
    familyName: string;
    contactNumber: string;
    village?: string | null;
    bookingDate: string;
    danaType: DanaType;
    participants: number;
    notes?: string | null;
}

export interface UpdateAdminDanaBookingInput {
    templeId: string;
    bookingId: string;
    participants: number;
}

export interface AdminDanaBooking {
    id: string;
    reference: string;
    templeId: string;
    familyId: string | null;
    familyName: string;
    contactNumber: string;
    registeredContact: string;
    bookingContact: string;
    bookingSource: "family" | "admin";
    village: string | null;
    temporary: boolean;
    email: string | null;
    bookingDate: string;
    danaType: DanaType;
    participants: number;
    notes: string | null;
    status: DanaBookingStatus;
    createdAt: string;
}

/* -------------------------------------------------------------------------- */
/* Validation helpers                                                         */
/* -------------------------------------------------------------------------- */

function validateTempleId(templeId: string): void {
    if (!templeId?.trim()) {
        throw new Error("A valid temple ID is required.");
    }
}

function validateDate(date: string): void {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error("Date must use YYYY-MM-DD format.");
    }

    const parsed = new Date(`${date}T00:00:00.000Z`);

    if (
        Number.isNaN(parsed.getTime()) ||
        parsed.toISOString().slice(0, 10) !== date
    ) {
        throw new Error("Please provide a valid calendar date.");
    }
}

function validateDanaType(type: string): asserts type is DanaType {
    if (type !== "morning" && type !== "midday") {
        throw new Error("Invalid Dana session.");
    }
}

function validateTime(time: string, fieldName: string): void {
    if (
        typeof time !== "string" ||
        !/^([01]\d|2[0-3]):[0-5]\d$/.test(time)
    ) {
        throw new Error(`${fieldName} must use HH:mm format.`);
    }
}


/* -------------------------------------------------------------------------- */
/* Create an Admin-assigned Dana booking                                      */
/* -------------------------------------------------------------------------- */

export async function createAdminDanaBooking(
    input: CreateAdminDanaBookingInput
): Promise<AdminDanaBooking> {
    const {
        templeId,
        familyId,
        familyName,
        contactNumber,
        village,
        bookingDate,
        danaType,
        participants,
        notes,
    } = input;

    validateTempleId(templeId);
    validateDate(bookingDate);
    validateDanaType(danaType);

    // Validate participant limits for the selected Dana session.
    const maxParticipants = danaType === "morning" ? 8 : 10;

    if (
        !Number.isInteger(participants) ||
        participants < 1 ||
        participants > maxParticipants
    ) {
        throw new Error(
            `A ${danaType} Dana booking must have between 1 and ${maxParticipants} participants.`
        );
    }

    const cleanFamilyName = familyName?.trim();
    const cleanContact = contactNumber?.trim();
    const cleanVillage = village?.trim() || null;
    const cleanNotes = notes?.trim() || null;

    if (!cleanFamilyName) {
        throw new Error("Family name is required.");
    }

    if (!cleanContact) {
        throw new Error("Contact number is required.");
    }

    if (cleanFamilyName.length > 150) {
        throw new Error("Family name cannot exceed 150 characters.");
    }

    if (cleanContact.length > 30) {
        throw new Error("Contact number cannot exceed 30 characters.");
    }

    if (cleanVillage && cleanVillage.length > 150) {
        throw new Error("Village cannot exceed 150 characters.");
    }

    if (cleanNotes && cleanNotes.length > 1000) {
        throw new Error("Booking notes cannot exceed 1000 characters.");
    }

    const isTemporary = !familyId?.trim();
    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Confirm that the selected temple exists.
        const templeResult = await client.query(
            `SELECT id
             FROM public.temples
             WHERE id = $1`,
            [templeId]
        );

        if (templeResult.rows.length === 0) {
            throw new Error("The selected temple does not exist.");
        }

        // For registered families, use their saved database details.
        let savedFamilyName = cleanFamilyName;
        let savedContact = cleanContact;
        let savedVillage = cleanVillage;

        if (!isTemporary) {
            const familyResult = await client.query<{
                name: string;
                phone: string;
                village: string | null;
            }>(
                `SELECT name, phone, village
                 FROM public.families
                 WHERE id = $1
                   AND "templeId" = $2`,
                [familyId, templeId]
            );

            if (familyResult.rows.length === 0) {
                throw new Error(
                    "The selected registered family was not found for this temple."
                );
            }

            savedFamilyName = familyResult.rows[0].name;
            savedContact = familyResult.rows[0].phone;
            savedVillage = familyResult.rows[0].village;
        }

        // Lock the selected open Dana slot to prevent overbooking.
        const slotResult = await client.query<{ capacity: number }>(
            `SELECT capacity
             FROM public.dana_slot_settings
             WHERE "templeId" = $1
               AND "slotDate" = $2::DATE
               AND "danaType" = $3
               AND status = 'Open'
               AND "deletedAt" IS NULL
             FOR UPDATE`,
            [templeId, bookingDate, danaType]
        );

        if (slotResult.rows.length === 0) {
            throw new Error(
                "No open Dana slot exists for the selected date and session."
            );
        }

        // Prevent duplicate bookings across Morning and Midday
        // for the same registered family and booking date.
        if (!isTemporary) {
            // Lock the family record to prevent simultaneous bookings.
            await client.query(
                `SELECT id
         FROM public.families
         WHERE id = $1
           AND "templeId" = $2
         FOR UPDATE`,
                [familyId, templeId],
            );

            const duplicateResult = await client.query(
                `SELECT id, "danaType", status
         FROM public.dana_bookings
         WHERE "templeId" = $1
           AND "familyId" = $2
           AND "bookingDate" = $3::DATE
           AND status = ANY($4::TEXT[])
         LIMIT 1`,
                [
                    templeId,
                    familyId,
                    bookingDate,
                    ["Pending", "Approved", "Completed"],
                ],
            );

            if (duplicateResult.rows.length > 0) {
                throw ApiError.conflict(
                    "This registered family already has a Dana booking for the selected date."
                );
            }
        }
        // Count bookings that occupy the slot.
        const countResult = await client.query<{ booked: number }>(
            `SELECT COUNT(*)::INTEGER AS booked
             FROM public.dana_bookings
             WHERE "templeId" = $1
               AND "bookingDate" = $2::DATE
               AND "danaType" = $3
               AND status = ANY($4::TEXT[])`,
            [
                templeId,
                bookingDate,
                danaType,
                OCCUPIED_STATUSES,
            ]
        );

        if (countResult.rows[0].booked >= slotResult.rows[0].capacity) {
            throw new Error("There are no available booking slots.");
        }

        // Generate the booking identifiers.
        const id = randomUUID();

        const reference = `DANA-${randomUUID()
            .replace(/-/g, "")
            .slice(0, 10)
            .toUpperCase()}`;

        // Save both registered and temporary bookings directly
        // in dana_bookings.
        const insertResult = await client.query<AdminDanaBooking>(
            `INSERT INTO public.dana_bookings (
                id,
                reference,
                "templeId",
                "familyId",
                "bookingDate",
                "danaType",
                participants,
                notes,
                status,
                temporary,
                "familyName",
                contact,
                village,
                "createdAt",
                "updatedAt"
            )
            VALUES (
                $1, $2, $3, $4, $5::DATE, $6, $7, $8,
                'Approved', $9, $10, $11, $12, NOW(), NOW()
            )
            RETURNING
                id,
                reference,
                "templeId" AS "templeId",
                "familyId" AS "familyId",
                "familyName" AS "familyName",
                contact AS "contactNumber",
                village,
                temporary,
                NULL::TEXT AS email,
                TO_CHAR("bookingDate", 'YYYY-MM-DD') AS "bookingDate",
                "danaType" AS "danaType",
                participants,
                notes,
                status,
                "createdAt"::TEXT AS "createdAt"`,
            [
                id,
                reference,
                templeId,
                isTemporary ? null : familyId,
                bookingDate,
                danaType,
                participants,
                cleanNotes,
                isTemporary,
                savedFamilyName,
                savedContact,
                savedVillage,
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


/* -------------------------------------------------------------------------- */
/* Update participants of an existing Admin Dana booking                      */
/* -------------------------------------------------------------------------- */

export async function updateAdminDanaBooking(
    input: UpdateAdminDanaBookingInput
): Promise<AdminDanaBooking> {
    const { templeId, bookingId, participants } = input;

    validateTempleId(templeId);

    if (!bookingId?.trim()) {
        throw new Error("A valid booking ID is required.");
    }

    if (!Number.isInteger(participants) || participants < 1) {
        throw new Error("Participants must be a positive whole number.");
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Find and lock the existing booking.
        const bookingResult = await client.query<{
            danaType: DanaType;
            status: DanaBookingStatus;
        }>(
            `SELECT "danaType", status
             FROM public.dana_bookings
             WHERE id = $1
               AND "templeId" = $2
             FOR UPDATE`,
            [bookingId, templeId]
        );

        if (bookingResult.rows.length === 0) {
            throw new Error("Dana booking not found for this temple.");
        }

        const booking = bookingResult.rows[0];

        // Do not allow editing a booking after it reaches a final status.
        const FINAL_BOOKING_STATUSES: DanaBookingStatus[] = [
            "Completed",
            "Rejected",
            "Cancelled",
        ];

        if (FINAL_BOOKING_STATUSES.includes(booking.status)) {
            throw new Error(
                `This booking is already ${booking.status} and cannot be edited.`
            );
        }

        const danaType = booking.danaType;

        validateDanaType(danaType);

        // Enforce the participant limit for the selected Dana session.
        const maximum = danaType === "morning" ? 8 : 10;

        if (participants > maximum) {
            throw new Error(
                `A ${danaType} Dana booking must have between 1 and ${maximum} participants.`
            );
        }

        // Update only the participant count.
        await client.query(
            `UPDATE public.dana_bookings
             SET participants = $3,
                 "updatedAt" = NOW()
             WHERE id = $1
               AND "templeId" = $2`,
            [bookingId, templeId, participants]
        );

        // Return the updated booking.
        const updated = await client.query<AdminDanaBooking>(
            `SELECT
                bookings.id,
                bookings.reference,
                bookings."templeId",
                COALESCE(bookings."familyId", '') AS "familyId",
                COALESCE(bookings."familyName", families.name, 'Unknown Family') AS "familyName",
                COALESCE(bookings.contact, families.phone, '') AS "contactNumber",
                COALESCE(families.phone, '') AS "registeredContact",
                COALESCE(bookings.contact, '') AS "bookingContact",
                bookings."bookingSource" AS "bookingSource",
                COALESCE(bookings.village, families.village) AS village,
                bookings.temporary,
                families.email,
                TO_CHAR(bookings."bookingDate", 'YYYY-MM-DD') AS "bookingDate",
                bookings."danaType",
                bookings.participants,
                bookings.notes,
                bookings.status,
                bookings."createdAt"::TEXT AS "createdAt"
             FROM public.dana_bookings AS bookings
             LEFT JOIN public.families AS families
               ON families.id = bookings."familyId"
             WHERE bookings.id = $1
               AND bookings."templeId" = $2`,
            [bookingId, templeId]
        );

        await client.query("COMMIT");

        return updated.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}


/* -------------------------------------------------------------------------- */
/* Get slots for a temple and date range                                      */
/* -------------------------------------------------------------------------- */

export async function getDanaAdminSlots(
    templeId: string,
    fromDate: string,
    toDate: string
): Promise<DanaAdminSlot[]> {
    validateTempleId(templeId);
    validateDate(fromDate);
    validateDate(toDate);

    if (fromDate > toDate) {
        throw new Error("The start date cannot be after the end date.");
    }

    const result = await pool.query<DanaAdminSlot>(
        `SELECT
            settings.id,
            settings."templeId",
            TO_CHAR(settings."slotDate", 'YYYY-MM-DD') AS "slotDate",
            settings."danaType",
            settings.capacity,
            settings."startTime",
            settings."endTime",
            settings.status,
            settings.note,
            COUNT(bookings.id) FILTER (
                WHERE bookings.status = ANY($4::TEXT[])
            )::INTEGER AS booked,
            GREATEST(
                0,
                settings.capacity - COUNT(bookings.id) FILTER (
                    WHERE bookings.status = ANY($4::TEXT[])
                )::INTEGER
            ) AS available
         FROM public.dana_slot_settings AS settings
         LEFT JOIN public.dana_bookings AS bookings
            ON bookings."templeId" = settings."templeId"
           AND bookings."bookingDate" = settings."slotDate"
           AND bookings."danaType" = settings."danaType"
         WHERE settings."templeId" = $1
           AND settings."deletedAt" IS NULL
           AND settings."slotDate" BETWEEN $2::DATE AND $3::DATE
         GROUP BY settings.id
         ORDER BY settings."slotDate", settings."danaType"`,
        [templeId, fromDate, toDate, OCCUPIED_STATUSES]
    );

    return result.rows;
}

/* -------------------------------------------------------------------------- */
/* Create a new slot or update an existing slot for the same date and session */
/* -------------------------------------------------------------------------- */

export async function saveDanaAdminSlot(
    input: SaveDanaSlotInput
): Promise<DanaAdminSlot> {
    const {
        templeId,
        slotDate,
        danaType,
        capacity,
        startTime,
        endTime,
        note,
    } = input;

    validateTempleId(templeId);
    validateDate(slotDate);
    validateDanaType(danaType);
    validateTime(startTime, "Start time");
    validateTime(endTime, "End time");

    if (startTime >= endTime) {
        throw new Error("End time must be later than start time.");
    }

    if (!Number.isInteger(capacity) || capacity < 1) {
        throw new Error("Capacity must be a positive whole number.");
    }

    const cleanNote = note?.trim() || null;

    if (cleanNote && cleanNote.length > 1000) {
        throw new Error("The note cannot exceed 1000 characters.");
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Check the temple and prevent invalid temple references.
        const templeResult = await client.query(
            `SELECT id
             FROM public.temples
             WHERE id = $1`,
            [templeId]
        );

        if (templeResult.rows.length === 0) {
            throw new Error("The selected temple does not exist.");
        }

        // Lock an existing slot before changing its capacity.
        const existing = await client.query(
            `SELECT id
             FROM public.dana_slot_settings
             WHERE "templeId" = $1
               AND "slotDate" = $2::DATE
               AND "danaType" = $3
               AND "deletedAt" IS NULL
             FOR UPDATE`,
            [templeId, slotDate, danaType]
        );

        if (existing.rows.length > 0) {
            const countResult = await client.query<{ booked: number }>(
                `SELECT COUNT(*)::INTEGER AS booked
                 FROM public.dana_bookings
                 WHERE "templeId" = $1
                   AND "bookingDate" = $2::DATE
                   AND "danaType" = $3
                   AND status = ANY($4::TEXT[])`,
                [templeId, slotDate, danaType, OCCUPIED_STATUSES]
            );

            if (capacity < countResult.rows[0].booked) {
                throw new Error(
                    "Capacity cannot be lower than the number of existing bookings."
                );
            }
        }

        const id = existing.rows[0]?.id ?? randomUUID();

        const savedSlot = await client.query<{ id: string }>(
            `INSERT INTO public.dana_slot_settings (
                id,
                "templeId",
                "slotDate",
                "danaType",
                capacity,
                "startTime",
                "endTime",
                status,
                note,
                "createdAt",
                "updatedAt"
             )
             VALUES ($1, $2, $3::DATE, $4, $5, $6, $7, 'Open', $8, NOW(), NOW())
             ON CONFLICT ("templeId", "slotDate", "danaType")
             DO UPDATE SET
                capacity = EXCLUDED.capacity,
                "startTime" = EXCLUDED."startTime",
                "endTime" = EXCLUDED."endTime",
                note = EXCLUDED.note,
                status = 'Open',
                "deletedAt" = NULL,
                "updatedAt" = NOW()
                RETURNING id`,
            [
                id,
                templeId,
                slotDate,
                danaType,
                capacity,
                startTime,
                endTime,
                cleanNote,
            ]
        );

        const savedSlotId = savedSlot.rows[0].id;

        const result = await client.query<DanaAdminSlot>(
            `SELECT
                settings.id,
                settings."templeId",
                TO_CHAR(settings."slotDate", 'YYYY-MM-DD') AS "slotDate",
                settings."danaType",
                settings.capacity,
                settings."startTime",
                settings."endTime",
                settings.status,
                settings.note,
                COUNT(bookings.id) FILTER (
                    WHERE bookings.status = ANY($2::TEXT[])
                )::INTEGER AS booked,
                GREATEST(
                    0,
                    settings.capacity - COUNT(bookings.id) FILTER (
                        WHERE bookings.status = ANY($2::TEXT[])
                    )::INTEGER
                ) AS available
             FROM public.dana_slot_settings AS settings
             LEFT JOIN public.dana_bookings AS bookings
                ON bookings."templeId" = settings."templeId"
               AND bookings."bookingDate" = settings."slotDate"
               AND bookings."danaType" = settings."danaType"
             WHERE settings.id = $1
             GROUP BY settings.id`,
            [savedSlotId, OCCUPIED_STATUSES]
        );

        await client.query("COMMIT");

        return result.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}

/* -------------------------------------------------------------------------- */
/* Open or close a Dana slot                                                  */
/* -------------------------------------------------------------------------- */

export async function updateDanaSlotStatus(
    templeId: string,
    slotId: string,
    status: DanaSlotStatus
): Promise<void> {
    validateTempleId(templeId);

    if (status !== "Open" && status !== "Closed") {
        throw new Error("Invalid Dana slot status.");
    }

    const result = await pool.query(
        `UPDATE public.dana_slot_settings
         SET status = $3,
             "updatedAt" = NOW()
         WHERE id = $1
           AND "templeId" = $2`,
        [slotId, templeId, status]
    );

    if (result.rowCount === 0) {
        throw new Error("Dana slot not found for this temple.");
    }
}


/* -------------------------------------------------------------------------- */
/* Update Dana slot capacity                                                  */
/* -------------------------------------------------------------------------- */


export async function updateDanaSlotCapacity(
    templeId: string,
    slotId: string,
    capacity: number
): Promise<void> {
    validateTempleId(templeId);

    if (!Number.isInteger(capacity) || capacity <= 0) {
        throw new Error(
            "Dana slot capacity must be a positive whole number."
        );
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Lock the active slot before checking its bookings.
        const slotResult = await client.query<{
            slotDate: string;
            danaType: DanaType;
        }>(
            `SELECT
                "slotDate"::TEXT AS "slotDate",
                "danaType"
             FROM public.dana_slot_settings
             WHERE id = $1
               AND "templeId" = $2
               AND "deletedAt" IS NULL
             FOR UPDATE`,
            [slotId, templeId]
        );

        if (slotResult.rows.length === 0) {
            throw new Error(
                "Active Dana slot not found for this temple."
            );
        }

        const slot = slotResult.rows[0];

        // Count bookings that occupy capacity.
        const countResult = await client.query<{ booked: number }>(
            `SELECT COUNT(*)::INTEGER AS booked
             FROM public.dana_bookings
             WHERE "templeId" = $1
               AND "bookingDate" = $2::DATE
               AND "danaType" = $3
               AND status = ANY($4::TEXT[])`,
            [
                templeId,
                slot.slotDate,
                slot.danaType,
                OCCUPIED_STATUSES,
            ]
        );

        const booked = countResult.rows[0].booked;

        if (capacity < booked) {
            throw new Error(
                `Capacity cannot be lower than the ${booked} existing bookings.`
            );
        }

        await client.query(
            `UPDATE public.dana_slot_settings
             SET capacity = $3,
                 "updatedAt" = NOW()
             WHERE id = $1
               AND "templeId" = $2
               AND "deletedAt" IS NULL`,
            [slotId, templeId, capacity]
        );

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}



/* -------------------------------------------------------------------------- */
/* Soft-delete a Dana slot and cancel its existing bookings                  */
/* -------------------------------------------------------------------------- */

export async function deleteDanaAdminSlot(
    templeId: string,
    slotId: string
): Promise<void> {
    validateTempleId(templeId);

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        // Find and lock the active slot.
        const slot = await client.query(
            `SELECT "slotDate", "danaType"
             FROM public.dana_slot_settings
             WHERE id = $1
               AND "templeId" = $2
               AND "deletedAt" IS NULL
             FOR UPDATE`,
            [slotId, templeId]
        );

        if (slot.rows.length === 0) {
            throw new Error("Dana slot not found for this temple.");
        }

        const { slotDate, danaType } = slot.rows[0];

        // Cancel all bookings that are not already cancelled.
        await client.query(
            `UPDATE public.dana_bookings
             SET status = 'Cancelled',
                 "cancelledAt" = NOW(),
                 "updatedAt" = NOW()
             WHERE "templeId" = $1
               AND "bookingDate" = $2::DATE
               AND "danaType" = $3
               AND status <> 'Cancelled'`,
            [templeId, slotDate, danaType]
        );

        // Soft-delete the slot while preserving its database record.
        await client.query(
            `UPDATE public.dana_slot_settings
             SET status = 'Closed',
                 "deletedAt" = NOW(),
                 "updatedAt" = NOW()
             WHERE id = $1
               AND "templeId" = $2`,
            [slotId, templeId]
        );

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}


/* -------------------------------------------------------------------------- */
/* Get bookings for one temple, including temporary families                 */
/* -------------------------------------------------------------------------- */

export async function getDanaAdminBookings(
    templeId: string,
    fromDate: string,
    toDate: string
): Promise<AdminDanaBooking[]> {
    validateTempleId(templeId);
    validateDate(fromDate);
    validateDate(toDate);

    if (fromDate > toDate) {
        throw new Error("The start date cannot be after the end date.");
    }

    const result = await pool.query<AdminDanaBooking>(
        `SELECT
            bookings.id,
            bookings.reference,
            bookings."templeId",
            COALESCE(bookings."familyId", '') AS "familyId",
            COALESCE(bookings."familyName", families.name, 'Unknown Family') AS "familyName",
            COALESCE(bookings.contact, families.phone, '') AS "contactNumber",
            COALESCE(families.phone, '') AS "registeredContact",
            COALESCE(bookings.contact, families.phone, '') AS "bookingContact",
            bookings."bookingSource" AS "bookingSource",
            COALESCE(bookings.village, families.village) AS village,
            bookings.temporary,
            families.email,
            TO_CHAR(bookings."bookingDate", 'YYYY-MM-DD') AS "bookingDate",
            bookings."danaType",
            bookings.participants,
            bookings.notes,
            bookings.status,
            bookings."createdAt"::TEXT AS "createdAt"
         FROM public.dana_bookings AS bookings
         LEFT JOIN public.families AS families
           ON families.id = bookings."familyId"
         WHERE bookings."templeId" = $1
           AND bookings."bookingDate" BETWEEN $2::DATE AND $3::DATE
         ORDER BY bookings."bookingDate" DESC, bookings."createdAt" DESC`,
        [templeId, fromDate, toDate]
    );

    return result.rows;
}

/* -------------------------------------------------------------------------- */
/* Approve, reject, cancel or complete a booking                              */
/* -------------------------------------------------------------------------- */

export async function updateDanaAdminBookingStatus(
    templeId: string,
    bookingId: string,
    newStatus: DanaBookingStatus
): Promise<AdminDanaBooking> {
    validateTempleId(templeId);

    if (!ALL_BOOKING_STATUSES.includes(newStatus)) {
        throw new Error("Invalid Dana booking status.");
    }

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        const bookingResult = await client.query<{
            bookingDate: string;
            danaType: DanaType;
            status: DanaBookingStatus;
        }>(
            `SELECT
                "bookingDate"::TEXT AS "bookingDate",
                "danaType",
                status
             FROM public.dana_bookings
             WHERE id = $1
               AND "templeId" = $2
             FOR UPDATE`,
            [bookingId, templeId]
        );

        if (bookingResult.rows.length === 0) {
            throw new Error("Dana booking not found for this temple.");
        }

        const booking = bookingResult.rows[0];

        // Prevent changes after a booking reaches a final status.
        const FINAL_BOOKING_STATUSES: DanaBookingStatus[] = [
            "Completed",
            "Rejected",
            "Cancelled",
        ];

        if (FINAL_BOOKING_STATUSES.includes(booking.status)) {
            throw new Error(
                `This booking is already ${booking.status} and cannot be changed.`
            );
        }

        // Lock the matching slot while changing a capacity-occupying status.
        const slotResult = await client.query(
            `SELECT id, capacity
             FROM public.dana_slot_settings
             WHERE "templeId" = $1
               AND "slotDate" = $2::DATE
               AND "danaType" = $3
             FOR UPDATE`,
            [templeId, booking.bookingDate, booking.danaType]
        );

        if (slotResult.rows.length === 0) {
            throw new Error("The Dana slot for this booking no longer exists.");
        }

        const wasOccupied = OCCUPIED_STATUSES.includes(booking.status);
        const willBeOccupied = OCCUPIED_STATUSES.includes(newStatus);

        if (!wasOccupied && willBeOccupied) {
            const countResult = await client.query<{ booked: number }>(
                `SELECT COUNT(*)::INTEGER AS booked
                 FROM public.dana_bookings
                 WHERE "templeId" = $1
                   AND "bookingDate" = $2::DATE
                   AND "danaType" = $3
                   AND status = ANY($4::TEXT[])`,
                [
                    templeId,
                    booking.bookingDate,
                    booking.danaType,
                    OCCUPIED_STATUSES,
                ]
            );

            if (countResult.rows[0].booked >= slotResult.rows[0].capacity) {
                throw new Error("There are no available booking slots.");
            }
        }

        await client.query(
            `UPDATE public.dana_bookings
             SET status = $3,
                 "updatedAt" = NOW(),
                 "cancelledAt" = CASE
                    WHEN $3 = 'Cancelled' THEN NOW()
                    ELSE NULL
                 END
             WHERE id = $1
               AND "templeId" = $2`,
            [bookingId, templeId, newStatus]
        );

        const updated = await client.query<AdminDanaBooking>(
            `SELECT
                bookings.id,
                bookings.reference,
                bookings."templeId",
                bookings."familyId",
                families.name AS "familyName",
                COALESCE(families.phone, '') AS "contactNumber",
                COALESCE(families.phone, '') AS "registeredContact",
                COALESCE(bookings.contact, '') AS "bookingContact",
                bookings."bookingSource" AS "bookingSource",
                families.email,
                TO_CHAR(bookings."bookingDate", 'YYYY-MM-DD') AS "bookingDate",
                bookings."danaType",
                bookings.participants,
                bookings.notes,
                bookings.status,
                bookings."createdAt"::TEXT AS "createdAt"
             FROM public.dana_bookings AS bookings
             JOIN public.families AS families
               ON families.id = bookings."familyId"
             WHERE bookings.id = $1
               AND bookings."templeId" = $2`,
            [bookingId, templeId]
        );

        await client.query("COMMIT");

        return updated.rows[0];
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
}
