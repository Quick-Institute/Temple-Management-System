/**
 * Read-only queries behind the four dashboards (family, temple admin, co-admin, super admin).
 *
 * Every number is computed from the existing module tables; nothing here writes. "Today" and
 * "this month" are Sri Lankan calendar days, whatever time zone the server runs in.
 */
import pool from "../config/database.js";
import ApiError from "../utils/errors.js";
import * as Event from "../models/Event.js";
import {canViewEvent} from "./communicationAudience.js";
import {type CoAdminModule, normalisePermissions} from "../models/TempleRecord.js";

const ZONE = "Asia/Colombo";

/** Today in Sri Lanka as YYYY-MM-DD. */
export const today = (): string => new Intl.DateTimeFormat("en-CA", {timeZone: ZONE}).format(new Date());

const MONTH_START = `(date_trunc('month', now() AT TIME ZONE '${ZONE}') AT TIME ZONE '${ZONE}')`;

type Row = Record<string, any>;

const rows = async <T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T[]> =>
    (await pool.query<T>(sql, params)).rows;
const one = async <T extends Row = Row>(sql: string, params: unknown[] = []): Promise<T> =>
    (await rows<T>(sql, params))[0];

export type FeedItem = {
    id: string;
    kind: "booking" | "event" | "family" | "temple" | "user" | "notice";
    title: string;
    detail: string;
    at: string;
};

const latest = (items: FeedItem[], limit: number): FeedItem[] =>
    items.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, limit);

const iso = (value: Date | string): string => new Date(value).toISOString();
/** "2026-11-15" -> "15 Nov 2026". */
const longDate = (day: string): string => new Intl.DateTimeFormat("en-GB", {
    day: "2-digit", month: "short", year: "numeric", timeZone: "UTC",
}).format(new Date(`${day}T00:00:00Z`));
const danaName = (type: string): string => (type === "morning" ? "Morning Dana" : "Midday Dana");

const ownNotifications = async (userId: string): Promise<FeedItem[]> =>
    (await rows(
        `SELECT "id", "title", "message", "createdAt"
         FROM public.communication_notifications
         WHERE "recipientUserId" = $1
           AND "channel" = 'in_app'
         ORDER BY "createdAt" DESC
         LIMIT 5`,
        [userId]
    )).map((row) => ({id: row.id, kind: "notice", title: row.title, detail: row.message, at: iso(row.createdAt)}));

/* -------------------------------- family -------------------------------- */

export const familyDashboard = async (userId: string, email: string) => {
    const account = await one(
        `SELECT "temple_id" AS temple_id, "village" AS village
         FROM public.users
         WHERE "id" = $1::uuid`,
        [userId]
    );
    const family = await one(
        `SELECT "id", "templeId", "village"
         FROM public.families
         WHERE LOWER(BTRIM("email")) = LOWER($1)
         LIMIT 1`,
        [email]
    );
    const templeId: string | null = family?.templeId ?? account?.temple_id ?? null;
    const day = today();

    const temple = templeId
        ? await one(`SELECT "name", "village", "district"
                     FROM public."temples"
                     WHERE "id" = $1`, [templeId])
        : undefined;

    const bookings = family
        ? await rows(
            `SELECT b."id",
                    b."bookingDate"::text AS "date",
                    b."danaType" AS "type",
                    b."status",
                    b."createdAt",
                    b."updatedAt",
                    t."name"              AS "templeName",
                    s."startTime",
                    s."endTime"
             FROM public.dana_bookings b
                      JOIN public."temples" t ON t."id" = b."templeId"
                      LEFT JOIN public.dana_slot_settings s
                                ON s."templeId" = b."templeId" AND s."slotDate" = b."bookingDate"
                                    AND s."danaType" = b."danaType"
             WHERE b."familyId" = $1
             ORDER BY b."bookingDate", b."danaType" DESC`,
            [family.id]
        )
        : [];

    const upcoming = bookings.filter((b) => b.date >= day && ["Pending", "Approved"].includes(b.status));
    const weekEnd = new Date(Date.parse(`${day}T00:00:00Z`) + 7 * 86_400_000).toISOString().slice(0, 10);

    const members = family
        ? (await one(`SELECT COUNT(*)::int AS n
                      FROM public.family_members
                      WHERE "familyId" = $1`, [family.id])).n
        : 0;

    /* The same audience rule the Activities page applies, so a card never shows a hidden event. */
    const village = account?.village ?? family?.village ?? null;
    const events = templeId
        ? (await Event.listByTemple(templeId))
            .filter((event) => canViewEvent(event, "family", userId, village))
            .filter((event) => (event.endAt ?? event.startAt).getTime() >= Date.now()
                || new Intl.DateTimeFormat("en-CA", {timeZone: ZONE}).format(event.startAt) === day)
            .sort((a, b) => a.startAt.getTime() - b.startAt.getTime())
        : [];
    const monthOf = (date: Date) => new Intl.DateTimeFormat("en-CA", {timeZone: ZONE}).format(date).slice(0, 7);

    const activity: FeedItem[] = bookings.map((b) => ({
        id: `booking-${b.id}`,
        kind: "booking",
        title: b.status === "Pending"
            ? "Your dana booking request has been received."
            : `Your dana booking is now ${String(b.status).toLowerCase()}.`,
        detail: `${longDate(b.date)} · ${danaName(b.type)} · ${b.templeName}`,
        at: iso(b.status === "Pending" ? b.createdAt : b.updatedAt),
    }));

    return {
        temple: temple ? {
            name: temple.name,
            location: [temple.village, temple.district].filter(Boolean).join(", ")
        } : null,
        upcomingDanaCount: upcoming.filter((b) => b.date <= weekEnd).length,
        memberCount: members as number,
        eventsThisMonth: events.filter((event) => monthOf(event.startAt) === day.slice(0, 7)).length,
        nextBooking: upcoming[0]
            ? {
                date: upcoming[0].date,
                type: upcoming[0].type,
                status: upcoming[0].status,
                templeName: upcoming[0].templeName,
                startTime: upcoming[0].startTime,
                endTime: upcoming[0].endTime,
            }
            : null,
        events: events.slice(0, 2).map((event) => ({
            id: event.id,
            title: event.title,
            templeName: temple?.name ?? "",
            startAt: event.startAt,
            endAt: event.endAt,
        })),
        notifications: latest([...activity, ...(await ownNotifications(userId))], 3),
    };
};

/* ------------------------- temple admin / co-admin ------------------------ */

type TempleScope = { templeId: string; isOwner: boolean; can: (module: CoAdminModule) => boolean };

/**
 * The temple this caller administers. A requested id is only a request: it must be one the caller
 * owns (Temple Admin) or is an *active* Co-Administrator of.
 */
export const resolveDashboardTemple = async (
    userId: string,
    email: string,
    role: string,
    requested?: string
): Promise<TempleScope> => {
    /* A Temple Admin's canonical tenant is their assignment in public.users. Owner-email rows
       can be shared by older/demo records and must not choose a different dashboard tenant. */
    const accountTemple = role === "temple-admin"
        ? await one<{ templeId: string | null }>(
            `SELECT "temple_id" AS "templeId"
             FROM public.users
             WHERE "id" = $1::uuid
               AND LOWER("email") = LOWER($2)
               AND "role" = 'temple-admin'`,
            [userId, email]
        )
        : undefined;
    const assignments = await rows<{ templeId: string; isOwner: boolean; permissions: unknown }>(
        `SELECT o."templeId", TRUE AS "isOwner", NULL::jsonb AS "permissions"
         FROM public."temple_owners" o
         WHERE LOWER(o."email") = LOWER($1)
           AND $2 = 'temple-admin'
           AND o."templeId" = $3
         UNION ALL
         SELECT c."templeId", FALSE, c."permissions"
         FROM public."temple_co_admins" c
         WHERE LOWER(c."email") = LOWER($1)
           AND c."status" = 'Active'
           AND $2 <> 'temple-admin'`,
        [email, role, accountTemple?.templeId ?? null]
    );
    const match = requested ? assignments.find((a) => a.templeId === requested) : assignments[0];
    if (!match) {
        throw new ApiError(403, "Your account is not an administrator of this temple.", {code: "TEMPLE_ACCESS_DENIED"});
    }

    const permissions = normalisePermissions(match.permissions);
    /* An appointment made before the permission matrix existed stores no grants; it keeps view access. */
    const open = match.isOwner || Object.keys(permissions).length === 0;
    return {templeId: match.templeId, isOwner: match.isOwner, can: (module) => open || Boolean(permissions[module])};
};

/** Donations carry no temple yet; a per-temple total is only shown once a temple_id column exists. */
const templeDonations = async (templeId: string): Promise<{ total: number; month: number } | null> => {
    const column = await one(
        `SELECT 1
         FROM information_schema.columns
         WHERE table_schema = 'public'
           AND table_name = 'donations'
           AND column_name = 'temple_id'`
    );
    if (!column) return null;
    return one<{ total: number; month: number }>(
        `SELECT COALESCE(SUM(amount), 0)::float                                             AS total,
                COALESCE(SUM(amount) FILTER (WHERE created_at >= ${MONTH_START}), 0)::float AS month
         FROM public.donations
         WHERE temple_id = $1
           AND LOWER(status) IN ('completed', 'success', 'paid')`,
        [templeId]
    );
};

const publicTableExists = async (table: "dana_bookings" | "dana_slot_settings"): Promise<boolean> => {
    const result = await one<{ exists: boolean }>(
        `SELECT to_regclass($1) IS NOT NULL AS exists`,
        [`public.${table}`]
    );
    return result.exists;
};

const todaysSchedule = async (
    scope: TempleScope,
    day: string,
    danaStorage: { bookings: boolean; slots: boolean }
) => {
    /* Dana: every open session today, plus any session that already has bookings. */
    const dana = scope.can("dana") && danaStorage.bookings && danaStorage.slots
        ? await rows(
            `WITH booked AS (SELECT "danaType", COUNT(*)::int AS n, SUM(participants)::int AS people
                             FROM public.dana_bookings
                             WHERE "templeId" = $1
                               AND "bookingDate" = $2::date
                               AND status IN ('Pending', 'Approved', 'Completed')
                             GROUP BY "danaType"),
                  slots AS (SELECT "danaType", "startTime", "status", "note"
                            FROM public.dana_slot_settings
                            WHERE "templeId" = $1
                              AND "slotDate" = $2::date
                              AND "deletedAt" IS NULL)
             SELECT COALESCE(s."danaType", b."danaType") AS "type",
                    s."startTime",
                    s."note",
                    COALESCE(b.n, 0)                     AS "bookings",
                    COALESCE(b.people, 0)                AS "people"
             FROM slots s
                      FULL OUTER JOIN booked b ON b."danaType" = s."danaType"
             WHERE s."status" = 'Open'
                OR b.n > 0`,
            [scope.templeId, day]
        )
        : [];

    /* Events: anything whose start-to-end span touches today, so multi-day programmes appear too. */
    const events = scope.can("events")
        ? await rows(
            `SELECT "id",
                    "title",
                    "venue",
                    "startAt",
                    ("startAt" AT TIME ZONE '${ZONE}')::date < $2::date  AS "startedEarlier",
                    to_char("startAt" AT TIME ZONE '${ZONE}', 'HH24:MI') AS "startTime"
             FROM public.communication_events
             WHERE "templeId" = $1
               AND "status" IN ('approved', 'scheduled', 'published', 'completed')
               AND ("startAt" AT TIME ZONE '${ZONE}')::date <= $2::date
               AND (COALESCE("endAt" - interval '1 second', "startAt") AT TIME ZONE '${ZONE}')::date >= $2::date`,
            [scope.templeId, day]
        )
        : [];

    return [
        ...dana.map((row) => ({
            id: `dana-${row.type}`,
            kind: "dana" as const,
            type: row.type as string,
            /* A booking whose slot was removed still happens; it just has no configured time. */
            time: (row.startTime ?? null) as string | null,
            title: danaName(row.type),
            location: row.note || (row.people ? `${row.people} participants` : "Dana session"),
            bookings: row.bookings as number,
        })),
        ...events.map((row) => ({
            id: `event-${row.id}`,
            kind: "event" as const,
            type: "event",
            time: (row.startedEarlier ? "00:00" : row.startTime) as string | null,
            title: row.title as string,
            location: (row.venue || "Venue not set") as string,
            bookings: 0,
        })),
    ].sort((a, b) => (a.time ?? "99:99").localeCompare(b.time ?? "99:99"));
};

export const templeDashboard = async (userId: string, scope: TempleScope) => {
    const {templeId, can} = scope;
    const day = today();
    const danaStorage = {
        bookings: await publicTableExists("dana_bookings"),
        slots: await publicTableExists("dana_slot_settings"),
    };

    const temple = await one(
        `SELECT "name",
                "village",
                "district",
                "registrationId",
                "code",
                "status",
                "chiefIncumbent",
                "phone"
         FROM public."temples"
         WHERE "id" = $1`,
        [templeId]
    );

    const families = can("families")
        ? await one(
            `SELECT COUNT(*)::int                                              AS total,
                    COUNT(*) FILTER (WHERE "createdAt" >= ${MONTH_START})::int AS month
             FROM public.families
             WHERE "templeId" = $1
               AND LOWER("status") = 'active'`,
            [templeId]
        )
        : null;

    const dana = can("dana") && danaStorage.bookings
        ? await one(
            `SELECT COUNT(*)::int                                              AS total,
                    COUNT(*) FILTER (WHERE "createdAt" >= ${MONTH_START})::int AS month
             FROM public.dana_bookings
             WHERE "templeId" = $1
               AND status NOT IN ('Cancelled', 'Rejected')`,
            [templeId]
        )
        : null;

    const events = can("events")
        ? await one(
            `SELECT COUNT(*)::int                                                      AS total,
                    COUNT(*) FILTER (WHERE "startAt" < now() + interval '7 days')::int AS week
             FROM public.communication_events
             WHERE "templeId" = $1
               AND "status" = 'published'
               AND COALESCE("endAt", "startAt") >= now()`,
            [templeId]
        )
        : null;

    const bookings = can("dana") && danaStorage.bookings
        ? await rows(
            `SELECT b."id",
                    b."bookingDate"::text                                AS "date",
                    b."danaType"                                         AS "type",
                    b."status",
                    b."createdAt",
                    b."bookingSource"                                    AS "source",
                    COALESCE(b."familyName", f."name", 'Unknown Family') AS "family",
                    ${danaStorage.slots ? 's."startTime"' : 'NULL::time AS "startTime"'}
             FROM public.dana_bookings b
                      LEFT JOIN public.families f ON f."id" = b."familyId"
                 ${danaStorage.slots ? `LEFT JOIN public.dana_slot_settings s
                                ON s."templeId" = b."templeId" AND s."slotDate" = b."bookingDate"
                                    AND s."danaType" = b."danaType"` : ""}
             WHERE b."templeId" = $1
             ORDER BY b."createdAt" DESC
             LIMIT 4`,
            [templeId]
        )
        : [];

    const feed: FeedItem[] = bookings
        .filter((b) => b.source === "family")
        .map((b) => ({
            id: `booking-${b.id}`,
            kind: "booking",
            title: "New dana booking request received.",
            detail: `${b.family} · ${longDate(b.date)} · ${danaName(b.type)}`,
            at: iso(b.createdAt),
        }));
    if (can("families")) {
        for (const row of await rows(
            `SELECT "id", "name", "createdAt"::timestamptz AS "at"
             FROM public.families
             WHERE "templeId" = $1
             ORDER BY "createdAt" DESC
             LIMIT 4`,
            [templeId]
        )) feed.push({
            id: `family-${row.id}`,
            kind: "family",
            title: "New family registered.",
            detail: row.name,
            at: iso(row.at)
        });
    }
    if (can("events")) {
        for (const row of await rows(
            `SELECT "id", "title", "publishedAt"
             FROM public.communication_events
             WHERE "templeId" = $1
               AND "publishedAt" IS NOT NULL
             ORDER BY "publishedAt" DESC
             LIMIT 4`,
            [templeId]
        )) feed.push({
            id: `event-${row.id}`,
            kind: "event",
            title: `New event added: ${row.title}.`,
            detail: temple.name,
            at: iso(row.publishedAt)
        });
    }

    return {
        temple: {
            name: temple.name,
            location: [temple.village, temple.district].filter(Boolean).join(", "),
            registrationId: temple.registrationId || temple.code,
            status: temple.status,
            chiefIncumbent: temple.chiefIncumbent,
            contact: temple.phone,
        },
        summary: {
            families,
            dana,
            donations: can("donations") ? await templeDonations(templeId) : null,
            events,
        },
        schedule: await todaysSchedule(scope, day, danaStorage),
        bookings: bookings.map(({id, date, family, type, startTime, status}) => ({
            id,
            date,
            family,
            type,
            startTime,
            status
        })),
        notifications: latest([...feed, ...(await ownNotifications(userId))], 4),
    };
};

/* ------------------------------- super admin ------------------------------ */

/** The temple record's status folded into the four the dashboard shows (FR-06). */
const STATUS_GROUP = `CASE
    WHEN "status" IN ('Pending approval', 'Changes requested') THEN 'Pending'
    WHEN "status" = 'Rejected' THEN 'Rejected'
    WHEN "status" = 'Suspended' THEN 'Suspended'
    ELSE 'Approved' END`;

const donorTotals = async (): Promise<{ total: number; month: number }> => {
    const table = await one(`SELECT to_regclass('public.donations') AS name`);
    if (!table.name) return {total: 0, month: 0};
    /* A donor is one phone number, or one name when no phone was given; counted from their first gift. */
    return one<{ total: number; month: number }>(
        `SELECT COUNT(*)::int                                        AS total,
                COUNT(*) FILTER (WHERE first >= ${MONTH_START})::int AS month
         FROM (SELECT MIN(created_at) AS first
               FROM public.donations
               GROUP BY COALESCE(NULLIF(donor_phone, ''), LOWER(donor_name))) donors`
    );
};

export const superAdminDashboard = async () => {
    const counted = (table: string, created: string, where = "TRUE") =>
        one<{ total: number; month: number }>(
            `SELECT COUNT(*)::int AS total, COUNT(*) FILTER (WHERE ${created} >= ${MONTH_START})::int AS month
             FROM ${table}
             WHERE ${where}`
        );

    const [temples, users, donors, programmes, workflow, trends, roles, registrations, activities] = await Promise.all([
        counted(`public."temples"`, `"createdAt"`),
        counted(`public.users`, `"created_at"`),
        donorTotals(),
        counted(`public.communication_events`, `"createdAt"`, `"status" IN ('published', 'completed')`),
        rows<{ label: string; n: number }>(
            `SELECT ${STATUS_GROUP} AS label, COUNT(*)::int AS n
             FROM public."temples"
             GROUP BY 1`
        ),
        rows<{ month: string; registered: number; approved: number }>(
            `WITH months AS (SELECT generate_series(
                                            date_trunc('month', $1::date) - interval '11 months',
                                            date_trunc('month', $1::date), interval '1 month')::date AS m),
                  t AS (SELECT COALESCE("submittedOn", "createdAt"::date)                                  AS registered,
                               COALESCE("approvedOn",
                                        CASE WHEN ${STATUS_GROUP} = 'Approved' THEN "createdAt"::date END) AS approved
                        FROM public."temples")
             SELECT to_char(m, 'Mon YYYY')                                                    AS month,
                    (SELECT COUNT(*)::int FROM t WHERE date_trunc('month', t.registered) = m) AS registered,
                    (SELECT COUNT(*)::int FROM t WHERE date_trunc('month', t.approved) = m)   AS approved
             FROM months
             ORDER BY m`,
            [today()]
        ),
        one<{ family: number; admin: number; coadmin: number; other: number }>(
            `WITH u AS (SELECT CASE
                                   WHEN role = 'family-user' THEN 'family'
                                   WHEN role = 'temple-admin' THEN 'admin'
                                   WHEN EXISTS (SELECT 1
                                                FROM public."temple_co_admins" c
                                                WHERE LOWER(c."email") = LOWER(users.email)
                                                  AND c."status" = 'Active')
                                       THEN 'coadmin'
                                   ELSE 'other' END AS kind
                        FROM public.users)
             SELECT COUNT(*) FILTER (WHERE kind = 'family')::int  AS family,
                    COUNT(*) FILTER (WHERE kind = 'admin')::int   AS admin,
                    COUNT(*) FILTER (WHERE kind = 'coadmin')::int AS coadmin,
                    COUNT(*) FILTER (WHERE kind = 'other')::int   AS other
             FROM u`
        ),
        rows(
            `SELECT "id",
                    "name"                                           AS temple,
                    "district"                                       AS location,
                    ${STATUS_GROUP}                                  AS status,
                    COALESCE("submittedOn", "createdAt"::date)::text AS date
             FROM public."temples"
             ORDER BY COALESCE("submittedOn", "createdAt"::date) DESC, "createdAt" DESC
             LIMIT 5`
        ),
        /* Platform events only: no household records on the platform dashboard (§14.4). */
        rows<{ id: string; kind: FeedItem["kind"]; title: string; detail: string; at: Date }>(
            `(SELECT "id"::text, 'temple' AS kind, 'New temple registration received.' AS title,
                     "name" AS detail, "createdAt"::timestamptz AS at
              FROM public."temples" ORDER BY "createdAt" DESC LIMIT 5)
             UNION ALL
             (SELECT "id"::text, 'user', 'New user registered.', "name", "created_at"::timestamptz
              FROM public.users ORDER BY "created_at" DESC LIMIT 5)
             UNION ALL
             (SELECT "id"::text, 'notice', 'Temple record: ' || "action", "targetName", "timestamp"::timestamptz
              FROM public.audit_logs
              WHERE "targetType" ILIKE '%temple%' AND "action" NOT ILIKE '%view%'
              ORDER BY "timestamp" DESC LIMIT 5)`
        ),
    ]);

    const count = (label: string) => workflow.find((row) => row.label === label)?.n ?? 0;

    return {
        summary: {temples, users, donors, programmes},
        workflow: {
            pending: count("Pending"),
            approved: count("Approved"),
            rejected: count("Rejected"),
            suspended: count("Suspended"),
        },
        trends,
        roles,
        registrations,
        activities: latest(activities.map((row) => ({...row, id: `${row.kind}-${row.id}`, at: iso(row.at)})), 5),
    };
};