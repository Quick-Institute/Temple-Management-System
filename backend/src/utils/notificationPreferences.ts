/*
 * Who wants to hear about what, and how.
 *
 * The proposal allows two channels - the in-app notification bell and email - and four kinds of
 * notice. The account document (`users.preferences`, JSONB) stores one on/off pair per kind:
 *
 *   {"language":"en","notices":{"announcements":{"bell":true,"email":true}, ...}}
 *
 * Three places read it, and they must agree, or a saved switch means nothing:
 *
 *   controllers/profile.ts                  reads and writes it for the Settings page
 *   services/announcementNotification.service.ts  gates the audience broadcast
 *   services/announcementScheduler.ts       gates the event reminder sweep
 *
 * So the shape, the defaults and the entity-type mapping live here, once, and every reader goes
 * through `normalisePreferences` before it decides anything.
 *
 * An account saved before this shape existed holds the old flat switches
 * (`emailUpdates`, `danaReminders`, `smsAlerts`). Those are translated on read rather than
 * migrated in place: a person who had turned email off does not silently start receiving it
 * because the shape changed under them. `smsAlerts` has no successor - the system sends no text
 * messages, and the proposal does not ask for them - so it is dropped.
 */

export type NoticeType = "announcements" | "events" | "dana" | "account";
export type NoticeChannel = "bell" | "email";
export type NoticePreference = { bell: boolean; email: boolean };

export type Preferences = {
    language: "en" | "si";
    notices: Record<NoticeType, NoticePreference>;
};

/** What the Settings page sends: the language, and any subset of the matrix. */
export type PreferencesPatch = {
    language?: "en" | "si";
    notices?: Partial<Record<NoticeType, Partial<NoticePreference>>>;
};

/** The rows of the matrix, in the order the page draws them. */
export const NOTICE_TYPES: NoticeType[] = ["announcements", "events", "dana", "account"];

/** The columns of the matrix. */
export const NOTICE_CHANNELS: NoticeChannel[] = ["bell", "email"];

/**
 * Both channels on for every kind: the proposal's default, and the safe one. Turning something
 * off is a decision the person makes; nothing is switched off for them.
 */
export const DEFAULT_NOTICES: Record<NoticeType, NoticePreference> = {
    announcements: {bell: true, email: true},
    events: {bell: true, email: true},
    dana: {bell: true, email: true},
    account: {bell: true, email: true},
};

export const DEFAULT_PREFERENCES: Preferences = {
    language: "en",
    notices: DEFAULT_NOTICES,
};

const isRecord = (value: unknown): value is Record<string, unknown> =>
    typeof value === "object" && value !== null && !Array.isArray(value);

const asBoolean = (value: unknown, fallback: boolean): boolean =>
    typeof value === "boolean" ? value : fallback;

const asLanguage = (value: unknown, fallback: "en" | "si"): "en" | "si" =>
    value === "en" || value === "si" ? value : fallback;

/** The new shape first, then the old flat switches, then the default. */
const noticeOf = (
    raw: Record<string, unknown>,
    type: NoticeType,
    fallback: NoticePreference,
): NoticePreference => {
    const stored = isRecord(raw.notices) ? raw.notices[type] : undefined;
    const suit = isRecord(stored) ? stored : {};

    /*
     * The old document had one switch for "email when something happens" and one for dana
     * reminders. Announcements, events and account notices all used the first; dana used the
     * second, and had no bell of its own because there were no bells to have.
     */
    const legacyEmail = type === "dana" ? raw.danaReminders : raw.emailUpdates;
    const legacyBell = type === "dana" ? raw.danaReminders : undefined;

    return {
        bell: asBoolean(suit.bell, asBoolean(legacyBell, fallback.bell)),
        email: asBoolean(suit.email, asBoolean(legacyEmail, fallback.email)),
    };
};

/** Anything stored - nothing, the old flat switches, half a matrix - into the shape the code uses. */
export const normalisePreferences = (raw: unknown): Preferences => {
    const stored = isRecord(raw) ? raw : {};
    const notices = {} as Record<NoticeType, NoticePreference>;
    for (const type of NOTICE_TYPES) {
        notices[type] = noticeOf(stored, type, DEFAULT_NOTICES[type]);
    }
    return {language: asLanguage(stored.language, DEFAULT_PREFERENCES.language), notices};
};

/**
 * Which row of the matrix a notification belongs to.
 *
 * `null` means "not one of the four": the notice is tied to something the person just did, or the
 * system did to their account in front of them, and it is delivered whether or not a switch is
 * on. A registration confirmation for a seat somebody booked themselves is not an optional
 * bulletin - hiding it would leave them with a booking and no record of it. An unknown type from a
 * newer deployment also lands here, so it is delivered rather than silently dropped.
 */
export const noticeTypeFor = (entityType: string): NoticeType | null => {
    const type = entityType.toLowerCase();

    /*
     * First the transactional ones: these are answers to something the person did - a seat they
     * booked, a slot they reserved - so there is no switch that may swallow them. They are checked
     * before the prefixes below, because `event_registration` would otherwise read as an event.
     */
    if (type.startsWith("event_registration") || type.startsWith("dana_booking")) return null;

    if (type.startsWith("announcement")) return "announcements";
    if (type.startsWith("event")) return "events";
    if (type.startsWith("dana")) return "dana";
    if (type.startsWith("account") || type.startsWith("approval") || type.startsWith("user_")) {
        return "account";
    }
    return null;
};

/** True when this person wants this kind of notice on this channel. Unmapped kinds are always on. */
export const allowsNotice = (
    preferences: Preferences,
    entityType: string,
    channel: NoticeChannel,
): boolean => {
    const type = noticeTypeFor(entityType);
    if (!type) return true;
    return preferences.notices[type][channel];
};

/**
 * Validates a patch from `PATCH /api/profile/preferences`.
 *
 * Returns the patch it would store and one message per bad field, so the controller can answer
 * 400 with the same field-keyed shape every other form uses. A key that is absent is left alone;
 * a key that is present with the wrong type is an error, never a silent fallback.
 */
export const readPreferencesPatch = (
    body: Record<string, unknown>,
): { patch: PreferencesPatch; errors: Record<string, string> } => {
    const patch: PreferencesPatch = {};
    const errors: Record<string, string> = {};

    if ("language" in body) {
        if (body.language === "en" || body.language === "si") patch.language = body.language;
        else errors.language = "Language must be en or si.";
    }

    if ("notices" in body) {
        if (!isRecord(body.notices)) {
            errors.notices = "Notices must be an object of per-type switches.";
        } else {
            const notices: NonNullable<PreferencesPatch["notices"]> = {};
            for (const [type, value] of Object.entries(body.notices)) {
                if (!(NOTICE_TYPES as string[]).includes(type)) {
                    errors[`notices.${type}`] = `${type} is not one of ${NOTICE_TYPES.join(", ")}.`;
                    continue;
                }
                if (!isRecord(value)) {
                    errors[`notices.${type}`] = `${type} must be an object with bell and email.`;
                    continue;
                }
                const pair: Partial<NoticePreference> = {};
                for (const [channel, flag] of Object.entries(value)) {
                    if (!(NOTICE_CHANNELS as string[]).includes(channel)) {
                        errors[`notices.${type}.${channel}`] = `${channel} is not a channel.`;
                        continue;
                    }
                    if (typeof flag !== "boolean") {
                        errors[`notices.${type}.${channel}`] = `${channel} must be true or false.`;
                        continue;
                    }
                    pair[channel as NoticeChannel] = flag;
                }
                if (Object.keys(pair).length > 0) notices[type as NoticeType] = pair;
            }
            patch.notices = notices;
        }
    }

    /*
     * The three switches this page used to send. Kept for one release so a tab opened before the
     * deploy still saves instead of answering "validation failed"; translated into the matrix by
     * the same rules `normalisePreferences` uses for stored documents.
     */
    const legacy: Record<string, NoticeType[]> = {
        emailUpdates: ["announcements", "events", "account"],
        danaReminders: ["dana"],
    };
    for (const [key, types] of Object.entries(legacy)) {
        if (!(key in body)) continue;
        if (typeof body[key] !== "boolean") {
            errors[key] = `${key} must be true or false.`;
            continue;
        }
        const flag = body[key] as boolean;
        patch.notices ??= {};
        for (const type of types) {
            /*
             * `emailUpdates` only ever meant mail, so it only writes the mail column - an old
             * client must not switch somebody's bell off as a side effect. `danaReminders` meant
             * "remind me", whichever way the reminder arrives, so it writes both.
             */
            patch.notices[type] = key === "danaReminders"
                ? {...patch.notices[type], bell: flag, email: flag}
                : {...patch.notices[type], email: flag};
        }
    }
    /* `smsAlerts` is accepted and dropped: there is no SMS gateway to honour it with. */

    return {patch, errors};
};