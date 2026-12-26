import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import {profileIsComplete} from "../utils/profileCompletion.js";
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
    email_verified: boolean | null;
    email_verified_at: Date | null;
    status: string;
    created_at: Date;
    updated_at: Date;
};

/*
 * Authentication and user management use the existing public.users table only.
 */
const USERS_TABLE = "public.users";

const isPublicId = (id: string): boolean => /^\d+$/.test(id);

/** What the API returns - never the password hash. */
export type PublicUser = ReturnType<typeof publicUser>;

const PUBLIC_USER_COLUMNS = `"id"::text AS id, "role", "firstName" AS first_name,
    "lastName" AS last_name, "email", COALESCE("phone", '') AS phone,
    "passwordHash" AS password_hash, "templeId"::text AS temple_id, NULL::text AS temple_name,
    NULL::text AS temple_code, "designation", "customDesignation" AS designation_other,
    "committeeName" AS committee_name, "customCommitteeName" AS custom_committee_name,
    "nic", NULL::text AS address, NULL::text AS village, NULL::text AS district,
    NULL::text AS postal_code, NULL::text AS avatar_url, NULL::text AS avatar_public_id,
    NULL::boolean AS email_verified, NULL::timestamptz AS email_verified_at, "status",
    "createdAt" AS created_at, "updatedAt" AS updated_at`;

/* Login and session reads resolve the user's temple from the public temple row. Keep the
   join-free projection above for INSERT ... RETURNING. */
const PUBLIC_USER_LOOKUP_COLUMNS = `u."id"::text AS id, u."role", u."firstName" AS first_name,
    u."lastName" AS last_name, u."email", COALESCE(u."phone", '') AS phone,
    u."passwordHash" AS password_hash, u."templeId"::text AS temple_id,
    t."name" AS temple_name, t."code" AS temple_code,
    u."designation", u."customDesignation" AS designation_other,
    u."committeeName" AS committee_name, u."customCommitteeName" AS custom_committee_name,
    u."nic", NULL::text AS address, NULL::text AS village, NULL::text AS district,
    NULL::text AS postal_code, NULL::text AS avatar_url, NULL::text AS avatar_public_id,
    NULL::boolean AS email_verified, NULL::timestamptz AS email_verified_at, u."status",
    u."createdAt" AS created_at, u."updatedAt" AS updated_at`;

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
        emailVerified: row.email_verified ?? null,
        emailVerifiedAt: row.email_verified_at ?? null,
        /* Whether the details this role needs are all stored - the portal and the banner both read it. */
        profileCompleted: profileIsComplete({
            role: row.role ?? "",
            phone: row.phone,
            designation: row.designation,
            temple_id: row.temple_id,
            village: row.village,
            district: row.district,
            postal_code: row.postal_code,
            address: row.address,
            nic: row.nic,
            committee_name: row.committee_name,
        }),
        /* False for a Google account that has never set a password, so the UI can offer one. */
        hasPassword: Boolean(row.password_hash),
        status: row.status,
        createdAt: row.created_at,
        updatedAt: row.updated_at,
    };
};

export const findByEmail = async (email: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `SELECT ${PUBLIC_USER_LOOKUP_COLUMNS}
         FROM public.users u
         LEFT JOIN public."temples" t ON t."id" = u."templeId"
         WHERE LOWER(u."email") = LOWER($1)`,
        [email]
    );
    return rows[0];
};

export const findByNic = async (nic: string): Promise<UserRow | undefined> => {
    const {rows} = await pool.query<UserRow>(
        `SELECT "id"::text AS id, "role", "firstName" AS first_name, "lastName" AS last_name,
                "email", COALESCE("phone", '') AS phone, "passwordHash" AS password_hash,
                "templeId"::text AS temple_id, NULL::text AS temple_name, NULL::text AS temple_code,
                "designation", "customDesignation" AS designation_other,
                "committeeName" AS committee_name, "customCommitteeName" AS custom_committee_name,
                "nic", NULL::text AS address, NULL::text AS village, NULL::text AS district,
                NULL::text AS postal_code, NULL::text AS avatar_url, NULL::text AS avatar_public_id,
                NULL::boolean AS email_verified, NULL::timestamptz AS email_verified_at, "status",
                "createdAt" AS created_at, "updatedAt" AS updated_at
         FROM public.users WHERE UPPER("nic") = UPPER($1)`,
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
         LIMIT 1`, [phone, excludeId ?? null]
    );
    return rows[0] ? findById(rows[0].id) : undefined;
};

export const findById = async (id: string): Promise<UserRow | undefined> => {
    if (!isPublicId(id)) return undefined;
    const {rows} = await pool.query<UserRow>(
        `SELECT ${PUBLIC_USER_LOOKUP_COLUMNS}
         FROM public.users u
         LEFT JOIN public."temples" t ON t."id" = u."templeId"
         WHERE u."id" = $1::integer`, [id]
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
        `INSERT INTO public.users
         ("role", "firstName", "lastName", "name", "email", "phone", "passwordHash", "templeId",
          "designation", "customDesignation", "committeeName", "customCommitteeName", "nic", "status")
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, 'pending')
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [
            user.role,
            user.firstName,
            user.lastName,
            `${user.firstName ?? ""} ${user.lastName ?? ""}`.trim() || user.email,
            user.email,
            user.phone,
            user.passwordHash,
            user.templeId,
            user.designation,
            user.designationOther,
            user.committee,
            user.committeeOther,
            user.nic,
        ]
    );
    return rows[0];
};

/**
 * Provider account creation needs OAuth storage and verified identity handling that are not
 * available in the inspected public schema. OAuth is disabled until that storage exists.
 */
export const createFromProvider = async (input: {
    role: string;
    firstName: string;
    lastName: string;
    email: string;
    displayName: string;
    passwordHash: string;
    phone?: string;
}): Promise<UserRow> => {
    void input;
    throw new ApiError(503, "Provider sign-up is unavailable because public OAuth account storage is not installed.", {
        code: "OAUTH_STORAGE_UNAVAILABLE",
    });
};

/** Fields accepted by the profile-completion API contract. */
export type CompletionUpdate = {
    role: string;
    phone: string;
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
    status?: string;
    /** Kept in the controller contract; it is calculated from stored fields, not persisted. */
    profileCompleted: boolean;
};

/** Profile completion needs public columns that are absent from the inspected database. */
export const saveProfileCompletion = async (
    id: string,
    patch: CompletionUpdate
): Promise<UserRow | undefined> => {
    void id; void patch;
    throw new ApiError(503, "Profile completion is unavailable because the public user table lacks the required profile fields.", {
        code: "PROFILE_STORAGE_UNAVAILABLE",
    });
};

/** Saves a new password hash. Used by POST /api/auth/reset-password. */
export const updatePassword = async (id: string, passwordHash: string): Promise<UserRow | undefined> => {
    const result = isPublicId(id)
            ? await pool.query(`UPDATE public.users SET "passwordHash" = $2, "updatedAt" = now() WHERE "id" = $1::integer`, [id, passwordHash])
            : {rowCount: 0};
    return result.rowCount ? findById(id) : undefined;
};

export const markEmailVerified = async (id: string): Promise<UserRow | undefined> => {
    void id;
    throw new ApiError(503, "Email verification is unavailable because public verification-token storage is not installed.", {
        code: "EMAIL_VERIFICATION_STORAGE_UNAVAILABLE",
    });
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
        `INSERT INTO public.users
         ("role", "firstName", "lastName", "name", "email", "phone", "passwordHash", "status")
         VALUES ('super-admin', $1, $2, $6, $3, $4, $5, 'active')
         ON CONFLICT ("email") DO NOTHING
         RETURNING ${PUBLIC_USER_COLUMNS}`,
        [
            input.firstName,
            input.lastName,
            input.email,
            input.phone,
            input.passwordHash,
            `${input.firstName ?? ""} ${input.lastName ?? ""}`.trim() || input.email,
        ]
    );
    if (rows[0]) return rows[0];
    const existing = await findByEmail(input.email);
    if (!existing) throw ApiError.conflict("The Super Administrator account could not be created.");
    return existing;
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
    if (!isPublicId(id)) return undefined;
    if (["address", "village", "district", "postal_code"].some((key) => key in patch)) {
        throw new ApiError(503, "Address fields cannot be saved because they are not present in public.users.", {
            code: "PROFILE_FIELDS_UNAVAILABLE",
        });
    }
    const columns: Partial<Record<keyof ProfilePatch, string>> = {
        first_name: '"firstName"', last_name: '"lastName"', phone: '"phone"',
    };

    const sets: string[] = [];
    const params: unknown[] = [];
    for (const [key, column] of Object.entries(columns) as [keyof ProfilePatch, string][]) {
        if (!(key in patch) || !columns[key]) continue;
        params.push(patch[key] ?? null);
        sets.push(`${columns[key]} = $${params.length}`);
    }
    if (sets.length === 0) return findById(id);

    params.push(id);
    await pool.query(`UPDATE public.users SET ${sets.join(", ")}, "updatedAt" = now() WHERE "id" = $${params.length}::integer`, params);
    return findById(id);
};

/** Replaces the hash after the current password has been checked by the controller. */
export const setPassword = async (id: string, passwordHash: string): Promise<void> => {
    if (isPublicId(id)) {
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
    emailVerified: boolean | null;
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
    emailVerified: row.email_verified ?? null,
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
export const listTempleAdminRequests = async (_options: ApprovalListOptions): Promise<ApprovalList> => { throw new ApiError(503, "Temple Admin review is unavailable because public.users lacks review metadata fields.", {code: "APPROVAL_STORAGE_UNAVAILABLE"}); };

export const findTempleAdminRequest = async (_id: string): Promise<TempleAdminRequest | undefined> => { throw new ApiError(503, "Temple Admin review is unavailable because public.users lacks review metadata fields.", {code: "APPROVAL_STORAGE_UNAVAILABLE"}); };

/**
 * Writes one decision. Approving sets the account live and stamps who did it; rejecting stores the
 * reason and leaves the account unusable; reopening puts it back in the queue.
 */
export const decideTempleAdminRequest = async (_id: string, _decision: { status: TempleAdminStatus; note?: string | null; by: string }): Promise<TempleAdminRequest | undefined> => { throw new ApiError(503, "Temple Admin review is unavailable because public.users lacks review metadata fields.", {code: "APPROVAL_STORAGE_UNAVAILABLE"}); };
