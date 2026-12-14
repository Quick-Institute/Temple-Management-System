import "dotenv/config";
import pool from "../src/config/database.js";

/*
 * Audit trail seed.
 *   npm run seed:audit
 *
 * Why it exists: `audit_logs` is written by the application as things happen (a user created, a
 * household registered, a transfer approved), so a freshly seeded database has an empty table and
 * the Audit Logs screen has nothing to display until somebody uses the system. This writes the
 * ledger a working temple would already have, so the screen shows its filters, stats, detail panel
 * and CSV export with real rows on the first day.
 *
 * Every row carries a fixed id and audit code, so running it twice updates the same ledger rather
 * than appending a second copy. Real actions keep being appended next to these.
 */

const TEMPLE_CODE = "SMB-VIH-0042";

type Seed = {
    /** 01…, so the audit code is stable and the rows sort predictably. */
    key: string;
    /** Days before today. 0 = earlier today. */
    daysAgo: number;
    hour: number;
    minute: number;
    adminName: string;
    adminRole: string;
    targetType: "User" | "Family" | "Transfer" | "Role";
    targetName: string;
    targetId: string;
    action: "Created" | "Updated" | "Deleted" | "Deactivated" | "Reactivated" | "Transferred" | "RoleChanged";
    reason: string;
    statusBadge: string;
};

const ADMINS = {
    templeAdmin: {name: "Kamburugamuwa Dhammika Thero", role: "Temple Admin"},
    coAdmin: {name: "Anoma Silva", role: "Co-Administrator"},
    secretary: {name: "Sunil Fernando", role: "Secretary"},
    platform: {name: "System Administrator", role: "Super Administrator"},
};

const ENTRIES: Seed[] = [
    {
        key: "01",
        daysAgo: 0,
        hour: 9,
        minute: 12,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Family",
        targetName: "Thilini Amarasinghe",
        targetId: "FAM-2026-0010",
        action: "Created",
        reason: "Household registered at the temple office from the Dana register.",
        statusBadge: "active",
    },
    {
        key: "02", daysAgo: 0, hour: 8, minute: 40, adminName: ADMINS.secretary.name, adminRole: ADMINS.secretary.role,
        targetType: "User", targetName: "Wasantha Kumara", targetId: "USR-7F2C41A9", action: "Updated",
        reason: "Mobile number corrected after the member's request.", statusBadge: "active",
    },
    {
        key: "03",
        daysAgo: 1,
        hour: 17,
        minute: 5,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Role",
        targetName: "Nimal Perera",
        targetId: "USR-1B9E7D54",
        action: "RoleChanged",
        reason: "Appointed as Dayaka Sabhawa Treasurer for the coming year.",
        statusBadge: "active",
    },
    {
        key: "04", daysAgo: 1, hour: 15, minute: 27, adminName: ADMINS.coAdmin.name, adminRole: ADMINS.coAdmin.role,
        targetType: "Family", targetName: "Gamini Bandara", targetId: "FAM-2026-0009", action: "Deactivated",
        reason: "Household moved out of the parish; record kept for the Dana history.", statusBadge: "deactivated",
    },
    {
        key: "05",
        daysAgo: 2,
        hour: 11,
        minute: 48,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Transfer",
        targetName: "Kumara Wijesuriya",
        targetId: "TR-1041",
        action: "Transferred",
        reason: "Approved the move from Sri Wijayarama Purana Viharaya to this temple.",
        statusBadge: "active",
    },
    {
        key: "06", daysAgo: 2, hour: 10, minute: 15, adminName: ADMINS.secretary.name, adminRole: ADMINS.secretary.role,
        targetType: "Family", targetName: "Saman Jayasundara", targetId: "FAM-2026-0002", action: "Updated",
        reason: "Two dependants added to the household register.", statusBadge: "active",
    },
    {
        key: "07", daysAgo: 3, hour: 16, minute: 33, adminName: ADMINS.coAdmin.name, adminRole: ADMINS.coAdmin.role,
        targetType: "User", targetName: "Dilhani Weerasinghe", targetId: "USR-8C30BE12", action: "Created",
        reason: "Dana committee member account issued for the monthly almsgiving.", statusBadge: "active",
    },
    {
        key: "08",
        daysAgo: 3,
        hour: 9,
        minute: 2,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Role",
        targetName: "Anoma Silva",
        targetId: "USR-2D5A6F80",
        action: "RoleChanged",
        reason: "Co-Administrator permissions narrowed to Families and Dana.",
        statusBadge: "active",
    },
    {
        key: "09", daysAgo: 4, hour: 14, minute: 21, adminName: ADMINS.platform.name, adminRole: ADMINS.platform.role,
        targetType: "User", targetName: "Kamburugamuwa Dhammika Thero", targetId: "USR-44F1C7E3", action: "Reactivated",
        reason: "Temple registration approved; the administrator account was restored.", statusBadge: "active",
    },
    {
        key: "10", daysAgo: 5, hour: 12, minute: 58, adminName: ADMINS.secretary.name, adminRole: ADMINS.secretary.role,
        targetType: "Family", targetName: "Priyanka Rathnayake", targetId: "FAM-2026-0006", action: "Updated",
        reason: "Address corrected after the household moved within the same ward.", statusBadge: "active",
    },
    {
        key: "11",
        daysAgo: 6,
        hour: 18,
        minute: 4,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Transfer",
        targetName: "Chaminda Fernando",
        targetId: "TR-1038",
        action: "Transferred",
        reason: "Rejected the transfer request: the family still attends Dana here.",
        statusBadge: "active",
    },
    {
        key: "12", daysAgo: 7, hour: 8, minute: 30, adminName: ADMINS.coAdmin.name, adminRole: ADMINS.coAdmin.role,
        targetType: "User", targetName: "Tharindu Perera", targetId: "USR-9A0D3B61", action: "Deactivated",
        reason: "Committee member stepped down at the end of the term.", statusBadge: "deactivated",
    },
    {
        key: "13",
        daysAgo: 9,
        hour: 15,
        minute: 44,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Family",
        targetName: "Kumara Wijesuriya",
        targetId: "FAM-2026-0005",
        action: "Created",
        reason: "Household transferred in and registered with the QR pass.",
        statusBadge: "active",
    },
    {
        key: "14", daysAgo: 11, hour: 10, minute: 9, adminName: ADMINS.secretary.name, adminRole: ADMINS.secretary.role,
        targetType: "User", targetName: "Iresha Wijesuriya", targetId: "USR-6E8B2C07", action: "Created",
        reason: "Committee member account created for event coordination.", statusBadge: "active",
    },
    {
        key: "15", daysAgo: 13, hour: 13, minute: 26, adminName: ADMINS.platform.name, adminRole: ADMINS.platform.role,
        targetType: "Role", targetName: "Dinesh Amarasinghe", targetId: "USR-0C4F9A28", action: "RoleChanged",
        reason: "Dana booking approval rights granted for the Vesak programme.", statusBadge: "active",
    },
    {
        key: "16",
        daysAgo: 15,
        hour: 9,
        minute: 55,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Family",
        targetName: "Gamini Bandara",
        targetId: "FAM-2026-0009",
        action: "Updated",
        reason: "Certificates reissued after the household register was printed.",
        statusBadge: "active",
    },
    {
        key: "17", daysAgo: 18, hour: 16, minute: 12, adminName: ADMINS.coAdmin.name, adminRole: ADMINS.coAdmin.role,
        targetType: "User", targetName: "Nadeeka Fernando", targetId: "USR-3F7D5E90", action: "Deleted",
        reason: "Duplicate account removed; the retained account holds the full history.", statusBadge: "deactivated",
    },
    {
        key: "18",
        daysAgo: 21,
        hour: 11,
        minute: 37,
        adminName: ADMINS.templeAdmin.name,
        adminRole: ADMINS.templeAdmin.role,
        targetType: "Family",
        targetName: "Anoma Silva",
        targetId: "FAM-2026-0004",
        action: "Created",
        reason: "Household registered during the Poson almsgiving drive.",
        statusBadge: "active",
    },
];

const run = async () => {
    const temple = await pool.query<{ id: string; name: string }>(
        `SELECT id, name
         FROM temples
         WHERE code = $1`,
        [TEMPLE_CODE]
    );
    const templeRow = temple.rows[0];
    if (!templeRow) {
        console.error(`Temple ${TEMPLE_CODE} is not in the database. Run "npm run seed" first.`);
        process.exitCode = 1;
        return;
    }

    const pad = (value: number) => String(value).padStart(2, "0");

    for (const entry of ENTRIES) {
        const stamp = new Date();
        stamp.setDate(stamp.getDate() - entry.daysAgo);
        stamp.setHours(entry.hour, entry.minute, 0, 0);
        const at = `${stamp.getFullYear()}-${pad(stamp.getMonth() + 1)}-${pad(stamp.getDate())} ${pad(entry.hour)}:${pad(entry.minute)}:00`;

        await pool.query(
            `INSERT INTO audit_logs ("id", "auditCode", "templeId", "adminName", "adminRole",
                                     "targetType", "targetName", "targetId", "action", "reason", "statusBadge",
                                     "timestamp")
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12)
             ON CONFLICT ("id") DO UPDATE SET "templeId"    = EXCLUDED."templeId",
                                              "adminName"   = EXCLUDED."adminName",
                                              "adminRole"   = EXCLUDED."adminRole",
                                              "targetType"  = EXCLUDED."targetType",
                                              "targetName"  = EXCLUDED."targetName",
                                              "targetId"    = EXCLUDED."targetId",
                                              "action"      = EXCLUDED."action",
                                              "reason"      = EXCLUDED."reason",
                                              "statusBadge" = EXCLUDED."statusBadge",
                                              "timestamp"   = EXCLUDED."timestamp"`,
            [
                `aud-seed-${entry.key}`,
                `AUD-2026-${entry.key}${pad(entry.daysAgo)}`,
                templeRow.id,
                entry.adminName,
                entry.adminRole,
                entry.targetType,
                entry.targetName,
                entry.targetId,
                entry.action,
                entry.reason,
                entry.statusBadge,
                at,
            ]
        );
    }

    const totals = await pool.query<{ n: number; temples: number }>(
        `SELECT COUNT(*)::int AS n, COUNT(DISTINCT "templeId")::int AS temples
         FROM audit_logs`
    );

    console.log(`Done. ${ENTRIES.length} audit entries seeded for ${templeRow.name}.`);
    console.log(`Audit log now holds ${totals.rows[0].n} entries across ${totals.rows[0].temples} temple(s).`);
    console.log(`Check: GET /api/audit-logs?templeCode=${TEMPLE_CODE}`);
};

run()
    .catch((error) => {
        console.error("Seeding audit logs failed:", (error as Error).message);
        process.exitCode = 1;
    })
    .finally(() => pool.end());