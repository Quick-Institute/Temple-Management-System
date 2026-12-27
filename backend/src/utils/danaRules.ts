/*
 * Dana booking cancellation - the rule, without a database.
 *
 * BRULE-21: "A family user may cancel a booking only within the cancellation rules approved by the
 * temple or project owner." §10.2.15 leaves the deadline to requirements analysis and names it as one
 * of the things that must be confirmed, so it is a *setting*, not a constant buried in a query:
 *
 *   DANA_CANCELLATION_CUTOFF_HOURS   24 by default
 *
 * Why 24 hours: a Dana session is provisioned for a named family - the temple cooks for them and
 * turns the alms turn over - so a cancellation the day before is a change the temple can still act
 * on, while one an hour before leaves them with food prepared for nobody. A deployment that wants a
 * looser or tighter rule changes one environment value; 0 means "right up to the session's start".
 *
 * Two statuses may be cancelled: Pending (nobody has acted on it yet) and Approved (the temple took
 * it, and the family changed its mind while there is still time). Rejected, Cancelled and Completed
 * cannot be cancelled - they are already end states.
 */

export type CancellableBooking = {
    status: string;
    /** "YYYY-MM-DD" as Postgres prints it. */
    bookingDate: string;
    /** "HH:MM" from the slot; missing on a slot that never set one. */
    startTime?: string | null;
};

export type CancelVerdict =
    | { ok: true }
    | { ok: false; code: "NOT_CANCELLABLE" | "DEADLINE_PASSED"; message: string };

/** The cutoff in hours, read once per call so a test (or an operator) can set it. */
export const cancellationCutoffHours = (): number => {
    const raw = Number(process.env.DANA_CANCELLATION_CUTOFF_HOURS ?? "");
    return Number.isFinite(raw) && raw >= 0 ? raw : 24;
};

/**
 * When the session starts. A slot with no start time is treated as starting at the end of its day:
 * the booking is still cancellable on the day itself, rather than being cancellable forever.
 */
export const slotStartOf = (booking: Pick<CancellableBooking, "bookingDate" | "startTime">): Date | null => {
    const date = /^\d{4}-\d{2}-\d{2}/.exec(booking.bookingDate);
    if (!date) return null;

    const clock = /^(\d{1,2}):(\d{2})/.exec((booking.startTime ?? "").trim());
    const hours = clock ? Math.min(Number(clock[1]), 23) : 23;
    const minutes = clock ? Math.min(Number(clock[2]), 59) : 59;

    /* Local time on purpose: the slot's "06:00" is the temple's wall clock, not UTC. */
    const start = new Date(`${date[0]}T00:00:00`);
    if (Number.isNaN(start.getTime())) return null;
    start.setHours(hours, minutes, 0, 0);
    return start;
};

/** The moment after which a family may no longer cancel: the session's start, minus the cutoff. */
export const cancellationDeadlineOf = (
    booking: CancellableBooking,
    cutoffHours = cancellationCutoffHours()
): Date | null => {
    const start = slotStartOf(booking);
    if (!start) return null;
    return new Date(start.getTime() - cutoffHours * 60 * 60 * 1000);
};

export const mayCancelBooking = (
    booking: CancellableBooking,
    now: Date = new Date(),
    cutoffHours = cancellationCutoffHours()
): CancelVerdict => {
    const status = booking.status.trim();

    if (status === "Cancelled") {
        return {ok: false, code: "NOT_CANCELLABLE", message: "This booking has already been cancelled."};
    }

    if (status === "Rejected" || status === "Completed") {
        return {
            ok: false,
            code: "NOT_CANCELLABLE",
            message: `A ${status.toLowerCase()} booking cannot be cancelled.`,
        };
    }

    if (status !== "Pending" && status !== "Approved") {
        return {
            ok: false,
            code: "NOT_CANCELLABLE",
            message: "Only a pending or approved booking can be cancelled.",
        };
    }

    const deadline = cancellationDeadlineOf(booking, cutoffHours);

    if (deadline && now.getTime() > deadline.getTime()) {
        return {
            ok: false,
            code: "DEADLINE_PASSED",
            message:
                cutoffHours > 0
                    ? `This booking can no longer be cancelled: the ${cutoffHours}-hour cancellation window has passed. Please contact the temple.`
                    : "This booking can no longer be cancelled because the Dana session has started. Please contact the temple.",
        };
    }

    return {ok: true};
};