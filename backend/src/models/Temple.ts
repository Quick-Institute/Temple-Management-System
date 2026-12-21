import pool from "../config/database.js";

/**
 * The temple catalogue the registration form offers, read from the one temple table
 * (`public."temples"`) that the module records and everything else also use.
 */
export type TempleRow = {
    id: string;
    code: string;
    name: string;
    name_si: string | null;
    village: string | null;
    village_si: string | null;
    district: string | null;
    district_si: string | null;
    postalCode: string | null;
    availability: string;
    createdAt: Date;
    updatedAt: Date;
};

/*
 * public."temples" spells the English columns without the _en suffix and keeps two separate
 * verdicts: `availability` (may this temple take registrations) and `status` (the record workflow).
 */
const COLUMNS = `
    id::text AS "id", code, "name" AS "name", name_si,
    village AS "village", village_si, district AS "district", district_si,
    "postalCode" AS "postalCode", availability AS "availability", 'Active'::text AS "status",
    "createdAt" AS "createdAt", "updatedAt" AS "updatedAt"
`;

export const publicTemple = (row: TempleRow) => ({
    id: row.id,
    code: row.code,
    nameEn: row.name,
    nameSi: row.name_si,
    villageEn: row.village,
    villageSi: row.village_si,
    districtEn: row.district,
    districtSi: row.district_si,
    postalCode: row.postalCode,
    status: row.availability,
});

export const list = async (): Promise<TempleRow[]> => {
    const {rows} = await pool.query<TempleRow>(
        `SELECT ${COLUMNS}
         FROM public."temples"
         ORDER BY "name" ASC`
    );
    return rows;
};

/** Case-insensitive lookup - the form may send lowercase, and users copy codes by hand. */
export const findByCode = async (code: string): Promise<TempleRow | undefined> => {
    const {rows} = await pool.query<TempleRow>(
        `SELECT ${COLUMNS}
         FROM public."temples"
         WHERE UPPER(code) = UPPER($1)`,
        [code]
    );
    return rows[0];
};