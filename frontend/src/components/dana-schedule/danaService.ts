import {danaApi} from "../../services/api";

export interface DanaSlot {
    id: string;
    name: string;
    time: string;
    capacity: number;
    image: string;
    alt: string;
    booked?: number;
    available?: number;
}

export type BookingStatus = "Pending" | "Approved" | "Rejected" | "Cancelled" | "Completed";

export interface DanaBookingRecord {
    id: string;
    reference: string;
    templeId: string;
    date: string;
    slotId: string;
    familyId: string | null;
    familyName?: string;
    contactNumber?: string;
    participants: number;
    notes?: string;
    status: BookingStatus;
}

export interface DanaBooking extends DanaBookingRecord {
    danaType: string;
    time: string;
    templeName: string;
    /** From the API: the approved cancellation rule (BRULE-21). */
    canCancel?: boolean;
    cancelDeadline?: string | null;
}

export interface BookDanaSlotInput {
    templeId: string;
    date: string;
    slotId: string;
    familyId?: string | null;
    familyName: string;
    contactNumber: string;
    participants: number;
    notes?: string;
}

export const TEMPLES = [
    {id: 'nelligala', name: 'Nelligala Temple'},
    {id: 'kataragama', name: 'Kataragama Temple'},
    {id: 'kelaniya', name: 'Kelaniya Raja Maha Vihara'},
];

export const DANA_SLOTS: DanaSlot[] = [
    {
        id: 'morning',
        name: 'Morning Dana',
        time: '6:30 AM - 8:00 AM',
        capacity: 10,
        image: '/morning-dana.png',
        alt: 'Morning Dana meal offering'
    },
    {
        id: 'midday',
        name: 'Midday Dana',
        time: '10:30 AM - 12:00 PM',
        capacity: 15,
        image: '/midday-dana.png',
        alt: 'Midday Dana meal offering'
    },
];

export const DEFAULT_TEMPLE_ID = 'nelligala';
export const DEFAULT_DATE = (() => {
    const today = new Date();
    const year = today.getFullYear();
    const month = String(today.getMonth() + 1).padStart(2, '0');
    const day = String(today.getDate()).padStart(2, '0');

    return `${year}-${month}-${day}`;
})();


export async function getDanaAvailability({
                                              date
                                          }: {
    templeId: string;
    date: string;
}): Promise<DanaSlot[]> {
    if (!date || !/^\d{4}-\d{2}-\d{2}$/.test(date)) {
        throw new Error("Please select a valid date.");
    }

    // Load Morning and Midday independently.
    const [morningResult, middayResult] = await Promise.all([
        danaApi.getAvailability(date, "morning"),
        danaApi.getAvailability(date, "midday")
    ]);

    const availabilityByType = {
        morning: morningResult.availability,
        midday: middayResult.availability
    };

    // Return only sessions that currently have availability.
    return DANA_SLOTS.flatMap((slot) => {
        const availability =
            availabilityByType[slot.id as "morning" | "midday"];

        if (!availability) {
            return [];
        }

        return [{
            ...slot,
            time: `${availability.startTime} - ${availability.endTime}`,
            capacity: availability.capacity,
            booked: availability.booked,
            available: availability.available
        }];
    });
}


export async function bookDanaSlot({
                                       date,
                                       slotId,
                                       familyName,
                                       contactNumber,
                                       participants,
                                       notes
                                   }: BookDanaSlotInput): Promise<DanaBookingRecord> {
    const slot = DANA_SLOTS.find((item) => item.id === slotId);

    if (!slot) {
        throw new Error("This Dana slot does not exist.");
    }

    if (slotId !== "morning" && slotId !== "midday") {
        throw new Error("Please select a valid Dana session.");
    }

    const response = await danaApi.createBooking({
        bookingDate: date,
        danaType: slotId,
        participants,
        notes,
        contactNumber
    });

    const booking = response.booking;

    return {
        id: booking.id,
        reference: booking.reference,
        templeId: booking.templeId,
        date: booking.bookingDate,
        slotId: booking.danaType,
        familyId: booking.familyId,
        familyName,
        contactNumber,
        participants: booking.participants,
        notes: booking.notes ?? undefined,
        status: booking.status
    };
}

/* ------------------------------------------------------------------ *
 * My Bookings API
 * Replace the bodies of `getMyBookings` and `cancelDanaBooking` with fetch
 * calls when the backend is ready; the My Bookings page does not change.
 * ------------------------------------------------------------------ */

export const BOOKING_STATUSES = ['Pending', 'Approved', 'Rejected', 'Cancelled', 'Completed'];


/*
 * Whether the family may still cancel (BRULE-21).
 *
 * The server is the authority: it answers `canCancel` from the approved rule - Pending or Approved,
 * and only until DANA_CANCELLATION_CUTOFF_HOURS before the session starts. The status check below is
 * the fallback for a deployment that has not been redeployed yet, so the button never appears on a
 * finished booking even then.
 */
export const canCancelBooking = (
    booking?: (Pick<DanaBookingRecord, 'status'> & { canCancel?: boolean }) | null
): boolean => booking?.canCancel ?? (booking?.status === 'Pending' || booking?.status === 'Approved');


/* Newest Dana date first; the newest reference wins when dates tie. */

export async function getMyBookings(): Promise<DanaBooking[]> {
    const response = await danaApi.getMyBookings();

    return response.bookings.map((booking) => {
        const slot = DANA_SLOTS.find(
            (item) => item.id === booking.danaType
        );

        const familyBooking = booking as typeof booking & {
            templeName?: string;
            startTime?: string;
            endTime?: string;
        };

        return {
            id: booking.id,
            reference: booking.reference,
            templeId: booking.templeId,
            date: booking.bookingDate,
            slotId: booking.danaType,
            familyId: booking.familyId,
            participants: booking.participants,
            notes: booking.notes ?? undefined,
            status: booking.status,
            danaType: slot?.name ?? "Dana",
            time: familyBooking.startTime && familyBooking.endTime
                ? `${familyBooking.startTime} - ${familyBooking.endTime}`
                : slot?.time ?? "",
            templeName: familyBooking.templeName ?? "",
            canCancel: booking.canCancel,
            cancelDeadline: booking.cancelDeadline ?? null
        };
    });
}

export async function cancelDanaBooking(
    bookingId: string
): Promise<DanaBooking> {
    const response = await danaApi.cancelBooking(bookingId);
    const booking = response.booking;

    const slot = DANA_SLOTS.find(
        (item) => item.id === booking.danaType
    );

    return {
        id: booking.id,
        reference: booking.reference,
        templeId: booking.templeId,
        date: booking.bookingDate,
        slotId: booking.danaType,
        familyId: booking.familyId,
        participants: booking.participants,
        notes: booking.notes ?? undefined,
        status: booking.status,
        danaType: slot?.name ?? "Dana",
        time: slot?.time ?? "",
        templeName: ""
    };
}

/* "2026-10-30" -> "Fri, 30 Oct 2026" (deterministic, no locale quirks). */
const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

export function formatDanaDate(isoDate: string): string {
    const [year, month, day] = (isoDate ?? '').split('-').map(Number);
    if (!year || !month || !day) return '';
    const date = new Date(year, month - 1, day);
    return `${WEEKDAYS[date.getDay()]}, ${String(day).padStart(2, '0')} ${MONTHS[month - 1]} ${year}`;
}