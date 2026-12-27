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

export interface PublicUserSyncPayload {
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

/** Insert a public sign-in account only when that email has no public account yet. */
export async function syncPublicUserAccount(payload: PublicUserSyncPayload): Promise<void> {
    const email = (payload.email || "").trim().toLowerCase();
    if (!email || !payload.passwordHash) return;
    const firstName = (payload.firstName || "Member").trim().slice(0, 100);
    const lastName = (payload.lastName || "-").trim().slice(0, 100);
    const templeResult = payload.templeId
        ? await pool.query<{ id: string }>(`SELECT "id"
                                            FROM public.temples
                                            WHERE "id" = $1
                                            LIMIT 1`, [payload.templeId])
        : {rows: [] as { id: string }[]};
    await pool.query(
        `INSERT INTO public.users
         ("role", "first_name", "last_name", "name", "email", "phone", "password_hash", "temple_id",
          "designation", "committee_name", "nic", "status")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
         ON CONFLICT ("email") DO NOTHING`,
        [payload.role, firstName, lastName, `${firstName} ${lastName}`.trim(), email,
            payload.phone?.trim() || null, payload.passwordHash, templeResult.rows[0]?.id ?? null,
            payload.designation?.slice(0, 150) || null, payload.committee?.slice(0, 150) || null,
            payload.nic?.trim().slice(0, 20) || null, payload.status || "active"]
    );
}

/** Keep supported contact fields in sync for a linked public account. */
export async function updatePublicUserAccountByEmail(
    lookupEmail: string | null | undefined,
    updates: Partial<PublicUserSyncPayload>
): Promise<void> {
    const email = (lookupEmail || "").trim().toLowerCase();
    if (!email) return;
    const firstName = updates.firstName?.trim() || null;
    const lastName = updates.lastName?.trim() || null;
    await pool.query(
        `UPDATE public.users
         SET "first_name"     = COALESCE($1, "first_name"),
             "last_name"      = COALESCE($2, "last_name"),
             "name"           = BTRIM(COALESCE($1, "first_name") || ' ' || COALESCE($2, "last_name")),
             "phone"          = COALESCE($3, "phone"),
             "designation"    = COALESCE($4, "designation"),
             "committee_name" = COALESCE($5, "committee_name"),
             "updated_at"     = now()
         WHERE LOWER("email") = LOWER($6)`,
        [firstName, lastName, updates.phone?.trim() || null, updates.designation || null,
            updates.committee || null, email]
    );
}

export async function updatePublicUserAccountStatus(email: string | null | undefined, active: boolean): Promise<void> {
    const cleanEmail = (email || "").trim().toLowerCase();
    if (!cleanEmail) return;
    await pool.query(
        `UPDATE public.users
         SET "status" = $1,
             "updated_at" = now()
         WHERE LOWER("email") = LOWER($2)
           AND "role" NOT IN ('temple-admin', 'super-admin')`,
        [active ? "active" : "suspended", cleanEmail]
    );
}