import {randomBytes} from "crypto";
import pool from "../config/database.js";

export async function getOrCreateTemple(
    code: string,
    name: string,
    extra?: { address?: string; village?: string; district?: string; postalCode?: string }
): Promise<string> {
    const cleanCode = (code || "").trim();
    const cleanName = (name || "").trim();

    // 1. Check if temple already exists by code or by name
    if (cleanCode || cleanName) {
        const existing = await pool.query(
            `SELECT "id", "code", "name"
             FROM temples
             WHERE (LOWER("code") = LOWER($1) AND $1 <> '')
                OR (LOWER("name") = LOWER($2) AND $2 <> '')
             LIMIT 1`,
            [cleanCode, cleanName]
        );

        if (existing.rows.length > 0) {
            const found = existing.rows[0];
            // Keep code in sync if a new valid code is provided
            if (cleanCode && found.code !== cleanCode) {
                await pool.query(
                    `UPDATE temples
                     SET "code"      = $1,
                         "updatedAt" = CURRENT_TIMESTAMP
                     WHERE "id" = $2`,
                    [cleanCode, found.id]
                );
            }
            return found.id;
        }
    }

    // 2. Otherwise insert new temple record with QR Code URL
    const templeId = `tpl-${Date.now()}-${randomBytes(3).toString("hex")}`;
    const effectiveCode = cleanCode || `TPL-${Date.now().toString().slice(-4)}`;
    const effectiveName = cleanName || "Buddhist Temple";
    const qrCodeUrl = `temple.lk/join/${effectiveCode}`;

    const insertRes = await pool.query(
        `INSERT INTO temples ("id", "code", "name", "address", "village", "district", "postalCode", "qrCodeUrl",
                              "createdAt", "updatedAt")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
         RETURNING "id"`,
        [
            templeId,
            effectiveCode,
            effectiveName,
            extra?.address || "Temple Premises",
            extra?.village || "Parish",
            extra?.district || "Colombo",
            extra?.postalCode || "00100",
            qrCodeUrl
        ]
    );

    return insertRes.rows[0].id;
}

export interface RegistrationUserSyncPayload {
    role: "family-user" | "committee-member" | "temple-admin";
    firstName: string;
    lastName: string;
    email?: string | null;
    phone?: string | null;
    passwordHash?: string | null;
    templeId?: string | null;
    templeName?: string | null;
    templeCode?: string | null;
    designation?: string | null;
    committee?: string | null;
    nic?: string | null;
    address?: string | null;
    village?: string | null;
    district?: string | null;
    postalCode?: string | null;
    status?: "active" | "suspended";
}

async function resolveTempleMeta(templeId?: string | null, templeCode?: string | null, templeName?: string | null) {
    let resolvedCode = (templeCode || "").trim() || null;
    let resolvedName = (templeName || "").trim() || null;

    if (templeId && (!resolvedCode || !resolvedName)) {
        const tRes = await pool.query<{ code: string; name: string }>(
            `SELECT "code", "name"
             FROM public."temples"
             WHERE "id" = $1
             LIMIT 1`,
            [templeId]
        );
        if (tRes.rows.length > 0) {
            resolvedCode = resolvedCode || tRes.rows[0].code;
            resolvedName = resolvedName || tRes.rows[0].name;
        }
    }

    let regTempleId: string | null = null;
    if (resolvedCode || resolvedName) {
        const regRes = await pool.query<{ id: string }>(
            `SELECT id
             FROM temples
             WHERE (LOWER("code") = LOWER($1) AND $1 <> '')
                OR (LOWER("name") = LOWER($2) AND $2 <> '')
             LIMIT 1`,
            [resolvedCode || "", resolvedName || ""]
        );
        if (regRes.rows.length > 0) {
            regTempleId = regRes.rows[0].id;
        }
    }

    return {regTempleId, templeCode: resolvedCode, templeName: resolvedName};
}

/**
 * Mirrors an enrolled devotee family or committee official into `users` so they
 * can authenticate through POST /api/auth/login without duplicating or altering the auth module.
 */
export async function syncRegistrationUser(payload: RegistrationUserSyncPayload): Promise<void> {
    const cleanEmail = (payload.email || "").trim().toLowerCase();
    if (!cleanEmail || !payload.passwordHash) return;

    try {
        const {regTempleId, templeCode, templeName} = await resolveTempleMeta(
            payload.templeId,
            payload.templeCode,
            payload.templeName
        );

        // Guard against unique NIC collisions and VARCHAR column limits on mirror rows
        let safeNic: string | null = payload.nic ? payload.nic.trim().toUpperCase() : null;
        if (safeNic && (safeNic.startsWith("NIC-") || safeNic.length > 20)) safeNic = null;
        if (safeNic) {
            const nicClash = await pool.query(
                `SELECT id
                 FROM public.users
                 WHERE UPPER(nic) = UPPER($1)
                   AND LOWER(email) <> LOWER($2)
                 LIMIT 1`,
                [safeNic, cleanEmail]
            );
            if (nicClash.rows.length > 0) safeNic = null;
        }

        const safeFirstName = (payload.firstName || "Member").trim().slice(0, 100);
        const safeLastName = (payload.lastName || "-").trim().slice(0, 100);
        const safePhone = (payload.phone || "-").trim().slice(0, 30) || "-";
        const safePostalCode = payload.postalCode ? payload.postalCode.trim().slice(0, 10) : null;
        const safeCode = templeCode ? templeCode.trim().slice(0, 32) : null;

        await pool.query(
            /*
             * public.users spells the committee columns committee_name / custom_committee_name and
             * keeps a NOT NULL `name`, so the full name is built here from the two parts. Without
             * both, the mirror insert failed and the account simply never appeared.
             */
            `INSERT INTO public.users (role, first_name, last_name, name, email, phone, password_hash,
                                       temple_id, temple_name, temple_code,
                                       designation, committee_name, nic, address, village, district, postal_code,
                                       email_verified, email_verified_at, status)
             VALUES ($1, $2, $3, $18, LOWER($4), $5, $6,
                     $7, $8, $9,
                     $10, $11, $12, $13, $14, $15, $16,
                     TRUE, now(), $17)
             ON CONFLICT (email) DO UPDATE SET role              = CASE
                                                                       WHEN users.role IN ('temple-admin', 'super-admin')
                                                                           THEN users.role
                                                                       ELSE EXCLUDED.role
                 END,
                                               first_name        = EXCLUDED.first_name,
                                               last_name         = EXCLUDED.last_name,
                                               name              = EXCLUDED.name,
                                               phone             = COALESCE(NULLIF(EXCLUDED.phone, ''), users.phone),
                                               password_hash     = EXCLUDED.password_hash,
                                               temple_id         = COALESCE(EXCLUDED.temple_id, users.temple_id),
                                               temple_name       = COALESCE(EXCLUDED.temple_name, users.temple_name),
                                               temple_code       = COALESCE(EXCLUDED.temple_code, users.temple_code),
                                               designation       = COALESCE(EXCLUDED.designation, users.designation),
                                               committee_name    = COALESCE(EXCLUDED.committee_name, users.committee_name),
                                               nic               = COALESCE(EXCLUDED.nic, users.nic),
                                               address           = COALESCE(EXCLUDED.address, users.address),
                                               village           = COALESCE(EXCLUDED.village, users.village),
                                               district          = COALESCE(EXCLUDED.district, users.district),
                                               postal_code       = COALESCE(EXCLUDED.postal_code, users.postal_code),
                                               email_verified    = TRUE,
                                               email_verified_at = COALESCE(users.email_verified_at, now()),
                                               status            = EXCLUDED.status,
                                               updated_at        = now()`,
            [
                payload.role,
                safeFirstName,
                safeLastName,
                cleanEmail,
                safePhone,
                payload.passwordHash,
                regTempleId,
                templeName,
                safeCode,
                payload.designation ? payload.designation.slice(0, 150) : null,
                payload.committee ? payload.committee.slice(0, 150) : null,
                safeNic,
                payload.address || null,
                payload.village ? payload.village.slice(0, 150) : null,
                payload.district ? payload.district.slice(0, 100) : null,
                safePostalCode,
                payload.status || "active",
                /* `name` is NOT NULL here and has no default, so the mirror sends the joined name. */
                `${safeFirstName} ${safeLastName}`.trim(),
            ]
        );
    } catch (error) {
        console.warn("Registration login sync skipped:", error instanceof Error ? error.message : error);
    }
}

export async function updateRegistrationUserByEmail(
    lookupEmail: string | null | undefined,
    updates: Partial<RegistrationUserSyncPayload>
): Promise<void> {
    const cleanLookup = (lookupEmail || "").trim().toLowerCase();
    if (!cleanLookup) return;

    try {
        const existing = await pool.query(`SELECT id
                                           FROM public.users
                                           WHERE LOWER(email) = LOWER($1)
                                           LIMIT 1`, [cleanLookup]);
        if (existing.rows.length === 0) return;

        let regTempleId: string | null | undefined;
        let templeCode: string | null | undefined;
        let templeName: string | null | undefined;
        if (updates.templeId || updates.templeCode || updates.templeName) {
            const meta = await resolveTempleMeta(updates.templeId, updates.templeCode, updates.templeName);
            regTempleId = meta.regTempleId;
            templeCode = meta.templeCode;
            templeName = meta.templeName;
        }

        await pool.query(
            `UPDATE public.users
             SET first_name     = COALESCE($1, first_name),
                 last_name      = COALESCE($2, last_name),
                 email          = COALESCE($3, email),
                 phone          = COALESCE($4, phone),
                 password_hash  = COALESCE($5, password_hash),
                 temple_id      = COALESCE($6, temple_id),
                 temple_name    = COALESCE($7, temple_name),
                 temple_code    = COALESCE($8, temple_code),
                 designation    = COALESCE($9, designation),
                 committee_name = COALESCE($10, committee_name),
                 address        = COALESCE($11, address),
                 village        = COALESCE($12, village),
                 district       = COALESCE($13, district),
                 postal_code    = COALESCE($14, postal_code),
                 status         = COALESCE($15, status),
                 updated_at     = now()
             WHERE LOWER(email) = LOWER($16)`,
            [
                updates.firstName?.trim() || null,
                updates.lastName?.trim() || null,
                updates.email?.trim().toLowerCase() || null,
                updates.phone?.trim() || null,
                updates.passwordHash || null,
                regTempleId ?? null,
                templeName ?? null,
                templeCode ?? null,
                updates.designation || null,
                updates.committee || null,
                updates.address || null,
                updates.village || null,
                updates.district || null,
                updates.postalCode || null,
                updates.status || null,
                cleanLookup,
            ]
        );

        /* The full name follows the two parts, so it is recomputed from the row as it now stands. */
        await pool.query(
            `UPDATE public.users
             SET name = BTRIM(COALESCE(first_name, '') || ' ' || COALESCE(last_name, ''))
             WHERE LOWER(email) = LOWER($1)`,
            [cleanLookup]
        );
    } catch (error) {
        console.warn("Registration user update sync skipped:", error instanceof Error ? error.message : error);
    }
}

export async function syncRegistrationUserStatus(email: string | null | undefined, active: boolean): Promise<void> {
    const cleanEmail = (email || "").trim().toLowerCase();
    if (!cleanEmail) return;
    try {
        await pool.query(
            `UPDATE public.users
             SET status     = $1,
                 updated_at = now()
             WHERE LOWER(email) = LOWER($2)
               AND role NOT IN ('temple-admin', 'super-admin')`,
            [active ? "active" : "suspended", cleanEmail]
        );
    } catch (error) {
        console.warn("Registration status sync skipped:", error instanceof Error ? error.message : error);
    }
}

export async function deleteRegistrationUser(email: string | null | undefined): Promise<void> {
    const cleanEmail = (email || "").trim().toLowerCase();
    if (!cleanEmail) return;
    try {
        await pool.query(
            `DELETE
             FROM public.users
             WHERE LOWER(email) = LOWER($1)
               AND role NOT IN ('temple-admin', 'super-admin')`,
            [cleanEmail]
        );
    } catch (error) {
        console.warn("Registration delete sync skipped:", error instanceof Error ? error.message : error);
    }
}