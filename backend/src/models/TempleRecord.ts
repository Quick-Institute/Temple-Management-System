import pool from "../config/database.js";

/**
 * Temple information records.
 *
 * These read and write `public.temples` plus its child tables (db/temple-records.sql). The shape
 * returned here is exactly the `TempleRecord` the frontend pages use, so a page can swap the
 * in-browser store for a `fetch` without changing a single field name.
 */

export const TEMPLE_STATUSES = [
    "Pending approval",
    /*
     * Approved and live. FR-06 calls this state "Approved"; the column has always held "Active", so
     * the interface shows "Approved" and this value stays as it is - renaming it would rewrite every
     * row and every query for a label.
     */
    "Active",
    /** Sent back for correction. Not the same as Rejected: the request is still open. */
    "Changes requested",
    /** The Super Administrator refused the registration (FR-06). Terminal until re-submitted. */
    "Rejected",
    /** A live temple whose access the platform has withdrawn (FR-06). Reversible. */
    "Suspended",
    "Deletion requested",
    /*
     * The Super Administrator confirmed the deletion. The temple is already disconnected from its
     * users, but the record and its children stay until `deleteAfter` (three days), so the decision
     * can still be taken back. After that the sweep erases the row, and its children with it.
     */
    "Deletion scheduled",
] as const;

/** How long a confirmed deletion stays reversible. */
export const DELETION_GRACE_DAYS = 3;

export type TempleStatus = (typeof TEMPLE_STATUSES)[number];

export type TempleRow = {
    id: string;
    code: string;
    registrationId: string | null;
    name: string;
    type: string | null;
    typeOther: string | null;
    status: string;
    established: string | null;
    chiefIncumbent: string | null;
    description: string | null;
    address: string | null;
    village: string | null;
    gnDivision: string | null;
    dsDivision: string | null;
    district: string | null;
    province: string | null;
    postalCode: string | null;
    phone: string | null;
    phoneAlt: string | null;
    email: string | null;
    website: string | null;
    landExtent: string | null;
    facilities: string[];
    danaSessions: string[];
    bankName: string | null;
    bankBranch: string | null;
    bankAccountName: string | null;
    bankAccountNumber: string | null;
    submittedOn: Date | null;
    createdAt: Date | null;
    approvedOn: Date | null;
    deletionRequestedOn: Date | null;
    /** The day the Super Administrator confirmed the deletion. */
    deletionScheduledOn: Date | null;
    /** The day the record is erased; `deletionScheduledOn + DELETION_GRACE_DAYS`. */
    deleteAfter: Date | null;
    reviewNote: string | null;
};

export type CoAdminRow = {
    id: string;
    role: string;
    name: string;
    email: string;
    phone: string | null;
    reference: string | null;
    appointedOn: Date | null;
    status: string;
    /** What this Co-Administrator may do, module by module. See CO_ADMIN_MODULES. */
    permissions: CoAdminPermissions;
};

/* ---------------------------------------------------------------------------
 * Co-Administrator permissions
 *
 * The Temple Admin ticks what each Co-Administrator may reach, and the table stores the answer as
 * one JSONB object: { "announcements": "full", "donations": "view", ... }. A module that is absent
 * means "none" - so a Co-Administrator appointed today can do nothing until something is granted,
 * which is the safe default and keeps the stored object small.
 *
 * Levels are deliberately three, not a bag of verbs: `view` reads, `full` reads and writes, `none`
 * takes it away. That is enough for Quick Solutions (PVT) Ltd. and simple to render as a matrix.
 * ------------------------------------------------------------------------- */

export const CO_ADMIN_MODULES = [
    "announcements",
    "events",
    "dana",
    "donations",
    "families",
    "members",
    "reports",
    "templeProfile",
] as const;

export type CoAdminModule = (typeof CO_ADMIN_MODULES)[number];

export const CO_ADMIN_LEVELS = ["none", "view", "full"] as const;

export type CoAdminLevel = (typeof CO_ADMIN_LEVELS)[number];

export type CoAdminPermissions = Partial<Record<CoAdminModule, Exclude<CoAdminLevel, "none">>>;

/**
 * Trims whatever was posted down to what the matrix can show: unknown modules are dropped, unknown
 * levels are dropped, and `none` is dropped rather than stored (absent already means none).
 */
export const normalisePermissions = (input: unknown): CoAdminPermissions => {
    if (!input || typeof input !== "object" || Array.isArray(input)) return {};

    const source = input as Record<string, unknown>;
    const clean: CoAdminPermissions = {};

    for (const module of CO_ADMIN_MODULES) {
        const value = source[module];
        if (value === "view" || value === "full") clean[module] = value;
    }
    return clean;
};

/** The level a module has, `none` when the object does not mention it. */
export const permissionLevel = (
    permissions: CoAdminPermissions,
    module: CoAdminModule
): CoAdminLevel => permissions[module] ?? "none";

export type CapacityRow = { id: string; label: string | null; seats: string | null };
export type CommitteeRow = { role: string; name: string; phone: string | null };
export type DocumentRow = { name: string; kind: string | null; updated: string | null };

/** A Co-Administrator as the API returns it: the same row, dates as ISO strings. */
export type PublicCoAdmin = Omit<CoAdminRow, "appointedOn"> & { appointedOn: string | null };

export type TempleRecord = {
    id: string;
    registrationId: string | null;
    name: string;
    type: string | null;
    /** Free text typed when `type` is "Other". */
    typeOther: string | null;
    status: string;
    established: string | null;
    chiefIncumbent: string | null;
    description: string | null;
    address: string | null;
    village: string | null;
    gnDivision: string | null;
    dsDivision: string | null;
    district: string | null;
    province: string | null;
    postalCode: string | null;
    phone: string | null;
    phoneAlt: string | null;
    email: string | null;
    website: string | null;
    landExtent: string | null;
    facilities: string[];
    danaSessions: string[];
    capacity: CapacityRow[];
    banking: { bank: string; branch: string; accountName: string; accountNumber: string };
    coAdmins: PublicCoAdmin[];
    committee: CommitteeRow[];
    documents: DocumentRow[];
    submittedOn: string;
    approvedOn: string | null;
    deletionRequestedOn: string | null;
    deletionScheduledOn: string | null;
    /** Day the record is erased, while a confirmed deletion is waiting out its three days. */
    deleteAfter: string | null;
    reviewNote: string | null;
    ownerEmail: string | null;
    ownerEmails: string[];
};

/** What the list page shows - enough for a row, cheap to fetch for every row. */
export type TempleSummary = {
    id: string;
    registrationId: string | null;
    name: string;
    type: string | null;
    status: string;
    village: string | null;
    district: string | null;
    submittedOn: string | null;
    approvedOn: string | null;
    /** The Super Administrator's note when a request was sent back - shown on the list card. */
    reviewNote: string | null;
    /** Set while a deletion request is waiting, so the card can say since when. */
    deletionRequestedOn: string | null;
    /** Set once the deletion is confirmed: the day the record is erased. */
    deleteAfter: string | null;
    coAdminCount: number;
    seats: number;
    /**
     * The Temple Admin whose registration request this is - read through the owner email the
     * register keeps, so the office can see who asked before approving. Null when the record has no
     * owner on file, or when the deployment has no users table yet (see hasUsersTable).
     */
    applicantName: string | null;
    applicantEmail: string | null;
    applicantPhone: string | null;
    applicantDesignation: string | null;
};

/**
 * Whether `public.users` exists. The temple register and the user table are created by different
 * files in db/, so a half-built deployment can have one without the other. The applicant columns are
 * only selected when the table is there; otherwise they are nulls and the list keeps working.
 * Asked once per process.
 */
let publicUserColumns: Promise<ReadonlySet<string>> | null = null;
const getPublicUserColumns = (): Promise<ReadonlySet<string>> => {
    publicUserColumns ??= pool
        .query<{ column_name: string }>(
            `SELECT column_name
             FROM information_schema.columns
             WHERE table_schema = 'public' AND table_name = 'users'`
        )
        .then((result) => new Set(result.rows.map((row) => row.column_name)))
        .catch(() => new Set<string>());
    return publicUserColumns;
};

/** Selects only known user columns, supporting both the current camelCase and legacy snake_case layouts. */
export const applicantLookupSql = (columnNames: ReadonlySet<string>) => {
    const field = (current: string, legacy: string): string => {
        const selected = columnNames.has(current) ? current : columnNames.has(legacy) ? legacy : null;
        return selected ? `u."${selected}"` : "NULL::text";
    };
    const hasEmail = columnNames.has("email");
    return {
        available: hasEmail,
        name: `NULLIF(TRIM(CONCAT_WS(' ', ${field("firstName", "first_name")}, ${field("lastName", "last_name")})), '')`,
        phone: field("phone", "phone"),
        designation: field("designation", "designation"),
    };
};

export type ListOptions = {
    id?: string;
    status?: string;
    search?: string;
    ownerEmail?: string;
    /**
     * Scope a list to everything this sign-in email is attached to: the temples it owns *and* the
     * temples it was appointed to as an active Co-Administrator. Used by GET /temple-records/mine so
     * a Co-Administrator's dashboard has a temple to draw.
     */
    assignedTo?: string;
    /**
     * Keep "Deletion scheduled" temples in an owner-scoped list. Off by default: a temple whose
     * deletion the office confirmed is disconnected from the people who ran it. The temple's own
     * administrators ask for it back explicitly, because inside the three-day window they are the
     * ones who can still restore it.
     */
    includeScheduled?: boolean;
    page?: number;
    limit?: number;
};

const ISO_DATE = (value: Date | string | null): string | null => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).slice(0, 10);
};

const COLUMNS = `
    t."id", t."code", t."registrationId", t."name", t."type", t."typeOther", t."status", t."established",
    t."chiefIncumbent", t."description", t."address", t."village", t."gnDivision",
    t."dsDivision", t."district", t."province", t."postalCode", t."phone", t."phoneAlt",
    t."email", t."website", t."landExtent", t."facilities", t."danaSessions",
    t."bankName", t."bankBranch", t."bankAccountName", t."bankAccountNumber",
    t."submittedOn", t."createdAt", t."approvedOn", t."deletionRequestedOn", t."deletionScheduledOn",
    t."deleteAfter", t."reviewNote"
`;

/** Turns a row into the frontend record; child collections are filled by `findById`. */
export const publicRecord = (
    row: TempleRow,
    children: { capacity: CapacityRow[]; coAdmins: CoAdminRow[]; committee: CommitteeRow[]; documents: DocumentRow[] },
    owners: string[]
): TempleRecord => ({
    id: row.id,
    registrationId: row.registrationId,
    name: row.name,
    type: row.type,
    typeOther: row.typeOther,
    status: row.status,
    established: row.established,
    chiefIncumbent: row.chiefIncumbent,
    description: row.description,
    address: row.address,
    village: row.village,
    gnDivision: row.gnDivision,
    dsDivision: row.dsDivision,
    district: row.district,
    province: row.province,
    postalCode: row.postalCode,
    phone: row.phone,
    phoneAlt: row.phoneAlt,
    email: row.email,
    website: row.website,
    landExtent: row.landExtent,
    facilities: row.facilities ?? [],
    danaSessions: row.danaSessions ?? [],
    capacity: children.capacity,
    banking: {
        bank: row.bankName ?? "",
        branch: row.bankBranch ?? "",
        accountName: row.bankAccountName ?? "",
        accountNumber: row.bankAccountNumber ?? "",
    },
    coAdmins: children.coAdmins.map((coAdmin) => ({
        ...coAdmin,
        appointedOn: ISO_DATE(coAdmin.appointedOn),
    })),
    committee: children.committee,
    documents: children.documents,
    submittedOn: ISO_DATE(row.submittedOn ?? row.createdAt) ?? "",
    approvedOn: ISO_DATE(row.approvedOn),
    deletionRequestedOn: ISO_DATE(row.deletionRequestedOn),
    deletionScheduledOn: ISO_DATE(row.deletionScheduledOn),
    deleteAfter: ISO_DATE(row.deleteAfter),
    reviewNote: row.reviewNote,
    ownerEmail: owners[0] ?? null,
    ownerEmails: owners,
});

/** Builds the shared WHERE clause for list, counts and 'mine'. */
const filters = (options: ListOptions) => {
    const where: string[] = [];
    const params: unknown[] = [];

    if (options.id) {
        params.push(options.id);
        where.push(`t."id" = $${params.length}`);
    }

    if (options.status && options.status !== "all") {
        params.push(options.status);
        where.push(`t."status" = $${params.length}`);
    }

    if (options.search) {
        params.push(`%${options.search}%`);
        const p = `$${params.length}`;
        where.push(
            `(t."name" ILIKE ${p} OR t."village" ILIKE ${p} OR t."district" ILIKE ${p}
              OR t."registrationId" ILIKE ${p})`
        );
    }

    if (options.assignedTo) {
        params.push(options.assignedTo.toLowerCase());
        const p = `$${params.length}`;
        where.push(`(
            EXISTS (
                SELECT 1 FROM public."temple_owners" o
                WHERE o."templeId" = t."id" AND LOWER(o."email") = ${p}
            )
            OR EXISTS (
                SELECT 1 FROM public."temple_co_admins" c
                WHERE c."templeId" = t."id" AND LOWER(c."email") = ${p} AND c."status" = 'Active'
            )
        )`);
        if (!options.includeScheduled) where.push(`t."status" <> 'Deletion scheduled'`);
    }

    if (options.ownerEmail) {
        params.push(options.ownerEmail.toLowerCase());
        where.push(`EXISTS (
            SELECT 1 FROM public."temple_owners" o
            WHERE o."templeId" = t."id" AND LOWER(o."email") = $${params.length}
        )`);
        /*
         * A temple whose deletion the office confirmed is disconnected from the people who ran it:
         * it drops out of their own list (GET /temple-records/mine) and out of anything the header
         * switcher reads. The Super Administrator keeps seeing it, together with its countdown.
         * The temple's own administrators can ask for it back with ?includeScheduled=true - the
         * cooling-off window is theirs to use, and the row they get carries the restore action.
         */
        if (!options.includeScheduled) where.push(`t."status" <> 'Deletion scheduled'`);
    }

    return {clause: where.length ? `WHERE ${where.join(" AND ")}` : "", params};
};

export const list = async (
    options: ListOptions
): Promise<{ temples: TempleSummary[]; total: number; counts: Record<string, number> }> => {
    const {clause, params} = filters(options);

    const totalResult = await pool.query<{ total: number }>(
        `SELECT COUNT(*) ::int AS total
         FROM public."temples" t ${clause}`,
        params
    );

    /*
     * One row per request, one column per status - COUNT + CASE instead of GROUP BY, so there is no
     * non-aggregated column in the select list at all. Same numbers as grouping, and every SQL parser
     * (and every SQL dialect setting in an editor) is happy with it.
     */
    const statusColumns = TEMPLE_STATUSES.map((status, index) =>
        `SUM(CASE WHEN t."status" = '${status.replace(/'/g, "''")}' THEN 1 ELSE 0 END)::int AS "s${index}"`
    ).join(',\n                ');

    /*
     * The status chips print how many records are in each status, so they must not collapse to the
     * one that is selected: the counts keep the search and owner filters and drop the status one.
     */
    const countFilter = filters({...options, status: undefined});
    const countResult = await pool.query<Record<string, number>>(
        `SELECT ${statusColumns}
         FROM public."temples" t ${countFilter.clause}`,
        countFilter.params
    );

    const counts: Record<string, number> = {all: 0};
    const countRow = countResult.rows[0] ?? {};
    TEMPLE_STATUSES.forEach((status, index) => {
        const value = Number(countRow[`s${index}`] ?? 0);
        counts[status] = value;
        counts.all += value;
    });

    const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
    const page = Math.max(options.page ?? 1, 1);
    const paged = [...params, limit, (page - 1) * limit];

    /* Who asked: the register keeps the owner's email; public.users columns vary by deployed schema version. */
    const applicantLookup = applicantLookupSql(await getPublicUserColumns());
    const withApplicant = applicantLookup.available;
    const applicantColumns = withApplicant
        ? `applicant."name"        AS "applicantName",
                applicant."email"       AS "applicantEmail",
                applicant."phone"       AS "applicantPhone",
                applicant."designation" AS "applicantDesignation",`
        : `NULL::text AS "applicantName", NULL::text AS "applicantEmail",
                NULL::text AS "applicantPhone", NULL::text AS "applicantDesignation",`;
    const applicantJoin = withApplicant
        ? `LEFT JOIN LATERAL (
               SELECT o."email"                                              AS "email",
                      ${applicantLookup.name} AS "name",
                      ${applicantLookup.phone} AS "phone",
                      ${applicantLookup.designation} AS "designation"
               FROM public."temple_owners" o
                        LEFT JOIN public.users u ON LOWER(u."email") = LOWER(o."email")
               WHERE o."templeId" = t."id"
               ORDER BY o."email"
               LIMIT 1
           ) applicant ON TRUE`
        : '';

    const {rows} = await pool.query<TempleSummary & { coAdminCount: number; seats: unknown }>(
        `SELECT t."id",
                t."registrationId",
                t."name",
                t."type",
                t."status",
                t."village",
                t."district",
             /* A record saved through the form carries its own date; a temple that came in
                through the register only has the day it was created, which is the same thing. */
                COALESCE(t."submittedOn", t."createdAt"::date) AS "submittedOn",
                t."approvedOn",
                t."reviewNote",
                t."deletionRequestedOn",
                t."deleteAfter",
                ${applicantColumns} (SELECT COUNT(*)::int FROM public."temple_co_admins" c WHERE c."templeId" = t."id") AS "coAdminCount", COALESCE(
                    (SELECT SUM(NULLIF(REGEXP_REPLACE(cap."seats", '[^0-9]', '', 'g'), '') ::int)
                     FROM public."temple_capacity" cap
                     WHERE cap."templeId" = t."id"), 0) ::int                                   AS "seats"
         FROM public."temples" t
             ${applicantJoin} ${clause}
         ORDER BY t."name" ASC
             LIMIT $${paged.length - 1}
         OFFSET $${paged.length}`,
        paged
    );

    return {
        total: totalResult.rows[0]?.total ?? 0,
        counts,
        temples: rows.map((row) => ({
            ...row,
            submittedOn: ISO_DATE(row.submittedOn),
            approvedOn: ISO_DATE(row.approvedOn),
            deletionRequestedOn: ISO_DATE(row.deletionRequestedOn),
            deleteAfter: ISO_DATE((row as unknown as { deleteAfter: Date | null }).deleteAfter),
            seats: Number(row.seats ?? 0),
        })),
    };
};

/* ---------------------------------------------------------------------------
 * The public half of a temple record
 *
 * Proposal §14.4 rule 9: public information must be distinguishable from private and restricted
 * information. This projection *is* that distinction - it is the only shape of a temple record that
 * leaves the building without a signed-in administrator behind the request. No owner emails, no
 * Co-Administrator list, no committee, no documents, no banking details, and nothing from a temple
 * that has not been approved.
 * ------------------------------------------------------------------------- */

export type PublicTemple = {
    id: string;
    registrationId: string | null;
    name: string;
    type: string | null;
    village: string | null;
    district: string | null;
    province: string | null;
    phone: string | null;
    website: string | null;
    description: string | null;
    facilities: string[];
    danaSessions: string[];
};

/** Only an approved temple is public: pending, rejected, suspended and deleting ones are not. */
const PUBLIC_STATUS: TempleStatus = "Active";

export const directory = async (options: {
    search?: string;
    page?: number;
    limit?: number;
}): Promise<{ temples: PublicTemple[]; total: number }> => {
    const where: string[] = [`t."status" = $1`];
    const params: unknown[] = [PUBLIC_STATUS];

    if (options.search) {
        params.push(`%${options.search}%`);
        const p = `$${params.length}`;
        where.push(`(t."name" ILIKE ${p} OR t."village" ILIKE ${p} OR t."district" ILIKE ${p})`);
    }

    const clause = `WHERE ${where.join(" AND ")}`;
    const limit = Math.min(Math.max(options.limit ?? 50, 1), 100);
    const page = Math.max(options.page ?? 1, 1);

    const totalResult = await pool.query<{ total: number }>(
        `SELECT COUNT(*) ::int AS total
         FROM public."temples" t ${clause}`,
        params
    );

    const {rows} = await pool.query<{
        id: string;
        registrationId: string | null;
        name: string;
        type: string | null;
        village: string | null;
        district: string | null;
        province: string | null;
        phone: string | null;
        website: string | null;
        description: string | null;
        facilities: string[] | null;
        danaSessions: string[] | null;
    }>(
        `SELECT t."id",
                t."registrationId",
                t."name",
                t."type",
                t."village",
                t."district",
                t."province",
                t."phone",
                t."website",
                t."description",
                t."facilities",
                t."danaSessions"
         FROM public."temples" t ${clause}
         ORDER BY t."name" ASC
             LIMIT $${params.length + 1}
         OFFSET $${params.length + 2}`,
        [...params, limit, (page - 1) * limit]
    );

    return {
        total: totalResult.rows[0]?.total ?? 0,
        temples: rows.map((row) => ({
            id: row.id,
            registrationId: row.registrationId,
            name: row.name,
            type: row.type,
            village: row.village,
            district: row.district,
            province: row.province,
            phone: row.phone,
            website: row.website,
            description: row.description,
            facilities: row.facilities ?? [],
            danaSessions: row.danaSessions ?? [],
        })),
    };
};

export const findById = async (id: string): Promise<TempleRecord | undefined> => {
    const {rows} = await pool.query<TempleRow>(`SELECT ${COLUMNS}
                                                FROM public."temples" t
                                                WHERE t."id" = $1`, [id]);
    const row = rows[0];
    if (!row) return undefined;

    const [capacity, coAdmins, committee, documents, owners] = await Promise.all([
        pool.query<CapacityRow>(
            `SELECT "id", "label", "seats"
             FROM public."temple_capacity"
             WHERE "templeId" = $1
             ORDER BY "position", "id"`,
            [id]
        ),
        pool.query<CoAdminRow>(
            `SELECT "id",
                    "role",
                    "name",
                    "email",
                    "phone",
                    "reference",
                    "appointedOn",
                    "status",
                    COALESCE("permissions", '{}'::jsonb) AS "permissions"
             FROM public."temple_co_admins"
             WHERE "templeId" = $1
             ORDER BY "position", "name"`,
            [id]
        ),
        pool.query<CommitteeRow>(
            `SELECT "role", "name", "phone"
             FROM public."temple_committee"
             WHERE "templeId" = $1
             ORDER BY "position"`,
            [id]
        ),
        pool.query<DocumentRow>(
            `SELECT "name", "kind", "updated"
             FROM public."temple_documents"
             WHERE "templeId" = $1
             ORDER BY "position"`,
            [id]
        ),
        pool.query<{ email: string }>(
            `SELECT "email"
             FROM public."temple_owners"
             WHERE "templeId" = $1
             ORDER BY "email"`,
            [id]
        ),
    ]);

    return publicRecord(
        row,
        {
            capacity: capacity.rows,
            coAdmins: coAdmins.rows,
            committee: committee.rows,
            documents: documents.rows,
        },
        owners.rows.map((owner) => owner.email)
    );
};

export type TempleSeed = Omit<TempleRecord, "ownerEmail" | "typeOther"> & {
    ownerEmails: string[];
    typeOther?: string | null;
};

/**
 * Insert-or-replace one record and all of its children, in one transaction.
 * Used by `npm run seed:temples`, so re-running is safe.
 */
export const upsert = async (record: TempleSeed): Promise<void> => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        const templeRow = await client.query(
            `INSERT INTO public."temples" ("id", "code", "registrationId", "name", "type", "status", "established",
                                           "chiefIncumbent", "description", "address", "village", "gnDivision",
                                           "dsDivision",
                                           "district", "province", "postalCode", "phone", "phoneAlt", "email",
                                           "website",
                                           "landExtent", "facilities", "danaSessions", "bankName", "bankBranch",
                                           "bankAccountName", "bankAccountNumber", "submittedOn", "approvedOn",
                                           "deletionRequestedOn", "reviewNote", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
                     $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, CURRENT_TIMESTAMP)
                 /*
                  * One temple, one row. The code is the identity, so a record for a temple the register
                  * already knows updates that row instead of inserting a second one.
                  */
                 ON CONFLICT ("code") DO
            UPDATE SET "registrationId" = EXCLUDED."registrationId",
                "name" = EXCLUDED."name",
                "type" = EXCLUDED."type",
                "status" = EXCLUDED."status",
                "established" = EXCLUDED."established",
                "chiefIncumbent" = EXCLUDED."chiefIncumbent",
                "description" = EXCLUDED."description",
                "address" = EXCLUDED."address",
                "village" = EXCLUDED."village",
                "gnDivision" = EXCLUDED."gnDivision",
                "dsDivision" = EXCLUDED."dsDivision",
                "district" = EXCLUDED."district",
                "province" = EXCLUDED."province",
                "postalCode" = EXCLUDED."postalCode",
                "phone" = EXCLUDED."phone",
                "phoneAlt" = EXCLUDED."phoneAlt",
                "email" = EXCLUDED."email",
                "website" = EXCLUDED."website",
                "landExtent" = EXCLUDED."landExtent",
                "facilities" = EXCLUDED."facilities",
                "danaSessions" = EXCLUDED."danaSessions",
                "bankName" = EXCLUDED."bankName",
                "bankBranch" = EXCLUDED."bankBranch",
                "bankAccountName" = EXCLUDED."bankAccountName",
                "bankAccountNumber" = EXCLUDED."bankAccountNumber",
                "submittedOn" = EXCLUDED."submittedOn",
                "approvedOn" = EXCLUDED."approvedOn",
                "deletionRequestedOn" = EXCLUDED."deletionRequestedOn",
                "reviewNote" = EXCLUDED."reviewNote",
                "updatedAt" = CURRENT_TIMESTAMP
                RETURNING "id"`,
            [
                record.id,
                record.registrationId ?? `PENDING-${record.id}`,
                record.registrationId,
                record.name,
                record.type,
                record.status,
                record.established,
                record.chiefIncumbent,
                record.description,
                record.address,
                record.village,
                record.gnDivision,
                record.dsDivision,
                record.district,
                record.province,
                record.postalCode,
                record.phone,
                record.phoneAlt,
                record.email,
                record.website,
                record.landExtent,
                record.facilities,
                record.danaSessions,
                record.banking.bank || null,
                record.banking.branch || null,
                record.banking.accountName || null,
                record.banking.accountNumber || null,
                record.submittedOn || null,
                record.approvedOn,
                record.deletionRequestedOn,
                record.reviewNote,
            ]
        );

        /*
         * The register may already hold this temple (the seeded temples carry the same codes), in which
         * case the row that exists wins and its id is the one the children hang off.
         */
        const templeId: string = templeRow.rows[0]?.id ?? record.id;

        /* Children are replaced, not merged: the record is the source of truth. */
        await client.query(`DELETE
                            FROM public."temple_capacity"
                            WHERE "templeId" = $1`, [templeId]);
        await client.query(`DELETE
                            FROM public."temple_co_admins"
                            WHERE "templeId" = $1`, [templeId]);
        await client.query(`DELETE
                            FROM public."temple_committee"
                            WHERE "templeId" = $1`, [templeId]);
        await client.query(`DELETE
                            FROM public."temple_documents"
                            WHERE "templeId" = $1`, [templeId]);
        await client.query(`DELETE
                            FROM public."temple_owners"
                            WHERE "templeId" = $1`, [templeId]);

        for (const [position, row] of record.capacity.entries()) {
            await client.query(
                `INSERT INTO public."temple_capacity" ("id", "templeId", "label", "seats", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [`${templeId}-cap-${position + 1}`, templeId, row.label, row.seats, position]
            );
        }

        for (const [position, row] of record.coAdmins.entries()) {
            await client.query(
                `INSERT INTO public."temple_co_admins"
                 ("id", "templeId", "role", "name", "email", "phone", "reference", "appointedOn", "status", "position")
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                [
                    `${templeId}-co-${position + 1}`,
                    templeId,
                    row.role,
                    row.name,
                    row.email,
                    row.phone,
                    row.reference,
                    (row.appointedOn as unknown as string) || null,
                    row.status,
                    position,
                ]
            );
        }

        for (const [position, row] of record.committee.entries()) {
            await client.query(
                `INSERT INTO public."temple_committee" ("templeId", "role", "name", "phone", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [templeId, row.role, row.name, row.phone, position]
            );
        }

        for (const [position, row] of record.documents.entries()) {
            await client.query(
                `INSERT INTO public."temple_documents" ("templeId", "name", "kind", "updated", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [templeId, row.name, row.kind, row.updated, position]
            );
        }

        for (const email of record.ownerEmails) {
            await client.query(
                `INSERT INTO public."temple_owners" ("templeId", "email")
                 VALUES ($1, $2) ON CONFLICT DO NOTHING`,
                [templeId, email]
            );
        }

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }
};

/* ---------------------------------------------------------------------------
 * Writes - the CRUD the temple information pages need.
 *
 * Every function here assumes the caller has already authenticated and checked who is allowed to
 * touch the record; the controller does that. These functions only move data.
 * ------------------------------------------------------------------------- */

/** Next internal id, e.g. t-rec-6. Ids are never shown to users. */
export const nextId = async (): Promise<string> => {
    const {rows} = await pool.query<{ id: string }>(
        `SELECT "id"
         FROM public."temples"
         WHERE "id" ~ '^t-rec-[0-9]+$'`
    );
    /* The query above only returns ids shaped `t-rec-<digits>`, so the prefix comes off exactly. */
    const highest = rows.reduce((max, row) => Math.max(max, Number(row.id.slice("t-rec-".length))), 0);
    return `t-rec-${highest + 1}`;
};

/**
 * The registration id issued on approval: three letters from the temple name, then -VIH- and a
 * four-digit serial that continues from the highest one already in use (never below 0042).
 */
export const nextRegistrationId = async (name: string): Promise<string> => {
    const letters = name.toUpperCase().replace(/[^A-Z]/g, "").slice(0, 3) || "TMP";
    const {rows} = await pool.query<{ serial: string }>(
        `SELECT SPLIT_PART("registrationId", '-', 3) AS serial
         FROM public."temples"
         WHERE "registrationId" IS NOT NULL`
    );
    const highest = rows
        .map((row) => Number(row.serial))
        .filter((value) => Number.isFinite(value))
        .reduce((max, value) => Math.max(max, value), 41);
    return `${letters}-VIH-${String(highest + 1).padStart(4, "0")}`;
};

export type NewRecord = {
    name: string;
    type: string;
    typeOther: string | null;
    established: string | null;
    chiefIncumbent: string;
    description: string | null;
    address: string | null;
    village: string;
    gnDivision: string | null;
    dsDivision: string | null;
    district: string;
    province: string | null;
    postalCode: string | null;
    phone: string;
    phoneAlt: string | null;
    email: string | null;
    website: string | null;
    landExtent: string | null;
    facilities: string[];
    danaSessions: string[];
    capacity: { label: string; seats: string }[];
    banking: { bank: string; branch: string; accountName: string; accountNumber: string };
};

/** Creates a new request: status "Pending approval", submitted today, owner = the caller. */
export const create = async (record: NewRecord, ownerEmail: string): Promise<TempleRecord> => {
    const id = await nextId();
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        await client.query(
            `INSERT INTO public."temples" ("id", "code", "name", "type", "typeOther", "status", "established",
                                           "chiefIncumbent",
                                           "description", "address", "village", "gnDivision", "dsDivision", "district",
                                           "province", "postalCode", "phone", "phoneAlt", "email", "website",
                                           "landExtent",
                                           "facilities", "danaSessions", "bankName", "bankBranch", "bankAccountName",
                                           "bankAccountNumber", "submittedOn", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, 'Pending approval', $6, $7, $8, $9, $10, $11, $12, $13, $14,
                     $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, $26, CURRENT_DATE,
                     CURRENT_TIMESTAMP)`,
            [
                id,
                `PENDING-${id}`,
                record.name,
                record.type,
                record.typeOther,
                record.established,
                record.chiefIncumbent,
                record.description,
                record.address,
                record.village,
                record.gnDivision,
                record.dsDivision,
                record.district,
                record.province,
                record.postalCode,
                record.phone,
                record.phoneAlt,
                record.email,
                record.website,
                record.landExtent,
                record.facilities,
                record.danaSessions,
                record.banking.bank || null,
                record.banking.branch || null,
                record.banking.accountName || null,
                record.banking.accountNumber || null,
            ]
        );

        for (const [position, row] of record.capacity.entries()) {
            await client.query(
                `INSERT INTO public."temple_capacity" ("id", "templeId", "label", "seats", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [`${id}-cap-${position + 1}`, id, row.label, row.seats, position]
            );
        }

        await client.query(
            `INSERT INTO public."temple_owners" ("templeId", "email")
             VALUES ($1, $2) ON CONFLICT DO NOTHING`,
            [id, ownerEmail.toLowerCase()]
        );

        await client.query("COMMIT");
    } catch (error) {
        await client.query("ROLLBACK");
        throw error;
    } finally {
        client.release();
    }

    const created = await findById(id);
    if (!created) throw new Error("Temple record disappeared after insert.");
    return created;
};

const FIELD_COLUMNS: Record<string, string> = {
    name: "name",
    type: "type",
    typeOther: "typeOther",
    established: "established",
    chiefIncumbent: "chiefIncumbent",
    description: "description",
    address: "address",
    village: "village",
    gnDivision: "gnDivision",
    dsDivision: "dsDivision",
    district: "district",
    province: "province",
    postalCode: "postalCode",
    phone: "phone",
    phoneAlt: "phoneAlt",
    email: "email",
    website: "website",
    landExtent: "landExtent",
    facilities: "facilities",
    danaSessions: "danaSessions",
};

/** Applies only the fields that were sent. Capacity rows are replaced when `capacity` is present. */
export const update = async (
    id: string,
    patch: Partial<NewRecord>
): Promise<TempleRecord | undefined> => {
    const assignments: string[] = [];
    const params: unknown[] = [];

    for (const [key, column] of Object.entries(FIELD_COLUMNS)) {
        if (!(key in patch)) continue;
        params.push((patch as Record<string, unknown>)[key]);
        assignments.push(`"${column}" = $${params.length}`);
    }

    if (patch.banking) {
        const start = params.length + 1;
        params.push(
            patch.banking.bank || null,
            patch.banking.branch || null,
            patch.banking.accountName || null,
            patch.banking.accountNumber || null
        );
        assignments.push(
            `"bankName" = $${start}`,
            `"bankBranch" = $${start + 1}`,
            `"bankAccountName" = $${start + 2}`,
            `"bankAccountNumber" = $${start + 3}`
        );
    }

    params.push(id);
    const where = `$${params.length}`;

    if (assignments.length > 0) {
        await pool.query(
            `UPDATE public."temples"
             SET ${assignments.join(", ")},
                 "updatedAt" = CURRENT_TIMESTAMP
             WHERE "id" = ${where}`,
            params
        );
    }

    if (patch.capacity) {
        const client = await pool.connect();
        try {
            await client.query("BEGIN");
            await client.query(`DELETE
                                FROM public."temple_capacity"
                                WHERE "templeId" = $1`, [id]);
            for (const [position, row] of patch.capacity.entries()) {
                await client.query(
                    `INSERT INTO public."temple_capacity" ("id", "templeId", "label", "seats", "position")
                     VALUES ($1, $2, $3, $4, $5)`,
                    [`${id}-cap-${position + 1}`, id, row.label, row.seats, position]
                );
            }
            await client.query("COMMIT");
        } catch (error) {
            await client.query("ROLLBACK");
            throw error;
        } finally {
            client.release();
        }
    }

    return findById(id);
};

/**
 * Erases every temple whose three days are up. The child tables (capacity, Co-Administrators,
 * committee, documents, owners) hang off `ON DELETE CASCADE`, so this one statement is the whole
 * record - nothing of the temple is left behind.
 */
export const purgeDue = async (): Promise<{ id: string; name: string }[]> => {
    const {rows} = await pool.query<{ id: string; name: string }>(
        `DELETE
         FROM public."temples"
         WHERE "status" = 'Deletion scheduled'
           AND "deleteAfter" IS NOT NULL
           AND "deleteAfter" <= CURRENT_DATE RETURNING "id", "name"`
    );
    return rows;
};

export const remove = async (id: string): Promise<boolean> => {
    const {rowCount} = await pool.query(`DELETE
                                         FROM public."temples"
                                         WHERE "id" = $1`, [id]);
    return (rowCount ?? 0) > 0;
};

export type StatusChange = {
    status: TempleStatus;
    approvedOn?: string | null;
    deletionRequestedOn?: string | null;
    /** Set when the deletion is confirmed, cleared again when it is taken back. */
    deletionScheduledOn?: string | null;
    deleteAfter?: string | null;
    reviewNote?: string | null;
    registrationId?: string | null;
};

/** Moves a record through the lifecycle and returns the updated row. */
export const setStatus = async (id: string, change: StatusChange): Promise<TempleRecord | undefined> => {
    await pool.query(
        `UPDATE public."temples"
         SET "status"              = $1,
             "approvedOn"          = COALESCE($2, "approvedOn"),
             "deletionRequestedOn" = $3,
             "reviewNote"          = $4,
             "registrationId"      = COALESCE($5, "registrationId"),
             "deletionScheduledOn" = $6,
             "deleteAfter"         = $7,
             "updatedAt"           = CURRENT_TIMESTAMP
         WHERE "id" = $8`,
        [
            change.status,
            change.approvedOn ?? null,
            change.deletionRequestedOn ?? null,
            change.reviewNote ?? null,
            change.registrationId ?? null,
            change.deletionScheduledOn ?? null,
            change.deleteAfter ?? null,
            id,
        ]
    );
    return findById(id);
};

export const isOwner = async (id: string, email: string): Promise<boolean> => {
    const {rows} = await pool.query<{ one: number }>(
        `SELECT 1 AS one
         FROM public."temple_owners"
         WHERE "templeId" = $1
           AND LOWER("email") = LOWER($2)`,
        [id, email]
    );
    return rows.length > 0;
};

/** Where a person is already a Co-Administrator, if anywhere - one person serves one temple. */
export const coAdminAssignment = async (
    email: string
): Promise<{ templeId: string; templeName: string } | undefined> => {
    const {rows} = await pool.query<{ templeId: string; templeName: string }>(
        `SELECT c."templeId", t."name" AS "templeName"
         FROM public."temple_co_admins" c
                  JOIN public."temples" t ON t."id" = c."templeId"
         WHERE LOWER(c."email") = LOWER($1)
           AND c."status" = 'Active'`,
        [email]
    );
    return rows[0];
};

/** Resolve a member account's assigned temple to the communication temple UUID. */
export const memberTempleAssignment = async (
    userId: string,
    email: string
): Promise<{ templeId: string } | undefined> => {
    const registrationId = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(userId);
    const publicId = /^\d+$/.test(userId);
    if (!registrationId && !publicId) return undefined;

    const query = registrationId
        ? `SELECT pt."id" AS "templeId"
           FROM registration.users u
                    JOIN registration.temples rt ON rt.id = u.temple_id
                    JOIN public."temples" pt ON LOWER(pt."code") = LOWER(rt.code)
           WHERE u.id = $1::uuid
             AND LOWER(u.email) = LOWER($2)
             AND u.status = 'active'
             AND u.email_verified = TRUE
           LIMIT 1`
        : `SELECT pt."id" AS "templeId"
           FROM public.users u
                    JOIN public."temples" pt ON pt."id" = u."templeId"
           WHERE u."id" = $1::integer
             AND LOWER(u."email") = LOWER($2)
             AND u."status" = 'active'
           LIMIT 1`;
    const {rows} = await pool.query<{ templeId: string }>(query, [userId, email]);
    return rows[0];
};

export type CoAdminInput = {
    role: string;
    name: string;
    email: string;
    phone: string | null;
    reference: string | null;
    status: string;
};

export const addCoAdmin = async (templeId: string, input: CoAdminInput): Promise<PublicCoAdmin> => {
    const {rows: existing} = await pool.query<{ count: number }>(
        `SELECT COUNT(*) ::int AS count
         FROM public."temple_co_admins"
         WHERE "templeId" = $1`,
        [templeId]
    );
    const position = existing[0]?.count ?? 0;
    const id = `${templeId}-co-${position + 1}-${Date.now().toString(36)}`;

    const {rows} = await pool.query<CoAdminRow>(
        `INSERT INTO public."temple_co_admins"
         ("id", "templeId", "role", "name", "email", "phone", "reference", "appointedOn", "status", "position")
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE, $8, $9) RETURNING "id", "role", "name", "email", "phone", "reference", "appointedOn", "status",
                   COALESCE("permissions", '{}'::jsonb) AS "permissions"`,
        [id, templeId, input.role, input.name, input.email, input.phone, input.reference, input.status, position]
    );
    return {...rows[0], appointedOn: ISO_DATE(rows[0].appointedOn)};
};

export const updateCoAdmin = async (
    templeId: string,
    coAdminId: string,
    input: CoAdminInput
): Promise<PublicCoAdmin | undefined> => {
    const {rows} = await pool.query<CoAdminRow>(
        `UPDATE public."temple_co_admins"
         SET "role"      = $1,
             "name"      = $2,
             "email"     = $3,
             "phone"     = $4,
             "reference" = $5,
             "status"    = $6
         WHERE "id" = $7
           AND "templeId" = $8 RETURNING "id", "role", "name", "email", "phone", "reference", "appointedOn", "status",
                   COALESCE("permissions", '{}'::jsonb) AS "permissions"`,
        [input.role, input.name, input.email, input.phone, input.reference, input.status, coAdminId, templeId]
    );
    const row = rows[0];
    return row ? {...row, appointedOn: ISO_DATE(row.appointedOn)} : undefined;
};

export const removeCoAdmin = async (templeId: string, coAdminId: string): Promise<boolean> => {
    const {rowCount} = await pool.query(
        `DELETE
         FROM public."temple_co_admins"
         WHERE "id" = $1
           AND "templeId" = $2`,
        [coAdminId, templeId]
    );
    return (rowCount ?? 0) > 0;
};
/**
 * Replaces one Co-Administrator's permission object. Whole-object writes, not per-module patches:
 * the matrix is drawn from one read and saved as one write, so two tabs cannot leave a mix behind.
 * `undefined` means the row (or the temple) does not exist.
 */
export const setCoAdminPermissions = async (
    templeId: string,
    coAdminId: string,
    permissions: CoAdminPermissions
): Promise<PublicCoAdmin | undefined> => {
    const {rows} = await pool.query<CoAdminRow>(
        `UPDATE public."temple_co_admins"
         SET "permissions" = $1::jsonb
         WHERE "id" = $2
           AND "templeId" = $3
             RETURNING "id"
             , "role"
             , "name"
             , "email"
             , "phone"
             , "reference"
             , "appointedOn"
             , "status"
             , COALESCE ("permissions"
             , '{}'::jsonb) AS "permissions"`,
        [JSON.stringify(permissions), coAdminId, templeId]
    );
    const row = rows[0];
    return row ? {
        ...row,
        appointedOn: ISO_DATE(row.appointedOn),
        permissions: normalisePermissions(row.permissions)
    } : undefined;
};

/** The permissions of one Co-Administrator, or `undefined` when it is not this temple's. */
export const coAdminPermissions = async (
    templeId: string,
    coAdminId: string
): Promise<PublicCoAdmin | undefined> => {
    const {rows} = await pool.query<CoAdminRow>(
        `SELECT "id",
                "role",
                "name",
                "email",
                "phone",
                "reference",
                "appointedOn",
                "status",
                COALESCE("permissions", '{}'::jsonb) AS "permissions"
         FROM public."temple_co_admins"
         WHERE "id" = $1
           AND "templeId" = $2`,
        [coAdminId, templeId]
    );
    const row = rows[0];
    return row ? {
        ...row,
        appointedOn: ISO_DATE(row.appointedOn),
        permissions: normalisePermissions(row.permissions)
    } : undefined;
};
