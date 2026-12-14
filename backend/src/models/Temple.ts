import pool from "../config/database.js";

/**
 * Everything that touches the `temples` table.
 * Seeded by `npm run seed` from the 15 temples the registration form offers.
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
    "id", "code", "name", "name_si", "village", "village_si",
    "district", "district_si", "postalCode", "status", "availability", "createdAt", "updatedAt"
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
         FROM temples
         ORDER BY "name" ASC`
    );
    return rows;
};

/** Case-insensitive lookup - the form may send lowercase, and users copy codes by hand. */
export const findByCode = async (code: string): Promise<TempleRow | undefined> => {
    const {rows} = await pool.query<TempleRow>(
        `SELECT ${COLUMNS}
         FROM temples
         WHERE UPPER(code) = UPPER($1)`,
        [code]
    );
    return rows[0];
};