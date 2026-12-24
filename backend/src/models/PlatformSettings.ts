import pool from "../config/database.js";
import {
    DEFAULT_PLATFORM_SETTINGS,
    normalisePlatformSettings,
    type PasswordPolicy,
    passwordPolicyOf,
    type PlatformSettings,
    type PlatformSettingsPatch,
} from "../utils/platformSettings.js";

/*
 * The one row that holds the deployment's settings.
 *
 * Read on paths that run constantly - the read rate limiter, every password check, every dispatch -
 * so the value is cached for a few seconds instead of costing a query per request. A save clears
 * the cache, which means the person who changed a setting sees it applied on their next request
 * rather than up to a minute later.
 *
 * A database created before this table existed answers "relation does not exist" (42P01). Reads
 * return the defaults rather than failing the screens behind them; writes say which command
 * creates the table, because silently accepting a save that stores nothing is worse than a refusal.
 */

const ROW_ID = "platform";
const CACHE_MS = 15_000;

let cache: { value: PlatformSettings; at: number } | null = null;

const missingTable = (error: unknown): boolean =>
    typeof error === "object" && error !== null && (error as { code?: string }).code === "42P01";

export type PlatformSettingsRecord = {
    settings: PlatformSettings;
    updatedAt: Date | null;
    updatedBy: string | null;
    /** True when the document came from the defaults because the table is missing. */
    usingDefaults: boolean;
};

/** The live settings. Cheap: a cached value for most calls. */
export const current = async (): Promise<PlatformSettings> => {
    const now = Date.now();
    if (cache && now - cache.at < CACHE_MS) return cache.value;

    try {
        const {rows} = await pool.query<{ settings: unknown }>(
            `SELECT "settings"
             FROM public.platform_settings
             WHERE "id" = $1`,
            [ROW_ID]
        );
        const value = normalisePlatformSettings(rows[0]?.settings);
        cache = {value, at: now};
        return value;
    } catch (error) {
        if (!missingTable(error)) throw error;
        cache = {value: DEFAULT_PLATFORM_SETTINGS, at: now};
        return DEFAULT_PLATFORM_SETTINGS;
    }
};

/** The record plus its provenance, for the page that shows who last touched it. */
export const read = async (): Promise<PlatformSettingsRecord> => {
    try {
        const {rows} = await pool.query<{ settings: unknown; updatedAt: Date; updatedBy: string | null }>(
            `SELECT "settings", "updatedAt", "updatedBy"
             FROM public.platform_settings
             WHERE "id" = $1`,
            [ROW_ID]
        );
        const row = rows[0];
        const settings = normalisePlatformSettings(row?.settings);
        cache = {value: settings, at: Date.now()};
        return {
            settings,
            updatedAt: row?.updatedAt ?? null,
            updatedBy: row?.updatedBy ?? null,
            usingDefaults: !row,
        };
    } catch (error) {
        if (!missingTable(error)) throw error;
        return {
            settings: DEFAULT_PLATFORM_SETTINGS,
            updatedAt: null,
            updatedBy: null,
            usingDefaults: true,
        };
    }
};

/** Merges a validated patch into the stored document and answers the result. */
export const save = async (
    patch: PlatformSettingsPatch,
    updatedBy: string | null,
): Promise<PlatformSettings> => {
    const existing = await current();
    const merged = normalisePlatformSettings({
        registration: {...existing.registration, ...(patch.registration ?? {})},
        limits: {...existing.limits, ...(patch.limits ?? {})},
        notifications: {...existing.notifications, ...(patch.notifications ?? {})},
        platform: {...existing.platform, ...(patch.platform ?? {})},
    });

    try {
        await pool.query(
            `INSERT INTO public.platform_settings ("id", "settings", "updatedAt", "updatedBy")
             VALUES ($1, $2::jsonb, NOW(), $3)
             ON CONFLICT ("id") DO UPDATE
                 SET "settings"  = EXCLUDED."settings",
                     "updatedAt" = NOW(),
                     "updatedBy" = EXCLUDED."updatedBy"`,
            [ROW_ID, JSON.stringify(merged), updatedBy]
        );
    } catch (error) {
        if (missingTable(error)) {
            throw new Error(
                "The platform settings table does not exist yet. Run: npm run db:platform",
            );
        }
        throw error;
    }

    cache = {value: merged, at: Date.now()};
    return merged;
};

export const invalidate = (): void => {
    cache = null;
};

/** The password rules, in the shape utils/password.ts expects. */
export const passwordPolicy = async (): Promise<PasswordPolicy> => passwordPolicyOf(await current());

/** How many times a failed notification email is retried before it is left alone. */
export const emailRetryAttempts = async (): Promise<number> =>
    (await current()).limits.emailRetryAttempts;

/** Reads per minute before the API answers 429. */
export const readRateLimitPerMinute = async (): Promise<number> =>
    (await current()).limits.readRateLimitPerMinute;

/** Days a temple stays recoverable after deletion is confirmed. */
export const deletionGraceDays = async (): Promise<number> =>
    (await current()).registration.deletionGraceDays;

/** True when the platform is allowed to send mail at all. */
export const emailEnabled = async (): Promise<boolean> =>
    (await current()).notifications.emailEnabled;

/** The envelope the mailer uses: display name and reply-to. */
export const mailEnvelope = async (): Promise<{ fromName: string; replyTo: string }> => {
    const settings = await current();
    return {
        fromName: settings.notifications.mailFromName,
        replyTo: settings.notifications.mailReplyTo,
    };
};