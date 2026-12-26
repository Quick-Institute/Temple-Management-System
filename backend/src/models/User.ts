import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import {
    normalisePreferences,
    NOTICE_TYPES,
    type NoticeChannel,
    type Preferences,
    type PreferencesPatch,
} from "../utils/notificationPreferences.js";

/**
 * Everything that touches the `users` table.
 *
 * One file per table: the SQL and the row mapping of `users` live together here.
 */
export type UserRow = {
    id: string;
    role: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    /** NULL for an account created by Google: it signs in with the provider until a password is set. */
    password_hash: string | null;
    temple_id: string | null;
    temple_name: string | null;
    temple_code: string | null;
    designation: string | null;
    designation_other: string | null;
    committee_name: string | null;
    custom_committee_name: string | null;
    nic: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postal_code: string | null;
    /** The picture (`/uploads/avatar/...`) and its key (`avatar/<file>`); both may be absent on an older row. */
    avatar_url: string | null;
    avatar_public_id: string | null;
    email_verified: boolean;
    email_verified_at: Date | null;
    /** False until the profile-completion portal has everything the chosen role needs. */
    profile_completed: boolean;
    profile_completed_at: Date | null;
    status: string;
    created_at: Date;
    updated_at: Date;
};

/*
 * One schema, one user table.
 *
 * Accounts, families, committees and the modules all live in `public.users`; there is no second
 * `registration` schema. A database that still has one is folded into this table once by
 * `npm run migrate:unified` (script/migrate-unified-schema.ts), which copies the rows and drops the
 * schema - the code never reads it.
 */
const USERS_TABLE = "public.users";

const isRegistrationId = (id: string): boolean =>
    /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(id);
const isPublicId = (id: string): boolean => /^\d+$/.test(id);

/** What the API returns - never the password hash. */
export type PublicUser = ReturnType<typeof publicUser>;

const COLUMNS = `
    id, role, first_name, last_name, email, phone, password_hash,
    temple_id, temple_name, temple_code,
    designation, designation_other,
    committee_name, custom_committee_name,
    nic, address, village, district, postal_code,
    avatar_url, avatar_public_id,
    email_verified, email_verified_at, profile_completed, profile_completed_at,
    status, created_at, updated_at
`;

export const publicUser = (row: Partial<UserRow> | null | undefined) => {
    if (!row) return null;
    return {
        id: row.id,
        role: row.role,
        firstName: row.first_name,
        lastName: row.last_name,
        email: row.email,
        phone: row.phone,
        templeId: row.temple_id ?? null,
        templeName: row.temple_name ?? null,
        templeCode: row.temple_code ?? null,
        designation: row.designation ?? null,
        designationOther: row.designation_other ?? null,
        committee: row.committee_name ?? null,
        committeeOther: row.custom_committee_name ?? null,
        nic: row.nic ?? null,
        address: row.address ?? null,
        village: row.village ?? null,
        district: row.district ?? null,
        postalCode: row.postal_code ?? null,
        /* Every endpoint that returns a user now returns the picture with it, so a listing can draw
           the same avatar the top bar draws without a second request per row. */
        avatarUrl: row.avatar_url ?? null,
        emailVerified: Boolean(row.email_verified),
        emailVerifiedAt: row.email_verified_at ?? null,
        /* Whether the details this role needs are all stored - the portal and the banner both read it. */
        profileCompleted: Boolean(row.profile_completed),
        /* False for a Google account that has never set a password, so the UI can offer one. */
        hasPassword: Boolean(row.password_hash),
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
};

export const findByEmail = async (email: string): Promise<UserRow | undefined> => {
    // Login reads both deployed account stores. Explicit aliases keep the rest of the
    // authentication flow on its established snake_case UserRow contract.
    const {rows: publicRows} = await pool.query<UserRow>(
        `SELECT "id"::text AS id, "role", "firstName" AS first_name, "lastName" AS last_name,
                "email", COALESCE("phone", '') AS phone, "passwordHash" AS password_hash,
                "templeId"::text AS temple_id, NULL::text AS temple_name, NULL::text AS temple_code,
                "designation", "customDesignation" AS designation_other,
                "committeeName" AS committee_name, "customCommitteeName" AS custom_committee_name,
                NULL::text AS nic, NULL::text AS address, NULL::text AS village,
                NULL::text AS district, NULL::text AS postal_code, NULL::text AS avatar_url,
                NULL::text AS avatar_public_id, TRUE AS email_verified, NULL::timestamptz AS email_verified_at,
                "status", "createdAt" AS created_at, "updatedAt" AS updated_at
         FROM public.users WHERE LOWER("email") = LOWER($1)`,
        [email]
    );
    const {rows: registrationRows} = await pool.query<UserRow>(
        `SELECT id::text AS id, role, first_name, last_name, email, COALESCE(phone, '') AS phone,
                password_hash, temple_id::text AS temple_id, temple_name, temple_code,
                designation, designation_other, committee AS committee_name,
                committee_other AS custom_committee_name, nic, address, village, district, postal_code,
                avatar_url, avatar_public_id, email_verified, email_verified_at, status, created_at, updated_at
         FROM registration.users WHERE LOWER(email) = LOWER($1)`,
        [email]
    );
    // A shared email across stores is ambiguous; fail closed rather than selecting an arbitrary
    // credential or account state.
    if (publicRows.length + registrationRows.length !== 1) return undefined;
    return publicRows[0] ?? registrationRows[0];
};

export const findByNic = async (nic: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `SELECT ${COLUMNS}
         FROM ${USERS_TABLE}
         WHERE UPPER(nic) = UPPER($1)`,
        [nic]
    );
    return rows[0];
};

/**
 * The account holding this number, if any. `phone` is unique across the system: one number, one
 * person - a number that already registered cannot be used to register again.
 */
export const findByPhone = async (phone: string, excludeId?: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<{id: string}>(
        `SELECT "id"::text AS id FROM public.users
         WHERE "phone" = $1 AND ($2::text IS NULL OR "id"::text <> $2::text)
         UNION ALL
         SELECT id::text AS id FROM registration.users
         WHERE phone = $1 AND ($2::text IS NULL OR id::text <> $2::text)
         LIMIT 1`, [phone, excludeId ?? null]
    );
    return rows[0] ? findById(rows[0].id) : undefined;
};

export const findById = async (id: string): Promise<UserRow | undefined> => {
    // UUID subjects belong to registration.users; integer subjects belong to public.users.
    if (isRegistrationId(id)) {
        const {rows} = await pool.query<UserRow>(
            `SELECT id::text AS id, role, first_name, last_name, email, COALESCE(phone, '') AS phone,
                    password_hash, temple_id::text AS temple_id, temple_name, temple_code,
                    designation, designation_other, committee AS committee_name,
                    committee_other AS custom_committee_name, nic, address, village, district, postal_code,
                    avatar_url, avatar_public_id, email_verified, email_verified_at, status, created_at, updated_at
             FROM registration.users WHERE id = $1::uuid`, [id]
        );
        return rows[0];
    }
    if (!isPublicId(id)) return undefined;
    const {rows} = await pool.query<UserRow>(
        `SELECT "id"::text AS id, "role", "firstName" AS first_name, "lastName" AS last_name,
                "email", COALESCE("phone", '') AS phone, "passwordHash" AS password_hash,
                "templeId"::text AS temple_id, NULL::text AS temple_name, NULL::text AS temple_code,
                "designation", "customDesignation" AS designation_other,
                "committeeName" AS committee_name, "customCommitteeName" AS custom_committee_name,
                NULL::text AS nic, NULL::text AS address, NULL::text AS village, NULL::text AS district,
                NULL::text AS postal_code, NULL::text AS avatar_url, NULL::text AS avatar_public_id,
                TRUE AS email_verified, NULL::timestamptz AS email_verified_at, "status",
                "createdAt" AS created_at, "updatedAt" AS updated_at
         FROM public.users WHERE "id" = $1::integer`, [id]
    );
    return rows[0];
};

export type NewUser = {
    role: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    passwordHash: string;
    templeId: string | null;
    templeName: string | null;
    templeCode: string | null;
    designation: string | null;
    designationOther: string | null;
    committee?: string | null;
    committeeOther?: string | null;
    nic: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postalCode: string | null;
};

export const create = async (user: NewUser): Promise<UserRow> => {
    const {rows} = await pool.query<UserRow>(
        `INSERT INTO ${USERS_TABLE} (role, first_name, last_name, name, email, phone, password_hash,
                                     temple_id, temple_name, temple_code,
                                     designation, designation_other, committee_name,
                                     custom_committee_name,
                                     nic, address, village, district, postal_code)
         VALUES ($1, $2, $3, $19, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
         RETURNING ${COLUMNS}`,
        [
            user.role,
            user.firstName,
            user.lastName,
            user.email,
            user.phone,
            user.passwordHash,
            user.templeId,
            user.templeName,
            user.templeCode,
            user.designation,
            user.designationOther,
            user.committee,
            user.committeeOther,
            user.nic,
            user.address,
            user.village,
            user.district,
            user.postalCode,
            /* public.users keeps a display name next to the parts; it is NOT NULL there. */
            `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email,
        ]
    );
    return rows[0];
};

/**
 * Creates an account from a verified provider identity.
 *
 * No password is written - an account that signs in with Google has no password until its owner sets
 * one - and the address counts as confirmed, because the provider confirmed it. `status` is left to
 * the column default, exactly like the registration form, so a provider sign-up starts in the same
 * state as every other one; a Temple Admin leaves it as `pending` until the office approves it
 * (see utils/oauthRules.ts).
 */
export const createFromProvider = async (input: {
    role: string;
    firstName: string;
    lastName: string;
    email: string;
    displayName: string;
}): Promise<UserRow> => {
    const {rows} = await pool.query<UserRow>(
        `INSERT INTO ${USERS_TABLE} (role, first_name, last_name, name, email, phone, password_hash,
                                     email_verified, email_verified_at, profile_completed)
         VALUES ($1, $2, $3, $4, $5, NULL, NULL, TRUE, now(), FALSE)
         RETURNING ${COLUMNS}`,
        [
            input.role,
            input.firstName,
            input.lastName,
            input.displayName || `${input.firstName} ${input.lastName}`.trim() || input.email,
            input.email.trim().toLowerCase(),
        ]
    );
    return rows[0];
};

/** Everything the completion portal may write. Name and email are not in this list on purpose. */
export type CompletionUpdate = {
    role: string;
    phone: string;
    /** Only filled when Google returned no surname and the portal asked for one. */
    lastName?: string;
    templeId: string | null;
    templeName: string | null;
    templeCode: string | null;
    designation: string | null;
    designationOther: string | null;
    committee: string | null;
    committeeOther: string | null;
    nic: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postalCode: string | null;
    /** Forced by the caller when the chosen role needs approval. */
    status?: string;
    profileCompleted: boolean;
};

/**
 * Saves the completion portal's answers onto the account.
 *
 * `first_name` and `email` cannot appear here: they are what the provider verified, and the portal is
 * not allowed to rewrite identity. Everything else is the person's own data.
 */
export const saveProfileCompletion = async (
    id: string,
    patch: CompletionUpdate
): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `UPDATE ${USERS_TABLE}
         SET role                  = $2,
             phone                 = $3,
             last_name             = COALESCE($4, last_name),
             name                  = TRIM(first_name || ' ' || COALESCE($4, last_name)),
             temple_id             = $5,
             temple_name           = $6,
             temple_code           = $7,
             designation           = $8,
             designation_other     = $9,
             committee_name        = $10,
             custom_committee_name = $11,
             nic                   = $12,
             address               = $13,
             village               = $14,
             district              = $15,
             postal_code           = $16,
             status                = COALESCE($17, status),
             profile_completed     = $18,
             profile_completed_at  = CASE WHEN $18 THEN NOW() ELSE profile_completed_at END,
             updated_at            = now()
         WHERE id = $1
         RETURNING ${COLUMNS}`,
        [
            id,
            patch.role,
            patch.phone,
            patch.lastName ?? null,
            patch.templeId,
            patch.templeName,
            patch.templeCode,
            patch.designation,
            patch.designationOther,
            patch.committee,
            patch.committeeOther,
            patch.nic,
            patch.address,
            patch.village,
            patch.district,
            patch.postalCode,
            patch.status ?? null,
            patch.profileCompleted,
        ]
    );
    return rows[0];
};

/**
 * Creates an account from a verified provider identity.
 *
 * No password is written - an account that signs in with Google has no password until its owner sets
 * one - and the address counts as confirmed, because the provider confirmed it. `status` is left to
 * the column default, exactly like the registration form, so a provider sign-up starts in the same
 * state as every other one; a Temple Admin leaves it as `pending` until the office approves it
 * (see utils/oauthRules.ts).
 */
export const createFromProvider = async (input: {
    role: string;
    firstName: string;
    lastName: string;
    email: string;
    displayName: string;
}): Promise<UserRow> => {
    const {rows} = await pool.query<UserRow>(
        `INSERT INTO ${USERS_TABLE} (role, first_name, last_name, name, email, phone, password_hash,
                                     email_verified, email_verified_at, profile_completed)
         VALUES ($1, $2, $3, $4, $5, NULL, NULL, TRUE, now(), FALSE)
         RETURNING ${COLUMNS}`,
        [
            input.role,
            input.firstName,
            input.lastName,
            input.displayName || `${input.firstName} ${input.lastName}`.trim() || input.email,
            input.email.trim().toLowerCase(),
        ]
    );
    return rows[0];
};

/** Everything the completion portal may write. Name and email are not in this list on purpose. */
export type CompletionUpdate = {
    role: string;
    phone: string;
    /** Only filled when Google returned no surname and the portal asked for one. */
    lastName?: string;
    templeId: string | null;
    templeName: string | null;
    templeCode: string | null;
    designation: string | null;
    designationOther: string | null;
    committee: string | null;
    committeeOther: string | null;
    nic: string | null;
    address: string | null;
    village: string | null;
    district: string | null;
    postalCode: string | null;
    /** Forced by the caller when the chosen role needs approval. */
    status?: string;
    profileCompleted: boolean;
};

/**
 * Saves the completion portal's answers onto the account.
 *
 * `first_name` and `email` cannot appear here: they are what the provider verified, and the portal is
 * not allowed to rewrite identity. Everything else is the person's own data.
 */
export const saveProfileCompletion = async (
    id: string,
    patch: CompletionUpdate
): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `UPDATE ${USERS_TABLE}
         SET role                  = $2,
             phone                 = $3,
             last_name             = COALESCE($4, last_name),
             name                  = TRIM(first_name || ' ' || COALESCE($4, last_name)),
             temple_id             = $5,
             temple_name           = $6,
             temple_code           = $7,
             designation           = $8,
             designation_other     = $9,
             committee_name        = $10,
             custom_committee_name = $11,
             nic                   = $12,
             address               = $13,
             village               = $14,
             district              = $15,
             postal_code           = $16,
             status                = COALESCE($17, status),
             profile_completed     = $18,
             profile_completed_at  = CASE WHEN $18 THEN NOW() ELSE profile_completed_at END,
             updated_at            = now()
         WHERE id = $1
         RETURNING ${COLUMNS}`,
        [
            id,
            patch.role,
            patch.phone,
            patch.lastName ?? null,
            patch.templeId,
            patch.templeName,
            patch.templeCode,
            patch.designation,
            patch.designationOther,
            patch.committee,
            patch.committeeOther,
            patch.nic,
            patch.address,
            patch.village,
            patch.district,
            patch.postalCode,
            patch.status ?? null,
            patch.profileCompleted,
        ]
    );
    return rows[0];
};

/** Saves a new password hash. Used by POST /api/auth/reset-password. */
export const updatePassword = async (id: string, passwordHash: string): Promise<UserRow | undefined> => {
    const result = isRegistrationId(id)
        ? await pool.query(`UPDATE registration.users SET password_hash = $2, updated_at = now() WHERE id = $1::uuid`, [id, passwordHash])
        : isPublicId(id)
            ? await pool.query(`UPDATE public.users SET "passwordHash" = $2, "updatedAt" = now() WHERE "id" = $1::integer`, [id, passwordHash])
            : {rowCount: 0};
    return result.rowCount ? findById(id) : undefined;
};

export const markEmailVerified = async (id: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `UPDATE ${USERS_TABLE}
         SET email_verified    = TRUE,
             email_verified_at = now()
         WHERE id = $1
         RETURNING ${COLUMNS}`,
        [id]
    );
    return rows[0];
};
/**
 * Creates the Super Administrator, or refreshes the password and role of the existing one.
 * Used by `npm run seed` and `npm run seed:admin`, so both are safe to repeat.
 */
export const upsertSuperAdmin = async (input: {
    email: string;
    passwordHash: string;
    firstName: string;
    lastName: string;
    phone: string;
}): Promise<UserRow> => {
    const {rows} = await pool.query<UserRow>(
        `INSERT INTO ${USERS_TABLE}
         (role, first_name, last_name, name, email, phone, password_hash,
          email_verified, email_verified_at, status)
         VALUES ('super-admin', $1, $2, $6, $3, $4, $5, TRUE, now(), 'active')
         ON CONFLICT (email) DO UPDATE SET role              = 'super-admin',
                                           name              = EXCLUDED.name,
                                           password_hash     = EXCLUDED.password_hash,
                                           email_verified    = TRUE,
                                           email_verified_at = now(),
                                           status            = 'active',
                                           updated_at        = now()
         RETURNING ${COLUMNS}`,
        [
            input.firstName,
            input.lastName,
            input.email,
            input.phone,
            input.passwordHash,
            `${input.firstName ?? ""} ${input.lastName ?? ""}`.trim() || input.email,
        ]
    );
    return rows[0];
};
/* ---------------------------------------------------------------------------
 * The person's own settings
 *
 * Everything below is reached from the Settings page, for the signed-in account only - the id
 * always comes from the JWT, never from the request body.
 * ------------------------------------------------------------------------- */

/** What somebody may change about themselves. Email and role are deliberately not on the list. */
export type ProfilePatch = {
    first_name?: string;
    last_name?: string;
    phone?: string;
    address?: string | null;
    village?: string | null;
    district?: string | null;
    postal_code?: string | null;
};

/*
 * The preferences document (`users.preferences`, JSONB) belongs to utils/notificationPreferences:
 * the shape, the defaults, the translation of the older flat switches and the entity-type mapping
 * all live there, so the Settings page, the dispatcher and the reminder sweep cannot disagree
 * about what "off" means.
 */
export type {
    Preferences, NoticePreference, NoticeType, NoticeChannel, PreferencesPatch
} from "../utils/notificationPreferences.js";
export {DEFAULT_PREFERENCES} from "../utils/notificationPreferences.js";

/** True for "column does not exist" - a database created before `preferences` was added. */
const missingColumn = (error: unknown): boolean =>
    typeof error === "object" && error !== null && (error as { code?: string }).code === "42703";

/** Only the fields that were sent are written, so a form can save one field. */
export const updateOwnProfile = async (id: string, patch: ProfilePatch): Promise<UserRow | undefined> => {
    const registrationAccount = isRegistrationId(id);
    if (!registrationAccount && !isPublicId(id)) return undefined;
    const unavailablePublicFields: Array<keyof ProfilePatch> = ["address", "village", "district", "postal_code"];
    if (!registrationAccount && unavailablePublicFields.some((key) => key in patch)) {
        throw ApiError.badRequest("Address fields are not available for accounts stored in public.users.");
    }
    const columns: Partial<Record<keyof ProfilePatch, string>> = registrationAccount ? {
        first_name: "first_name", last_name: "last_name", phone: "phone", address: "address",
        village: "village", district: "district", postal_code: "postal_code",
    } : {
        first_name: '"firstName"', last_name: '"lastName"', phone: '"phone"',
    };
    const updatedColumn = registrationAccount ? "updated_at" : '"updatedAt"';

    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, column] of Object.entries(columns) as [keyof ProfilePatch, string][]) {
        if (!(key in patch) || !columns[key]) continue;
        params.push(patch[key] ?? null);
        sets.push(`${columns[key]} = $${params.length}`);
    }
    if (sets.length === 0) return findById(id);

    params.push(id);
    const table = registrationAccount ? "registration.users" : "public.users";
    const idColumn = registrationAccount ? "id" : '"id"';
    const idCast = registrationAccount ? "::uuid" : "::integer";
    await pool.query(`UPDATE ${table} SET ${sets.join(", ")}, ${updatedColumn} = now() WHERE ${idColumn} = $${params.length}${idCast}`, params);
    return findById(id);
};

/** Replaces the hash after the current password has been checked by the controller. */
export const setPassword = async (id: string, passwordHash: string): Promise<void> => {
    if (isRegistrationId(id)) {
        await pool.query(`UPDATE registration.users SET password_hash = $2, updated_at = now() WHERE id = $1::uuid`, [id, passwordHash]);
    } else if (isPublicId(id)) {
        await pool.query(`UPDATE public.users SET "passwordHash" = $2, "updatedAt" = now() WHERE "id" = $1::integer`, [id, passwordHash]);
    }
};

/**
 * The stored preferences, with the defaults filled in.
 *
 * A database that predates the column answers with the defaults instead of failing the page.
 */
export const readPreferences = async (id: string): Promise<Preferences> => {
    try {
        const {rows} = await pool.query<{ preferences: unknown }>(
            `SELECT preferences
             FROM ${USERS_TABLE}
             WHERE id = $1`,
            [id]
        );
        /* Whatever is stored - nothing, the old flat switches, half a matrix - becomes this shape. */
        return normalisePreferences(rows[0]?.preferences);
    } catch (error) {
        if (missingColumn(error)) return normalisePreferences(null);
        throw error;
    }
};

/**
 * Merges a partial change into the document, so a half-sent payload keeps the other switches.
 *
 * The matrix is merged a cell at a time: sending `{notices: {events: {bell: false}}}` leaves the
 * email column for events - and every other row - exactly as it was.
 */
export const writePreferences = async (id: string, patch: PreferencesPatch): Promise<Preferences> => {
    const current = await readPreferences(id);
    const notices = {...current.notices};
    for (const type of NOTICE_TYPES) {
        const sent = patch.notices?.[type];
        if (!sent) continue;
        for (const channel of ["bell", "email"] as NoticeChannel[]) {
            if (typeof sent[channel] !== "boolean") continue;
            notices[type] = {...notices[type], [channel]: sent[channel] as boolean};
        }
    }
    const merged: Preferences = {language: patch.language ?? current.language, notices};
    try {
        await pool.query(
            `UPDATE ${USERS_TABLE}
             SET preferences = $2::jsonb,
                 updated_at  = now()
             WHERE id = $1`,
            [id, JSON.stringify(merged)]
        );
    } catch (error) {
        /* Nothing to store on a database without the column; the answer is still the merged view. */
        if (!missingColumn(error)) throw error;
    }
    return merged;
};

/* ---------------------------------------------------------------------------
 * The profile picture
 *
 * `avatar_url` is what the screens render, `avatar_public_id` is the key the upload service needs to delete
 * the asset when it is replaced or removed. Both are read and written through these two functions
 * only, so an older database (without the columns) degrades to "no picture" instead of failing the
 * sign-in and profile screens.
 * ------------------------------------------------------------------------- */

export type Avatar = { url: string | null; publicId: string | null };

export const NO_AVATAR: Avatar = {url: null, publicId: null};

export const readAvatar = async (id: string): Promise<Avatar> => {
    try {
        const {rows} = await pool.query<{ avatar_url: string | null; avatar_public_id: string | null }>(
            `SELECT avatar_url, avatar_public_id
             FROM ${USERS_TABLE}
             WHERE id = $1`,
            [id]
        );
        const row = rows[0];
        return row ? {url: row.avatar_url ?? null, publicId: row.avatar_public_id ?? null} : NO_AVATAR;
    } catch (error) {
        if (missingColumn(error)) return NO_AVATAR;
        throw error;
    }
};

/** Stores a new picture and answers what was there before, so the caller can destroy the old asset. */
export const setAvatar = async (id: string, avatar: Avatar): Promise<Avatar> => {
    const previous = await readAvatar(id);
    try {
        await pool.query(
            `UPDATE ${USERS_TABLE}
             SET avatar_url       = $2,
                 avatar_public_id = $3,
                 updated_at       = now()
             WHERE id = $1`,
            [id, avatar.url, avatar.publicId]
        );
    } catch (error) {
        if (!missingColumn(error)) throw error;
    }
    return previous;
};

/* ---------------------------------------------------------------------------
 * Temple Admin approvals
 *
 * A Temple Admin registers themselves through the public form, so the account is created as
 * 'pending' and Quick Solutions (PVT) Ltd. decides. These read that queue and write the decision; nothing
 * here touches any other role, because nobody else's account is approved by the office.
 * ------------------------------------------------------------------------- */

/** The statuses a Temple Admin account can be in, in the order the office meets them. */
export const TEMPLE_ADMIN_STATUSES = ["pending", "active", "rejected", "suspended"] as const;
export type TempleAdminStatus = (typeof TEMPLE_ADMIN_STATUSES)[number];

/** One row of the approval queue - everything needed to decide without opening another screen. */
export type TempleAdminRequest = {
    id: string;
    firstName: string;
    lastName: string;
    email: string;
    phone: string;
    /** Their post at the temple, from the registration form. */
    designation: string | null;
    /** Filled in only when the post was "Other" - the words they typed. */
    designationOther: string | null;
    status: TempleAdminStatus;
    /** False while the person has not clicked the link in the confirmation email. */
    emailVerified: boolean;
    createdAt: string;
    approvedAt: string | null;
    approvedBy: string | null;
    /** The office person who took the decision, resolved from approved_by for the detail form. */
    approvedByName: string | null;
    /** Why it was rejected - sent back to the person and shown on the row. */
    reviewNote: string | null;
    reviewedAt: string | null;
};

export type ApprovalList = {
    requests: TempleAdminRequest[];
    total: number;
    counts: Record<string, number>;
};

const APPROVAL_COLUMNS = `
    u."id", u."first_name", u."last_name", u."email", u."phone",
    u."designation", u."designation_other", u."status", u."email_verified", u."created_at",
    u."approved_at", u."approved_by", u."review_note", u."reviewed_at",
    NULLIF(TRIM(COALESCE(a."first_name", '') || ' ' || COALESCE(a."last_name", '')), '') AS "approver_name"`;

type ApprovalDbRow = {
    id: string;
    first_name: string;
    last_name: string;
    email: string;
    phone: string;
    designation: string | null;
    designation_other: string | null;
    status: TempleAdminStatus;
    email_verified: boolean;
    created_at: Date | string;
    approved_at: Date | string | null;
    approved_by: string | null;
    review_note: string | null;
    reviewed_at: Date | string | null;
    approver_name: string | null;
};

const isoOrNull = (value: Date | string | null): string | null => {
    if (!value) return null;
    return value instanceof Date ? value.toISOString() : String(value);
};

const toRequest = (row: ApprovalDbRow): TempleAdminRequest => ({
    id: row.id,
    firstName: row.first_name,
    lastName: row.last_name,
    email: row.email,
    phone: row.phone,
    designation: row.designation,
    designationOther: row.designation_other,
    status: row.status,
    emailVerified: Boolean(row.email_verified),
    createdAt: isoOrNull(row.created_at) as string,
    approvedAt: isoOrNull(row.approved_at),
    approvedBy: row.approved_by,
    approvedByName: row.approver_name ?? null,
    reviewNote: row.review_note,
    reviewedAt: isoOrNull(row.reviewed_at),
});

export type ApprovalListOptions = {
    /** One of TEMPLE_ADMIN_STATUSES, or "all". */
    status?: string;
    /** Matched against name, email and their post. */
    search?: string;
    page?: number;
    limit?: number;
};

/** The queue, newest registration first, with a count per status for the tabs. */
export const listTempleAdminRequests = async (options: ApprovalListOptions): Promise<ApprovalList> => {
    const where: string[] = [`u."role" = 'temple-admin'`];
    const params: unknown[] = [];

    const status = options.status && options.status !== "all" ? options.status : "";
    if (status) {
        params.push(status);
        where.push(`u."status" = $${params.length}`);
    }

    if (options.search) {
        params.push(`%${options.search}%`);
        const p = `$${params.length}`;
        where.push(
            `(u."first_name" ILIKE ${p} OR u."last_name" ILIKE ${p} OR u."email" ILIKE ${p}
              OR u."designation" ILIKE ${p} OR u."designation_other" ILIKE ${p}
              OR (u."first_name" || ' ' || u."last_name") ILIKE ${p})`
        );
    }

    const clause = `WHERE ${where.join(" AND ")}`;

    /* The counts keep the search (so the tabs describe what is on screen) and drop the status. */
    const countWhere = where.filter((part) => !part.startsWith('u."status"'));
    const countParams = params.filter((param) => param !== status);
    const countColumns = TEMPLE_ADMIN_STATUSES.map(
        (value, index) =>
            `SUM(CASE WHEN u."status" = '${value}' THEN 1 ELSE 0 END)::int AS "s${index}"`
    ).join(",\n                ");

    const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
    const page = Math.max(options.page ?? 1, 1);

    const [totalResult, countResult, rows] = await Promise.all([
        pool.query<{ total: number }>(
            `SELECT COUNT(*)::int AS total
             FROM ${USERS_TABLE} u ${countWhere.length ? `WHERE ${countWhere.join(" AND ")}` : ""}`,
            countParams
        ),
        pool.query<Record<string, number>>(
            `SELECT ${countColumns}
             FROM ${USERS_TABLE} u ${countWhere.length ? `WHERE ${countWhere.join(" AND ")}` : ""}`,
            countParams
        ),
        pool.query<ApprovalDbRow>(
            `SELECT ${APPROVAL_COLUMNS}
             FROM ${USERS_TABLE} u
                      LEFT JOIN ${USERS_TABLE} a ON a."id"::text = u."approved_by"
                 ${clause}
             ORDER BY u."created_at" DESC
             LIMIT $${params.length + 1} OFFSET $${params.length + 2}`,
            [...params, limit, (page - 1) * limit]
        ),
    ]);

    const counts: Record<string, number> = {all: 0};
    const countRow = countResult.rows[0] ?? {};
    TEMPLE_ADMIN_STATUSES.forEach((value, index) => {
        const count = Number(countRow[`s${index}`] ?? 0);
        counts[value] = count;
        counts.all += count;
    });

    return {requests: rows.rows.map(toRequest), total: totalResult.rows[0]?.total ?? 0, counts};
};

export const findTempleAdminRequest = async (id: string): Promise<TempleAdminRequest | undefined> => {
    const {rows} = await pool.query<ApprovalDbRow>(
        `SELECT ${APPROVAL_COLUMNS}
         FROM ${USERS_TABLE} u
                  LEFT JOIN ${USERS_TABLE} a ON a."id"::text = u."approved_by"
         WHERE u."id" = $1
           AND u."role" = 'temple-admin'`,
        [id]
    );
    return rows[0] ? toRequest(rows[0]) : undefined;
};

/**
 * Writes one decision. Approving sets the account live and stamps who did it; rejecting stores the
 * reason and leaves the account unusable; reopening puts it back in the queue.
 */
export const decideTempleAdminRequest = async (
    id: string,
    decision: { status: TempleAdminStatus; note?: string | null; by: string }
): Promise<TempleAdminRequest | undefined> => {
    const {rows} = await pool.query<ApprovalDbRow>(
        /*
         * The row is updated first, then read back through the same join the list query uses: the
         * approver's own name comes from a second look at this table, and an UPDATE cannot see that
         * join in its RETURNING clause (PostgreSQL: missing FROM-clause entry for table "a").
         */
        `WITH updated AS (
            UPDATE ${USERS_TABLE} u
                SET "status" = $2::text,
                    "approved_at" = CASE WHEN $2::text = 'active' THEN now() END,
                    "approved_by" = CASE WHEN $2::text = 'active' THEN $3::text END,
                    "review_note" = $4,
                    "reviewed_at" = now(),
                    "updated_at" = now()
                WHERE u."id" = $1
                    AND u."role" = 'temple-admin'
                RETURNING u.*)
         SELECT ${APPROVAL_COLUMNS}
         FROM updated u
                  LEFT JOIN ${USERS_TABLE} a ON a."id"::text = u."approved_by"`,
        [id, decision.status, decision.by, decision.note ?? null]
    );
    return rows[0] ? toRequest(rows[0]) : undefined;
};
