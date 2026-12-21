import pool from "../config/database.js";

/**
 * Registration options read from the same temple catalogue used by registration.users.
 * Module temple records remain in public.temples; the two are linked by code where needed.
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

const COLUMNS = `
    id::text AS "id", code, name_en AS "name", name_si,
    village_en AS "village", village_si, district_en AS "district", district_si,
    postal_code AS "postalCode", status AS "availability", 'Active'::text AS "status",
    created_at AS "createdAt", updated_at AS "updatedAt"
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
         FROM registration.temples
         ORDER BY name_en ASC`
    );
    return rows;
};

/** Case-insensitive lookup - the form may send lowercase, and users copy codes by hand. */
export const findByCode = async (code: string): Promise<TempleRow | undefined> => {
    const {rows} = await pool.query<TempleRow>(
        `SELECT ${COLUMNS}
         FROM registration.temples
         WHERE UPPER(code) = UPPER($1)`,
        [code]
    );
    return rows[0];
};
