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
    "Active",
    "Changes requested",
    "Deletion requested",
] as const;

export type TempleStatus = (typeof TEMPLE_STATUSES)[number];

export type TempleRow = {
    id: string;
    code: string;
    registrationId: string | null;
    name: string;
    type: string | null;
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
    approvedOn: Date | null;
    deletionRequestedOn: Date | null;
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
};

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
    coAdminCount: number;
    seats: number;
};

export type ListOptions = {
    status?: string;
    search?: string;
    ownerEmail?: string;
    page?: number;
    limit?: number;
};

const ISO_DATE = (value: Date | string | null): string | null => {
    if (!value) return null;
    if (value instanceof Date) return value.toISOString().slice(0, 10);
    return String(value).slice(0, 10);
};

const COLUMNS = `
    t."id", t."code", t."registrationId", t."name", t."type", t."status", t."established",
    t."chiefIncumbent", t."description", t."address", t."village", t."gnDivision",
    t."dsDivision", t."district", t."province", t."postalCode", t."phone", t."phoneAlt",
    t."email", t."website", t."landExtent", t."facilities", t."danaSessions",
    t."bankName", t."bankBranch", t."bankAccountName", t."bankAccountNumber",
    t."submittedOn", t."approvedOn", t."deletionRequestedOn", t."reviewNote"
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
    submittedOn: ISO_DATE(row.submittedOn) ?? "",
    approvedOn: ISO_DATE(row.approvedOn),
    deletionRequestedOn: ISO_DATE(row.deletionRequestedOn),
    reviewNote: row.reviewNote,
    ownerEmail: owners[0] ?? null,
    ownerEmails: owners,
});

const seatsOf = (seats: string | null): number => {
    const digits = (seats ?? "").replace(/[^0-9]/g, "");
    return digits ? Number(digits) : 0;
};

/** Builds the shared WHERE clause for list, counts and 'mine'. */
const filters = (options: ListOptions) => {
    const where: string[] = [];
    const params: unknown[] = [];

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

    if (options.ownerEmail) {
        params.push(options.ownerEmail.toLowerCase());
        where.push(`EXISTS (
            SELECT 1 FROM "temple_owners" o
            WHERE o."templeId" = t."id" AND LOWER(o."email") = $${params.length}
        )`);
    }

    return {clause: where.length ? `WHERE ${where.join(" AND ")}` : "", params};
};

export const list = async (
    options: ListOptions
): Promise<{ temples: TempleSummary[]; total: number; counts: Record<string, number> }> => {
    const {clause, params} = filters(options);

    const totalResult = await pool.query<{ total: number }>(
        `SELECT COUNT(*)::int AS total
         FROM "temples" t ${clause}`,
        params
    );

    const countResult = await pool.query<{ status: string; total: number }>(
        `SELECT t."status", COUNT(*)::int AS total
         FROM "temples" t ${clause}
         GROUP BY t."status"`,
        params
    );

    const counts: Record<string, number> = {all: 0};
    for (const status of TEMPLE_STATUSES) counts[status] = 0;
    for (const row of countResult.rows) {
        counts[row.status] = row.total;
        counts.all += row.total;
    }

    const limit = Math.min(Math.max(options.limit ?? 10, 1), 50);
    const page = Math.max(options.page ?? 1, 1);
    const paged = [...params, limit, (page - 1) * limit];

    const {rows} = await pool.query<TempleSummary & { coAdminCount: number; seats: unknown }>(
        `SELECT t."id",
                t."registrationId",
                t."name",
                t."type",
                t."status",
                t."village",
                t."district",
                t."submittedOn",
                t."approvedOn",
                (SELECT COUNT(*)::int FROM "temple_co_admins" c WHERE c."templeId" = t."id") AS "coAdminCount",
                COALESCE((SELECT SUM(NULLIF(REGEXP_REPLACE(cap."seats", '[^0-9]', '', 'g'), '')::int)
                          FROM "temple_capacity" cap
                          WHERE cap."templeId" = t."id"), 0)::int                            AS "seats"
         FROM "temples" t
             ${clause}
         ORDER BY t."name" ASC
         LIMIT $${paged.length - 1} OFFSET $${paged.length}`,
        paged
    );

    return {
        total: totalResult.rows[0]?.total ?? 0,
        counts,
        temples: rows.map((row) => ({
            ...row,
            submittedOn: ISO_DATE(row.submittedOn),
            approvedOn: ISO_DATE(row.approvedOn),
            seats: Number(row.seats ?? 0),
        })),
    };
};

export const findById = async (id: string): Promise<TempleRecord | undefined> => {
    const {rows} = await pool.query<TempleRow>(`SELECT ${COLUMNS}
                                                FROM "temples" t
                                                WHERE t."id" = $1`, [id]);
    const row = rows[0];
    if (!row) return undefined;

    const [capacity, coAdmins, committee, documents, owners] = await Promise.all([
        pool.query<CapacityRow>(
            `SELECT "id", "label", "seats"
             FROM "temple_capacity"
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
                    "status"
             FROM "temple_co_admins"
             WHERE "templeId" = $1
             ORDER BY "position", "name"`,
            [id]
        ),
        pool.query<CommitteeRow>(
            `SELECT "role", "name", "phone"
             FROM "temple_committee"
             WHERE "templeId" = $1
             ORDER BY "position"`,
            [id]
        ),
        pool.query<DocumentRow>(
            `SELECT "name", "kind", "updated"
             FROM "temple_documents"
             WHERE "templeId" = $1
             ORDER BY "position"`,
            [id]
        ),
        pool.query<{ email: string }>(
            `SELECT "email"
             FROM "temple_owners"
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

/** Adds the derived numbers the list page prints next to each temple. */
export const summarise = (record: TempleRecord): TempleSummary => ({
    id: record.id,
    registrationId: record.registrationId,
    name: record.name,
    type: record.type,
    status: record.status,
    village: record.village,
    district: record.district,
    submittedOn: record.submittedOn || null,
    approvedOn: record.approvedOn,
    coAdminCount: record.coAdmins.length,
    seats: record.capacity.reduce((total, row) => total + seatsOf(row.seats), 0),
});

export type TempleSeed = Omit<TempleRecord, "ownerEmail"> & { ownerEmails: string[] };

/**
 * Insert-or-replace one record and all of its children, in one transaction.
 * Used by `npm run seed:temples`, so re-running is safe.
 */
export const upsert = async (record: TempleSeed): Promise<void> => {
    const client = await pool.connect();
    try {
        await client.query("BEGIN");

        await client.query(
            `INSERT INTO "temples" ("id", "code", "registrationId", "name", "type", "status", "established",
                                    "chiefIncumbent", "description", "address", "village", "gnDivision", "dsDivision",
                                    "district", "province", "postalCode", "phone", "phoneAlt", "email", "website",
                                    "landExtent", "facilities", "danaSessions", "bankName", "bankBranch",
                                    "bankAccountName", "bankAccountNumber", "submittedOn", "approvedOn",
                                    "deletionRequestedOn", "reviewNote", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17,
                     $18, $19, $20, $21, $22, $23, $24, $25, $26, $27, $28, $29, $30, $31, CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO UPDATE SET "code"                = EXCLUDED."code",
                                              "registrationId"      = EXCLUDED."registrationId",
                                              "name"                = EXCLUDED."name",
                                              "type"                = EXCLUDED."type",
                                              "status"              = EXCLUDED."status",
                                              "established"         = EXCLUDED."established",
                                              "chiefIncumbent"      = EXCLUDED."chiefIncumbent",
                                              "description"         = EXCLUDED."description",
                                              "address"             = EXCLUDED."address",
                                              "village"             = EXCLUDED."village",
                                              "gnDivision"          = EXCLUDED."gnDivision",
                                              "dsDivision"          = EXCLUDED."dsDivision",
                                              "district"            = EXCLUDED."district",
                                              "province"            = EXCLUDED."province",
                                              "postalCode"          = EXCLUDED."postalCode",
                                              "phone"               = EXCLUDED."phone",
                                              "phoneAlt"            = EXCLUDED."phoneAlt",
                                              "email"               = EXCLUDED."email",
                                              "website"             = EXCLUDED."website",
                                              "landExtent"          = EXCLUDED."landExtent",
                                              "facilities"          = EXCLUDED."facilities",
                                              "danaSessions"        = EXCLUDED."danaSessions",
                                              "bankName"            = EXCLUDED."bankName",
                                              "bankBranch"          = EXCLUDED."bankBranch",
                                              "bankAccountName"     = EXCLUDED."bankAccountName",
                                              "bankAccountNumber"   = EXCLUDED."bankAccountNumber",
                                              "submittedOn"         = EXCLUDED."submittedOn",
                                              "approvedOn"          = EXCLUDED."approvedOn",
                                              "deletionRequestedOn" = EXCLUDED."deletionRequestedOn",
                                              "reviewNote"          = EXCLUDED."reviewNote",
                                              "updatedAt"           = CURRENT_TIMESTAMP`,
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

        /* Children are replaced, not merged: the record is the source of truth. */
        await client.query(`DELETE
                            FROM "temple_capacity"
                            WHERE "templeId" = $1`, [record.id]);
        await client.query(`DELETE
                            FROM "temple_co_admins"
                            WHERE "templeId" = $1`, [record.id]);
        await client.query(`DELETE
                            FROM "temple_committee"
                            WHERE "templeId" = $1`, [record.id]);
        await client.query(`DELETE
                            FROM "temple_documents"
                            WHERE "templeId" = $1`, [record.id]);
        await client.query(`DELETE
                            FROM "temple_owners"
                            WHERE "templeId" = $1`, [record.id]);

        for (const [position, row] of record.capacity.entries()) {
            await client.query(
                `INSERT INTO "temple_capacity" ("id", "templeId", "label", "seats", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [`${record.id}-cap-${position + 1}`, record.id, row.label, row.seats, position]
            );
        }

        for (const [position, row] of record.coAdmins.entries()) {
            await client.query(
                `INSERT INTO "temple_co_admins"
                 ("id", "templeId", "role", "name", "email", "phone", "reference", "appointedOn", "status", "position")
                 VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10)`,
                [
                    `${record.id}-co-${position + 1}`,
                    record.id,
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
                `INSERT INTO "temple_committee" ("templeId", "role", "name", "phone", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [record.id, row.role, row.name, row.phone, position]
            );
        }

        for (const [position, row] of record.documents.entries()) {
            await client.query(
                `INSERT INTO "temple_documents" ("templeId", "name", "kind", "updated", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [record.id, row.name, row.kind, row.updated, position]
            );
        }

        for (const email of record.ownerEmails) {
            await client.query(
                `INSERT INTO "temple_owners" ("templeId", "email")
                 VALUES ($1, $2)
                 ON CONFLICT DO NOTHING`,
                [record.id, email]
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
         FROM "temples"
         WHERE "id" ~ '^t-rec-[0-9]+$'`
    );
    const highest = rows.reduce((max, row) => Math.max(max, Number(row.id.replace("t-rec-", ""))), 0);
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
         FROM "temples"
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
            `INSERT INTO "temples" ("id", "code", "name", "type", "status", "established", "chiefIncumbent",
                                    "description", "address", "village", "gnDivision", "dsDivision", "district",
                                    "province", "postalCode", "phone", "phoneAlt", "email", "website", "landExtent",
                                    "facilities", "danaSessions", "bankName", "bankBranch", "bankAccountName",
                                    "bankAccountNumber", "submittedOn", "updatedAt")
             VALUES ($1, $2, $3, $4, 'Pending approval', $5, $6, $7, $8, $9, $10, $11, $12, $13, $14,
                     $15, $16, $17, $18, $19, $20, $21, $22, $23, $24, $25, CURRENT_DATE, CURRENT_TIMESTAMP)`,
            [
                id,
                `PENDING-${id}`,
                record.name,
                record.type,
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
                `INSERT INTO "temple_capacity" ("id", "templeId", "label", "seats", "position")
                 VALUES ($1, $2, $3, $4, $5)`,
                [`${id}-cap-${position + 1}`, id, row.label, row.seats, position]
            );
        }

        await client.query(
            `INSERT INTO "temple_owners" ("templeId", "email")
             VALUES ($1, $2)
             ON CONFLICT DO NOTHING`,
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
            `UPDATE "temples"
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
                                FROM "temple_capacity"
                                WHERE "templeId" = $1`, [id]);
            for (const [position, row] of patch.capacity.entries()) {
                await client.query(
                    `INSERT INTO "temple_capacity" ("id", "templeId", "label", "seats", "position")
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

export const remove = async (id: string): Promise<boolean> => {
    const {rowCount} = await pool.query(`DELETE
                                         FROM "temples"
                                         WHERE "id" = $1`, [id]);
    return (rowCount ?? 0) > 0;
};

export type StatusChange = {
    status: TempleStatus;
    approvedOn?: string | null;
    deletionRequestedOn?: string | null;
    reviewNote?: string | null;
    registrationId?: string | null;
};

/** Moves a record through the lifecycle and returns the updated row. */
export const setStatus = async (id: string, change: StatusChange): Promise<TempleRecord | undefined> => {
    await pool.query(
        `UPDATE "temples"
         SET "status"              = $1,
             "approvedOn"          = COALESCE($2, "approvedOn"),
             "deletionRequestedOn" = $3,
             "reviewNote"          = $4,
             "registrationId"      = COALESCE($5, "registrationId"),
             "updatedAt"           = CURRENT_TIMESTAMP
         WHERE "id" = $6`,
        [
            change.status,
            change.approvedOn ?? null,
            change.deletionRequestedOn ?? null,
            change.reviewNote ?? null,
            change.registrationId ?? null,
            id,
        ]
    );
    return findById(id);
};

export const owners = async (id: string): Promise<string[]> => {
    const {rows} = await pool.query<{ email: string }>(
        `SELECT "email"
         FROM "temple_owners"
         WHERE "templeId" = $1`,
        [id]
    );
    return rows.map((row) => row.email);
};

export const isOwner = async (id: string, email: string): Promise<boolean> => {
    const {rows} = await pool.query<{ one: number }>(
        `SELECT 1 AS one
         FROM "temple_owners"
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
         FROM "temple_co_admins" c
                  JOIN "temples" t ON t."id" = c."templeId"
         WHERE LOWER(c."email") = LOWER($1)`,
        [email]
    );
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
        `SELECT COUNT(*)::int AS count
         FROM "temple_co_admins"
         WHERE "templeId" = $1`,
        [templeId]
    );
    const position = existing[0]?.count ?? 0;
    const id = `${templeId}-co-${position + 1}-${Date.now().toString(36)}`;

    const {rows} = await pool.query<CoAdminRow>(
        `INSERT INTO "temple_co_admins"
         ("id", "templeId", "role", "name", "email", "phone", "reference", "appointedOn", "status", "position")
         VALUES ($1, $2, $3, $4, $5, $6, $7, CURRENT_DATE, $8, $9)
         RETURNING "id", "role", "name", "email", "phone", "reference", "appointedOn", "status"`,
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
        `UPDATE "temple_co_admins"
         SET "role" = $1,
             "name" = $2,
             "email" = $3,
             "phone" = $4,
             "reference" = $5,
             "status" = $6
         WHERE "id" = $7
           AND "templeId" = $8
         RETURNING "id", "role", "name", "email", "phone", "reference", "appointedOn", "status"`,
        [input.role, input.name, input.email, input.phone, input.reference, input.status, coAdminId, templeId]
    );
    const row = rows[0];
    return row ? {...row, appointedOn: ISO_DATE(row.appointedOn)} : undefined;
};

export const removeCoAdmin = async (templeId: string, coAdminId: string): Promise<boolean> => {
    const {rowCount} = await pool.query(
        `DELETE
         FROM "temple_co_admins"
         WHERE "id" = $1
           AND "templeId" = $2`,
        [coAdminId, templeId]
    );
    return (rowCount ?? 0) > 0;
};