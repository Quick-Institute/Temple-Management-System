import pool from "../config/database.js";

/**
 * Everything that touches the `temples` table.
 * Seeded by `npm run seed` from the 15 temples the registration form offers.
 */
export type TempleRow = {
    id: string;
    code: string;
    name_en: string;
    name_si: string | null;
    village_en: string | null;
    village_si: string | null;
    district_en: string | null;
    district_si: string | null;
    postal_code: string | null;
    status: string;
    created_at: Date;
    updated_at: Date;
};

const COLUMNS = `
    id, code, name_en, name_si, village_en, village_si,
    district_en, district_si, postal_code, status, created_at, updated_at
`;

export const publicTemple = (row: TempleRow) => ({
    id: row.id,
    code: row.code,
    nameEn: row.name_en,
    nameSi: row.name_si,
    villageEn: row.village_en,
    villageSi: row.village_si,
    districtEn: row.district_en,
    districtSi: row.district_si,
    postalCode: row.postal_code,
    status: row.status,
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