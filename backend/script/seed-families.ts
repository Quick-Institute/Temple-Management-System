import "dotenv/config";
import pool from "../src/config/database.js";

/*
 * Dayaka families for the demo temple.
 *   npm run seed:families
 *
 * The Family Members screen reads `GET /api/families`, so an empty `families` table means an empty
 * screen no matter how many temples or accounts the seed created. This fills the register for
 * Sri Sambodhi Maha Viharaya (SMB-VIH-0042) with ten households and their members.
 *
 * Safe to run repeatedly: each family has a fixed id and the insert updates rather than duplicating.
 */

type Member = { fullName: string; relationship: string; age: number; gender: "Male" | "Female" };

type Family = {
    code: string;
    firstName: string;
    lastName: string;
    nic: string;
    phone: string;
    email: string | null;
    address: string;
    village: string;
    district: string;
    postalCode: string;
    ward: "temple-road" | "north-ward" | "south-ward";
    status: "Active" | "Inactive";
    certificate: string | null;
    members: Member[];
};

const FAMILIES: Family[] = [
    {
        code: "FAM-2026-0001", firstName: "Nimal", lastName: "Perera", nic: "198212304567",
        phone: "0771234501", email: "nimal.perera@example.lk", address: "42 Temple Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "temple-road", status: "Active", certificate: "CERT-0001",
        members: [
            {fullName: "Sandya Perera", relationship: "Spouse", age: 39, gender: "Female"},
            {fullName: "Tharindu Perera", relationship: "Son", age: 14, gender: "Male"},
            {fullName: "Dilini Perera", relationship: "Daughter", age: 10, gender: "Female"},
        ],
    },
    {
        code: "FAM-2026-0002", firstName: "Saman", lastName: "Jayasundara", nic: "197804512398",
        phone: "0715563322", email: "saman.j@example.lk", address: "18 Temple Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "temple-road", status: "Active", certificate: "CERT-0002",
        members: [
            {fullName: "Malani Jayasundara", relationship: "Spouse", age: 44, gender: "Female"},
            {fullName: "Kasun Jayasundara", relationship: "Son", age: 19, gender: "Male"},
        ],
    },
    {
        code: "FAM-2026-0003", firstName: "Chaminda", lastName: "Fernando", nic: "199003387654",
        phone: "0762218844", email: "chaminda.f@example.lk", address: "77 Station Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "north-ward", status: "Active", certificate: "CERT-0003",
        members: [
            {fullName: "Nadeeka Fernando", relationship: "Spouse", age: 33, gender: "Female"},
            {fullName: "Senuli Fernando", relationship: "Daughter", age: 6, gender: "Female"},
        ],
    },
    {
        code: "FAM-2026-0004", firstName: "Anoma", lastName: "Silva", nic: "198555678912",
        phone: "0812263310", email: "anoma.silva@example.lk", address: "5 Bodhi Lane", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "south-ward", status: "Active", certificate: "CERT-0004",
        members: [
            {fullName: "Ruwan Silva", relationship: "Spouse", age: 42, gender: "Male"},
            {fullName: "Hiruni Silva", relationship: "Daughter", age: 16, gender: "Female"},
            {fullName: "Ashan Silva", relationship: "Son", age: 12, gender: "Male"},
        ],
    },
    {
        code: "FAM-2026-0005", firstName: "Kumara", lastName: "Wijesuriya", nic: "198712349876",
        phone: "0779082214", email: "kumara.w@example.lk", address: "112 Main Street", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "north-ward", status: "Active", certificate: "CERT-0005",
        members: [
            {fullName: "Iresha Wijesuriya", relationship: "Spouse", age: 34, gender: "Female"},
            {fullName: "Kevin Wijesuriya", relationship: "Son", age: 8, gender: "Male"},
        ],
    },
    {
        code: "FAM-2026-0006", firstName: "Priyanka", lastName: "Rathnayake", nic: "199126784512",
        phone: "0712247781", email: "priyanka.r@example.lk", address: "9 Lake View", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "south-ward", status: "Active", certificate: null,
        members: [
            {fullName: "Sunil Rathnayake", relationship: "Spouse", age: 36, gender: "Male"},
        ],
    },
    {
        code: "FAM-2026-0007", firstName: "Wasantha", lastName: "Kumara", nic: "197615893214",
        phone: "0771234599", email: null, address: "63 Market Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "temple-road", status: "Active", certificate: "CERT-0007",
        members: [
            {fullName: "Chandrika Kumara", relationship: "Spouse", age: 45, gender: "Female"},
            {fullName: "Piumi Kumara", relationship: "Daughter", age: 21, gender: "Female"},
            {fullName: "Lahiru Kumara", relationship: "Son", age: 17, gender: "Male"},
        ],
    },
    {
        code: "FAM-2026-0008", firstName: "Dilhani", lastName: "Weerasinghe", nic: "199250341278",
        phone: "0758891234", email: "dilhani.w@example.lk", address: "24 Pansala Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "north-ward", status: "Active", certificate: null,
        members: [
            {fullName: "Roshan Weerasinghe", relationship: "Spouse", age: 31, gender: "Male"},
            {fullName: "Sethmi Weerasinghe", relationship: "Daughter", age: 4, gender: "Female"},
        ],
    },
    {
        code: "FAM-2026-0009", firstName: "Gamini", lastName: "Bandara", nic: "196903412567",
        phone: "0714459933", email: null, address: "7 Old Ferry Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "south-ward", status: "Inactive", certificate: "CERT-0009",
        members: [
            {fullName: "Sudharma Bandara", relationship: "Spouse", age: 52, gender: "Female"},
        ],
    },
    {
        code: "FAM-2026-0010", firstName: "Thilini", lastName: "Amarasinghe", nic: "199377812345",
        phone: "0773312880", email: "thilini.a@example.lk", address: "150 Colombo Road", village: "Kadolkele",
        district: "Gampaha", postalCode: "11500", ward: "temple-road", status: "Active", certificate: "CERT-0010",
        members: [
            {fullName: "Dinesh Amarasinghe", relationship: "Spouse", age: 35, gender: "Male"},
            {fullName: "Thenuka Amarasinghe", relationship: "Son", age: 7, gender: "Male"},
            {fullName: "Nethmi Amarasinghe", relationship: "Daughter", age: 3, gender: "Female"},
        ],
    },
];

const TEMPLE_CODE = "SMB-VIH-0042";

const run = async () => {
    const temple = await pool.query<{ id: string; name: string }>(`SELECT id, name
                                                                   FROM temples
                                                                   WHERE code = $1`, [
        TEMPLE_CODE,
    ]);
    const templeRow = temple.rows[0];
    if (!templeRow) {
        console.error(`Temple ${TEMPLE_CODE} is not in the database. Run "npm run seed" first.`);
        process.exitCode = 1;
        return;
    }

    let familyCount = 0;
    let memberCount = 0;

    for (const family of FAMILIES) {
        const id = family.code.toLowerCase(); // fam-2026-0001

        await pool.query(
            `INSERT INTO families ("id", "familyCode", "templeId", "firstName", "lastName", "name", "nic", "email",
                                   "phone",
                                   "address", "village", "district", "postalCode", "ward", "status", "enrollmentMode",
                                   "enrollmentType", "certificateNumber", "createdAt", "updatedAt")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9,
                     $10, $11, $12, $13, $14, $15, 'Admin-Assisted Clergy Registration',
                     'manual', $16, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
             ON CONFLICT ("id") DO UPDATE SET "firstName"         = EXCLUDED."firstName",
                                              "lastName"          = EXCLUDED."lastName",
                                              "name"              = EXCLUDED."name",
                                              "nic"               = EXCLUDED."nic",
                                              "email"             = EXCLUDED."email",
                                              "phone"             = EXCLUDED."phone",
                                              "address"           = EXCLUDED."address",
                                              "village"           = EXCLUDED."village",
                                              "district"          = EXCLUDED."district",
                                              "postalCode"        = EXCLUDED."postalCode",
                                              "ward"              = EXCLUDED."ward",
                                              "status"            = EXCLUDED."status",
                                              "certificateNumber" = EXCLUDED."certificateNumber",
                                              "templeId"          = EXCLUDED."templeId",
                                              "updatedAt"         = CURRENT_TIMESTAMP`,
            [
                id,
                family.code,
                templeRow.id,
                family.firstName,
                family.lastName,
                `${family.firstName} ${family.lastName}`,
                family.nic,
                family.email,
                family.phone,
                family.address,
                family.village,
                family.district,
                family.postalCode,
                family.ward,
                family.status,
                family.certificate,
            ]
        );
        familyCount += 1;

        /* Members are replaced wholesale, so running the seed twice does not double a household. */
        await pool.query(`DELETE
                          FROM family_members
                          WHERE "familyId" = $1`, [id]);
        let index = 0;
        for (const member of family.members) {
            index += 1;
            await pool.query(
                `INSERT INTO family_members ("id", "familyId", "fullName", "relationship", "age", "gender", "createdAt",
                                             "updatedAt")
                 VALUES ($1, $2, $3, $4, $5, $6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)`,
                [`${id}-m${index}`, id, member.fullName, member.relationship, member.age, member.gender]
            );
            memberCount += 1;
        }
    }

    const totals = await pool.query<{ families: number; members: number }>(
        `SELECT (SELECT COUNT(*)::int FROM families)       AS families,
                (SELECT COUNT(*)::int FROM family_members) AS members`
    );

    console.log(`Done. ${familyCount} families and ${memberCount} members seeded for ${templeRow.name}.`);
    console.log(`Now in the database: ${totals.rows[0].families} families, ${totals.rows[0].members} members.`);
    console.log(`Check: GET /api/families?templeCode=${TEMPLE_CODE}`);
};

run()
    .catch((error) => {
        console.error("Seeding families failed:", (error as Error).message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());