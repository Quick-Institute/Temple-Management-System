import {randomBytes, randomInt} from "node:crypto";
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import type {Request} from "express";
import {logAuditTrail, resolveAuditActor} from "./audit.service.js";
import {
    checkTransferDestination,
    type FamilyTransferView,
    normaliseTransferReason,
    type TransferDestinationRow,
} from "../utils/familyTransfer.js";

/*
 * Family temple transfer, server side.
 *
 * The family-facing screen used to keep this in localStorage (`data/transferStore.ts`): a request
 * lived in one browser, an approval lived in another, and nothing reached the database or the audit
 * log. This service is the persistent path the proposal actually asks for:
 *
 *   BRULE-13 / AC-17.13.5-13   a family selects a destination and the server validates it, updates
 *                              the existing account's temple association, keeps the account and its
 *                              history, records the change for audit, and needs no approval.
 *   BRULE-27 / AC-17.13.9      no duplicate family record and no deactivation is caused by a move.
 *
 * The rules that need no database are in utils/familyTransfer.ts.
 */

type FamilyRow = {
    id: string;
    familyCode: string;
    templeId: string;
    name: string;
    email: string | null;
    status: string;
};

/** The family row belonging to the signed-in account, by email - the same link the Dana flow uses. */
const findFamilyByEmail = async (email: string): Promise<FamilyRow | null> => {
    const clean = email.trim().toLowerCase();
    if (!clean) return null;

    const {rows} = await pool.query<FamilyRow>(
        `SELECT "id", "familyCode", "templeId", "name", "email", "status"
         FROM public.families
         WHERE LOWER(BTRIM("email")) = $1
         LIMIT 1`,
        [clean]
    );

    return rows[0] ?? null;
};

export interface TransferInput {
    /** A temple id, or the code / registration id printed on the temple's QR flyer. */
    destinationTempleId?: unknown;
    destinationTempleCode?: unknown;
    destinationTempleName?: unknown;
    reason?: unknown;
}

type ResolvedDestination = TransferDestinationRow;

/**
 * Resolves whatever the family picked into one temple row.
 *
 * Id first, then code, then an exact name - the picker sends the code it was built from
 * (`/temple-directory` answers registration ids), and a hand-typed name is the last resort. `LIMIT 2`
 * is deliberate: two temples sharing a name is a real possibility in Sri Lanka, and moving a family
 * into an ambiguous one silently would be worse than asking them to use the code.
 */
const resolveDestination = async (
    input: TransferInput
): Promise<ResolvedDestination | "ambiguous" | null> => {
    const id = typeof input.destinationTempleId === "string" ? input.destinationTempleId.trim() : "";
    const code =
        typeof input.destinationTempleCode === "string" ? input.destinationTempleCode.trim() : "";
    const name =
        typeof input.destinationTempleName === "string" ? input.destinationTempleName.trim() : "";

    const columns = `"id", "code", "name", "district", "status"`;

    if (id) {
        const {rows} = await pool.query<ResolvedDestination>(
            `SELECT ${columns}
             FROM public."temples"
             WHERE "id" = $1
             LIMIT 1`,
            [id]
        );
        if (rows[0]) return rows[0];
    }

    if (code) {
        const {rows} = await pool.query<ResolvedDestination>(
            `SELECT ${columns}
             FROM public."temples"
             WHERE LOWER(BTRIM("code")) = LOWER($1)
             LIMIT 2`,
            [code]
        );
        if (rows.length > 1) return "ambiguous";
        if (rows[0]) return rows[0];
    }

    if (name) {
        const {rows} = await pool.query<ResolvedDestination>(
            `SELECT ${columns}
             FROM public."temples"
             WHERE LOWER(BTRIM("name")) = LOWER($1)
             LIMIT 2`,
            [name]
        );
        if (rows.length > 1) return "ambiguous";
        if (rows[0]) return rows[0];
    }

    return null;
};

export interface SelfServiceTransferResult {
    message: string;
    transfer: FamilyTransferView;
    /** Where the family is registered now - the screen repaints from this, not from a cache. */
    family: {
        id: string;
        name: string;
        templeId: string;
        templeName: string;
        templeCode: string | null;
        templeDistrict: string | null;
    };
}

/**
 * Moves a family to another temple, in one transaction, and records it.
 *
 * No approval step exists on purpose (BRULE-13). The transaction is what makes AC-17.13.8/9 hold:
 * either the family's association, the account row and the ledger entry all change, or none of them
 * do - and because the family row is updated rather than inserted, no duplicate account can appear.
 */
export const transferFamilySelfService = async (
    req: Request,
    accountEmail: string,
    input: TransferInput
): Promise<SelfServiceTransferResult> => {
    const email = accountEmail.trim().toLowerCase();
    if (!email) throw ApiError.unauthorized("Sign in to change your registered temple.");

    const client = await pool.connect();

    try {
        await client.query("BEGIN");

        /* The row is locked: two taps on a slow connection must not write two ledger entries. */
        const familyRes = await client.query<FamilyRow>(
            `SELECT "id", "familyCode", "templeId", "name", "email", "status"
             FROM public.families
             WHERE LOWER(BTRIM("email")) = $1
             LIMIT 1 FOR UPDATE`,
            [email]
        );

        const family = familyRes.rows[0];

        if (!family) {
            throw new ApiError(
                404,
                "No family record is linked to this account, so there is no temple to change."
            );
        }

        if (family.status.trim().toLowerCase() !== "active") {
            throw new ApiError(
                409,
                "This family account is not active. Ask the temple to reactivate it before changing temples."
            );
        }

        const resolved = await resolveDestination(input);

        if (resolved === "ambiguous") {
            throw ApiError.conflict(
                "More than one temple matches that destination. Pick the temple from the list, or use its code."
            );
        }

        const verdict = checkTransferDestination(resolved, family.templeId);
        if (!verdict.ok) throw new ApiError(verdict.status, verdict.message);

        const destination = verdict.temple;
        const reason = normaliseTransferReason(input.reason);

        /* The source temple's name is read before the association changes, for the ledger and audit. */
        const sourceRes = await client.query<{ name: string; code: string | null; district: string | null }>(
            `SELECT "name", "code", "district"
             FROM public."temples"
             WHERE "id" = $1
             LIMIT 1`,
            [family.templeId]
        );
        const source = sourceRes.rows[0] ?? null;

        const transferId = `trf-${Date.now()}-${randomBytes(3).toString("hex")}`;
        const certificateNumber = `TRF-CERT-${new Date().getFullYear()}-${randomInt(1000, 10000)}`;

        /* 1. The family's association - the same row, not a new family (AC-17.13.9). */
        await client.query(
            `UPDATE public.families
             SET "templeId"  = $2,
                 "updatedAt" = CURRENT_TIMESTAMP
             WHERE "id" = $1`,
            [family.id, destination.id]
        );

        /*
         * 2. The account that signs in carries the same association. Without this the family's own
         *    header, dashboard and Dana availability would keep reading the old temple until the
         *    token was refreshed - the move would look like it had failed.
         */
        await client.query(
            `UPDATE public."users"
             SET "temple_id"   = $2,
                 "temple_name" = $3,
                 "temple_code" = $4,
                 "updated_at"  = CURRENT_TIMESTAMP
             WHERE LOWER("email") = $1`,
            [email, destination.id, destination.name, destination.code]
        );

        /* 3. The ledger entry, already in its final state. */
        const transferRes = await client.query<FamilyTransferView>(
            `INSERT INTO public."family_transfers" ("id", "familyId", "sourceTempleId", "destinationTempleId",
                                                    "destinationTemple",
                                                    "destinationTempleCode", "destinationDistrict", "transferReason",
                                                    "effectiveDate",
                                                    "authorizedBy", "certificateNumber", "status", "initiatedBy",
                                                    "requestedByEmail",
                                                    "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, $9, $10,
                     'Completed', 'self-service', $11, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             RETURNING "id",
                 "certificateNumber",
                 $12::text AS "sourceTempleName",
                 "destinationTemple",
                 "destinationTempleCode",
                 "destinationDistrict",
                 "status",
                 "transferReason" AS "reason",
                 "effectiveDate"::text AS "effectiveDate",
                 "createdAt"::text AS "createdAt",
                 "initiatedBy"`,
            [
                transferId,
                family.id,
                family.templeId,
                destination.id,
                destination.name,
                destination.code,
                destination.district,
                reason,
                family.name,
                certificateNumber,
                email,
                source?.name ?? null,
            ]
        );

        await client.query("COMMIT");

        /*
         * 4. The audit trail (AC-17.13.10, FR-14). Written after the commit and deliberately not
         *    fatal: an audit insert that fails must not roll back a completed move, and
         *    logAuditTrail already swallows its own errors.
         */
        const actor = await resolveAuditActor(req).catch(() => ({
            adminName: family.name,
            adminRole: "Family Member",
        }));

        await logAuditTrail({
            templeId: family.templeId,
            adminName: actor.adminName || family.name,
            adminRole: actor.adminRole || "Family Member",
            targetType: "Transfer",
            targetName: family.name,
            targetId: family.familyCode || family.id,
            action: "Transferred",
            reason:
                `Self-service move: ${source?.name ?? "current temple"} -> ${destination.name}. ` +
                `Reason: ${reason}`,
            statusBadge: "active",
        });

        return {
            message: `Your family is now registered with ${destination.name}.`,
            transfer: transferRes.rows[0],
            family: {
                id: family.id,
                name: family.name,
                templeId: destination.id,
                templeName: destination.name,
                templeCode: destination.code,
                templeDistrict: destination.district,
            },
        };
    } catch (error) {
        await client.query("ROLLBACK").catch(() => undefined);
        throw error;
    } finally {
        client.release();
    }
};

/** The family's own transfer history, newest first - what the transfer panel lists. */
export const listFamilyTransfers = async (accountEmail: string): Promise<FamilyTransferView[]> => {
    const family = await findFamilyByEmail(accountEmail);
    if (!family) return [];

    const {rows} = await pool.query<FamilyTransferView>(
        `SELECT ft."id",
                ft."certificateNumber",
                st."name"                AS "sourceTempleName",
                ft."destinationTemple",
                ft."destinationTempleCode",
                ft."destinationDistrict",
                ft."status",
                ft."transferReason"      AS "reason",
                ft."effectiveDate"::text AS "effectiveDate",
                ft."createdAt"::text     AS "createdAt",
                ft."initiatedBy"
         FROM public."family_transfers" ft
                  LEFT JOIN public."temples" st ON st."id" = ft."sourceTempleId"
         WHERE ft."familyId" = $1
         ORDER BY ft."createdAt" DESC
         LIMIT 50`,
        [family.id]
    );

    return rows;
};

/**
 * The temple ids a family-facing screen may read (their own temple, and nothing else). Exported for
 * the controller's own scoping and for tests that assert a family cannot read another's bookings.
 */
export const familyTempleIdOf = async (accountEmail: string): Promise<string | null> => {
    const family = await findFamilyByEmail(accountEmail);
    return family?.templeId ?? null;
};