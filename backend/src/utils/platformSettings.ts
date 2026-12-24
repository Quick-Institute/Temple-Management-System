/*
 * Platform settings - the system-wide knobs, and only those the server actually obeys.
 *
 * This is the counterpart to the per-person document in `users.preferences`: that one belongs to
 * an account, this one belongs to the deployment and only the Super Administrator may change it.
 *
 * The rule that keeps the page honest: every field here is read by a real code path.
 *
 *   registration.passwordMinLength          utils/password.ts   validatePassword()
 *   registration.requireUppercase/...       utils/password.ts   validatePassword()
 *   registration.deletionGraceDays          controllers/templeRecords.ts  confirmDeletion()
 *   limits.readRateLimitPerMinute           routes/routes.ts    readLimit
 *   limits.emailRetryAttempts               models/Notification.ts claimFailedEmailRetries()
 *   notifications.emailEnabled              services/announcementNotification.service.ts
 *   notifications.mailFromName/mailReplyTo  utils/mailer.ts     mail()
 *   platform.defaultLanguage                frontend bootstrap (GET /api/platform-settings/public)
 *   platform.supportEmail/supportPhone      legal pages, through the same public route
 *
 * If a field cannot be wired, it does not belong here - a switch that nothing reads is a promise
 * the system cannot keep, which is the bug this page exists to avoid.
 *
 * The document lives in `public.platform_settings` as one JSONB row (`id = 'platform'`), so a new
 * knob does not need a column and an old document keeps working with the defaults filled in.
 */

export type PasswordPolicy = {
    minLength: number;
    requireUppercase: boolean;
    requireNumber: boolean;
    requireSymbol: boolean;
};

export type PlatformSettings = {
    registration: {
        passwordMinLength: number;
        requireUppercase: boolean;
        requireNumber: boolean;
        requireSymbol: boolean;
        /** Days a temple stays recoverable after the Super Administrator confirms its deletion. */
        deletionGraceDays: number;
    };
    limits: {
        /** Reads per minute, per client, before the API answers 429. */
        readRateLimitPerMinute: number;
        /** How many times one failed notification email is retried before it is left alone. */
        emailRetryAttempts: number;
    };
    notifications: {
        /** The platform-wide mail switch. Off means nothing is mailed, whatever a person asked for. */
        emailEnabled: boolean;
        mailFromName: string;
        mailReplyTo: string;
    };
    platform: {
        defaultLanguage: "en" | "si";
        supportEmail: string;
        supportPhone: string;
    };
};

/** What a fresh deployment starts with - the values the code hard-coded before this page existed. */
export const DEFAULT_PLATFORM_SETTINGS: PlatformSettings = {
    registration: {
        passwordMinLength: 8,
        requireUppercase: true,
        requireNumber: true,
        requireSymbol: true,
        deletionGraceDays: 3,
    },
    limits: {
        readRateLimitPerMinute: 240,
        emailRetryAttempts: 3,
    },
    notifications: {
        emailEnabled: true,
        mailFromName: "Temple Management System",
        mailReplyTo: "contact@inquicksolutions.com",
    },
    platform: {
        defaultLanguage: "en",
        supportEmail: "contact@inquicksolutions.com",
        supportPhone: "+94 11 727 5300",
    },
};

/**
 * The bounds the page shows and the API enforces. A number outside its range is refused rather
 * than clamped: silently turning 1 into 8 would look like the save worked and did something else.
 */
export const PLATFORM_SETTING_RANGES = {
    passwordMinLength: {min: 8, max: 64},
    deletionGraceDays: {min: 0, max: 30},
    readRateLimitPerMinute: {min: 30, max: 3000},
    emailRetryAttempts: {min: 0, max: 10},
} as const;

export type PlatformSettingsPatch = {
    registration?: Partial<PlatformSettings["registration"]>;
    limits?: Partial<PlatformSettings["limits"]>;
    notifications?: Partial<PlatformSettings["notifications"]>;
    platform?: Partial<PlatformSettings["platform"]>;
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const inRange = (value: number, range: { min: number; max: number }) =>
    Number.isInteger(value) && value >= range.min && value <= range.max;

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/** Deep-merges a stored document over the defaults, so a field added later is filled in. */
export const normalisePlatformSettings = (raw: unknown): PlatformSettings => {
    const stored = isRecord(raw) ? raw : {};
    const group = (key: keyof PlatformSettings) =>
        isRecord(stored[key]) ? (stored[key] as Record<string, unknown>) : {};

    const registration = group("registration");
    const limits = group("limits");
    const notifications = group("notifications");
    const platform = group("platform");

    const pick = <T>(value: unknown, fallback: T, ok: (candidate: T) => boolean): T =>
        ok(value as T) ? (value as T) : fallback;

    const minLength = pick(
        registration.passwordMinLength,
        DEFAULT_PLATFORM_SETTINGS.registration.passwordMinLength,
        (value) => typeof value === "number" && inRange(value, PLATFORM_SETTING_RANGES.passwordMinLength),
    );
    const graceDays = pick(
        registration.deletionGraceDays,
        DEFAULT_PLATFORM_SETTINGS.registration.deletionGraceDays,
        (value) => typeof value === "number" && inRange(value, PLATFORM_SETTING_RANGES.deletionGraceDays),
    );
    const readLimit = pick(
        limits.readRateLimitPerMinute,
        DEFAULT_PLATFORM_SETTINGS.limits.readRateLimitPerMinute,
        (value) => typeof value === "number" && inRange(value, PLATFORM_SETTING_RANGES.readRateLimitPerMinute),
    );
    const retries = pick(
        limits.emailRetryAttempts,
        DEFAULT_PLATFORM_SETTINGS.limits.emailRetryAttempts,
        (value) => typeof value === "number" && inRange(value, PLATFORM_SETTING_RANGES.emailRetryAttempts),
    );

    return {
        registration: {
            passwordMinLength: minLength,
            requireUppercase: pick(registration.requireUppercase, true, (v) => typeof v === "boolean"),
            requireNumber: pick(registration.requireNumber, true, (v) => typeof v === "boolean"),
            requireSymbol: pick(registration.requireSymbol, true, (v) => typeof v === "boolean"),
            deletionGraceDays: graceDays,
        },
        limits: {
            readRateLimitPerMinute: readLimit,
            emailRetryAttempts: retries,
        },
        notifications: {
            emailEnabled: pick(notifications.emailEnabled, true, (v) => typeof v === "boolean"),
            mailFromName: pick(
                notifications.mailFromName,
                DEFAULT_PLATFORM_SETTINGS.notifications.mailFromName,
                (v) => typeof v === "string" && v.trim().length > 0 && v.length <= 80,
            ),
            mailReplyTo: pick(
                notifications.mailReplyTo,
                DEFAULT_PLATFORM_SETTINGS.notifications.mailReplyTo,
                (v) => typeof v === "string" && EMAIL.test(v.trim()),
            ),
        },
        platform: {
            defaultLanguage: pick(platform.defaultLanguage, "en", (v) => v === "en" || v === "si"),
            supportEmail: pick(
                platform.supportEmail,
                DEFAULT_PLATFORM_SETTINGS.platform.supportEmail,
                (v) => typeof v === "string" && EMAIL.test(v.trim()),
            ),
            supportPhone: pick(
                platform.supportPhone,
                DEFAULT_PLATFORM_SETTINGS.platform.supportPhone,
                (v) => typeof v === "string" && v.trim().length >= 7 && v.length <= 30,
            ),
        },
    };
};

/** The four registration rules, in the shape utils/password.ts checks them. */
export const passwordPolicyOf = (settings: PlatformSettings): PasswordPolicy => ({
    minLength: settings.registration.passwordMinLength,
    requireUppercase: settings.registration.requireUppercase,
    requireNumber: settings.registration.requireNumber,
    requireSymbol: settings.registration.requireSymbol,
});

/**
 * Validates a patch from `PATCH /api/platform-settings`.
 *
 * One message per bad field, keyed by its dotted path, which is the shape every other form in the
 * API answers with. A key that is absent is left alone; a key that is present but wrong is an
 * error, never a quiet fallback.
 */
export const readPlatformSettingsPatch = (
    body: Record<string, unknown>,
): { patch: PlatformSettingsPatch; errors: Record<string, string> } => {
    const patch: PlatformSettingsPatch = {};
    const errors: Record<string, string> = {};

    const int = (
        group: keyof PlatformSettingsPatch,
        key: string,
        range: { min: number; max: number },
    ) => {
        const source = isRecord(body[group]) ? (body[group] as Record<string, unknown>) : null;
        if (!source || !(key in source)) return;
        const value = source[key];
        if (typeof value !== "number" || !Number.isInteger(value)) {
            errors[`${group}.${key}`] = "Enter a whole number.";
            return;
        }
        if (!inRange(value, range)) {
            errors[`${group}.${key}`] = `Enter a number between ${range.min} and ${range.max}.`;
            return;
        }
        (patch[group] as Record<string, unknown>)[key] = value;
    };

    const bool = (group: keyof PlatformSettingsPatch, key: string) => {
        const source = isRecord(body[group]) ? (body[group] as Record<string, unknown>) : null;
        if (!source || !(key in source)) return;
        const value = source[key];
        if (typeof value !== "boolean") {
            errors[`${group}.${key}`] = "Choose on or off.";
            return;
        }
        (patch[group] as Record<string, unknown>)[key] = value;
    };

    const text = (
        group: keyof PlatformSettingsPatch,
        key: string,
        check: (value: string) => string | null,
    ) => {
        const source = isRecord(body[group]) ? (body[group] as Record<string, unknown>) : null;
        if (!source || !(key in source)) return;
        const value = source[key];
        if (typeof value !== "string") {
            errors[`${group}.${key}`] = "Enter text.";
            return;
        }
        const problem = check(value.trim());
        if (problem) {
            errors[`${group}.${key}`] = problem;
            return;
        }
        (patch[group] as Record<string, unknown>)[key] = value.trim();
    };

    patch.registration = {};
    patch.limits = {};
    patch.notifications = {};
    patch.platform = {};

    int("registration", "passwordMinLength", PLATFORM_SETTING_RANGES.passwordMinLength);
    bool("registration", "requireUppercase");
    bool("registration", "requireNumber");
    bool("registration", "requireSymbol");
    int("registration", "deletionGraceDays", PLATFORM_SETTING_RANGES.deletionGraceDays);

    int("limits", "readRateLimitPerMinute", PLATFORM_SETTING_RANGES.readRateLimitPerMinute);
    int("limits", "emailRetryAttempts", PLATFORM_SETTING_RANGES.emailRetryAttempts);

    bool("notifications", "emailEnabled");
    text("notifications", "mailFromName", (value) =>
        value.length === 0 ? "Enter the name the mail comes from."
            : value.length > 80 ? "Keep the sender name to 80 characters or fewer." : null);
    text("notifications", "mailReplyTo", (value) =>
        EMAIL.test(value) ? null : "Enter a valid reply-to address.");

    text("platform", "defaultLanguage", (value) =>
        value === "en" || value === "si" ? null : "Choose English or Sinhala.");
    text("platform", "supportEmail", (value) =>
        EMAIL.test(value) ? null : "Enter a valid email address.");
    text("platform", "supportPhone", (value) =>
        value.length >= 7 && value.length <= 30 ? null : "Enter a phone number a person could dial.");

    /* A group that arrived as `{}` is not a change; dropping it keeps "nothing to save" honest. */
    for (const key of Object.keys(patch) as (keyof PlatformSettingsPatch)[]) {
        if (Object.keys(patch[key] ?? {}).length === 0) delete patch[key];
    }

    return {patch, errors};
};

/** What a browser may know before it has signed in: language and who to contact. */
export const publicPlatformSettings = (settings: PlatformSettings) => ({
    defaultLanguage: settings.platform.defaultLanguage,
    supportEmail: settings.platform.supportEmail,
    supportPhone: settings.platform.supportPhone,
    passwordPolicy: passwordPolicyOf(settings),
    emailEnabled: settings.notifications.emailEnabled,
});