/*
 * Family temple transfer - the rules, without a database.
 *
 * The proposal says two things about a family changing its registered temple, and they only look
 * like they disagree:
 *
 *   §8.4 / §10.2.16   "a controlled transfer-request workflow ... following the required approval or
 *                      validation" - with "final transfer approval responsibilities ... confirmed with
 *                      the relevant stakeholders" left open.
 *   BRULE-13 / AC-17.13.6 / US-22 / BRULE-26
 *                      "self-service ... Admin approval must not be required", and the Temple Admin
 *                      and Co-Administrator "must not be required to approve" one.
 *
 * The second group is the specific, testable rule set (its own acceptance criteria AC-17.13.5-13 and
 * its own test row in the traceability matrix), and the first group's "or validation" is exactly the
 * self-service path: the *workflow* is validate-then-record, not wait-for-a-human. Where the two
 * really do conflict - approval required vs. approval forbidden - the explicit prohibition wins, and
 * neither the Super Administrator nor the temple may be made to gate the move.
 *
 * What is left is a rule set that can be enforced on the server (AC-17.13.13) and checked in a unit
 * test without a database, which is what this file holds. The queries live in
 * services/familyTransfer.service.ts.
 */

/** The temple columns a destination is judged on. */
export type TransferDestinationRow = {
    id: string;
    code: string | null;
    name: string;
    district: string | null;
    /** The record's review state: 'Active', 'Pending approval', 'Suspended', ... */
    status: string;
};

export type DestinationVerdict =
    | { ok: true; temple: TransferDestinationRow }
    | { ok: false; status: number; message: string };

/**
 * "Is this temple able to receive the family account?" (§10.2.16, AC-17.13.7, AC-17.13.12).
 *
 * The picker in the family's own screen is built from `GET /api/temple-directory`, which lists
 * temples whose status is 'Active'. The same rule is applied here, so a code typed by hand (or sent
 * by curl) cannot move a family to a temple that is still waiting for approval, has been suspended,
 * or is queued for deletion - and the refusal names the temple's actual state instead of saying
 * "not found".
 */
export const checkTransferDestination = (
    temple: TransferDestinationRow | null,
    currentTempleId: string | null
): DestinationVerdict => {
    if (!temple) {
        return {
            ok: false,
            status: 404,
            message:
                "No temple matches that destination. Check the temple name or code and try again.",
        };
    }

    if (currentTempleId && temple.id === currentTempleId) {
        return {
            ok: false,
            status: 409,
            message: `Your family is already registered with ${temple.name}.`,
        };
    }

    if (temple.status !== "Active") {
        return {
            ok: false,
            status: 409,
            message:
                `${temple.name} cannot take a family account right now ` +
                `(status: ${temple.status}). Your current temple has not changed.`,
        };
    }

    return {ok: true, temple};
};

/** Longest reason kept: the ledger is a record, not a forum. */
export const MAX_REASON_LENGTH = 500;

/**
 * A reason is optional - BRULE-13 asks only that the move be validated and recorded - but when one is
 * given it is trimmed and bounded, so a pasted document cannot fill the ledger.
 */
export const normaliseTransferReason = (raw: unknown): string => {
    const text = typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
    if (!text) return "Registered temple changed by the family (self-service).";
    return text.slice(0, MAX_REASON_LENGTH);
};

/**
 * The two statuses a self-service transfer can end in.
 *
 * `Completed` is the one that describes the move: the family's association has already been updated
 * by the time the row is written. `Rejected` is never written by this path - a refused transfer
 * leaves no ledger row and returns an error, because nothing changed to record.
 */
export type SelfServiceTransferStatus = "Completed";

/** A transfer the family can read back: its own history, oldest first on the screen. */
export type FamilyTransferView = {
    id: string;
    certificateNumber: string | null;
    sourceTempleName: string | null;
    destinationTemple: string;
    destinationTempleCode: string | null;
    destinationDistrict: string | null;
    status: string;
    reason: string;
    effectiveDate: string | null;
    createdAt: string | null;
    initiatedBy: string | null;
};