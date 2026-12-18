import crypto from "crypto";
import jwt from "jsonwebtoken";

/** A 32-byte random token, hex encoded - used for the email confirmation link. */
export const randomToken = () => crypto.randomBytes(32).toString("hex");

/** Only this hash is stored; the raw token exists only inside the email. */
export const hashToken = (token: string) =>
    crypto.createHash("sha256").update(token).digest("hex");

const secret = (): string => {
    const value = process.env.JWT_SECRET;
    if (!value) {
        throw new Error(
            "JWT_SECRET is not set. Copy backend/.env.example to backend/.env and fill it in."
        );
    }
    return value;
};

export type TokenPayload = {
    sub: string;
    email: string;
    role: string;
};

/* ---------------------------------------------------------------------------
 * How long a session lasts
 *
 * JWT_EXPIRES_IN, in the forms a .env file usually carries: "90d", "12h", "30m", "3600s", "2w", or a
 * bare number read as days ("90"). Blank or unreadable falls back to seven days rather than failing
 * every sign-in over a typo - the deployment would be down for a formatting mistake.
 *
 * The ceiling is ninety days on purpose. A token cannot be revoked: it stays valid until it expires,
 * so its lifetime is also how long a stolen token, a deactivated account, or a role change keeps
 * working. Ninety days is the longest the demo is asked for; anything longer is coerced down to it
 * instead of being silently honoured.
 * ------------------------------------------------------------------------- */

const DEFAULT_SESSION_DAYS = 7;
const MAX_SESSION_DAYS = 90;
const DAY_SECONDS = 86400;

/* Spellings a person actually types in a .env file, mapped to seconds. */
const UNIT_SECONDS: Record<string, number> = {
    "": DAY_SECONDS, /* a bare number is days */
    s: 1, sec: 1, secs: 1, second: 1, seconds: 1,
    m: 60, min: 60, mins: 60, minute: 60, minutes: 60,
    h: 3600, hr: 3600, hrs: 3600, hour: 3600, hours: 3600,
    d: DAY_SECONDS, day: DAY_SECONDS, days: DAY_SECONDS,
    w: 604800, week: 604800, weeks: 604800,
    mo: 30 * DAY_SECONDS, month: 30 * DAY_SECONDS, months: 30 * DAY_SECONDS,
};

/** The session lifetime in seconds, from JWT_EXPIRES_IN. */
export const sessionTtlSeconds = (): number => {
    const raw = (process.env.JWT_EXPIRES_IN ?? "").trim().toLowerCase();
    const fallback = DEFAULT_SESSION_DAYS * DAY_SECONDS;
    if (!raw) return fallback;

    const match = /^(\d+)\s*([a-z]*)$/.exec(raw);
    if (!match) return fallback;

    const perUnit = UNIT_SECONDS[match[2]];
    /* An unrecognised unit is a typo, not a request for seconds: fall back rather than shorten a
     * session to "1" because somebody wrote "90 days from now". */
    if (perUnit === undefined) return fallback;

    const seconds = Number(match[1]) * perUnit;
    if (!Number.isFinite(seconds) || seconds <= 0) return fallback;

    return Math.min(seconds, MAX_SESSION_DAYS * DAY_SECONDS);
};

/** The same value said in words, for the messages a person reads. */
export const sessionTtlLabel = (): string => {
    const seconds = sessionTtlSeconds();
    if (seconds % DAY_SECONDS === 0) {
        const days = seconds / DAY_SECONDS;
        return `${days} day${days === 1 ? "" : "s"}`;
    }
    if (seconds % 3600 === 0) {
        const hours = seconds / 3600;
        return `${hours} hour${hours === 1 ? "" : "s"}`;
    }
    const minutes = Math.round(seconds / 60);
    return `${minutes} minute${minutes === 1 ? "" : "s"}`;
};

/* ---------------------------------------------------------------------------
 * "Remember me"
 *
 * Ticking the box asks for a session that outlives the browser, so it gets the full JWT_EXPIRES_IN
 * lifetime and the app keeps its token in localStorage. Leaving it clear is a session for this
 * browser window only: the app keeps the token in sessionStorage, which the browser drops when it
 * closes, and the token itself is minted short-lived as well - storage is a convenience, the token's
 * own expiry is what actually ends it. JWT_SESSION_EXPIRES_IN sets that shorter lifetime (default
 * 12h, never longer than the remembered one).
 * ------------------------------------------------------------------------- */

const DEFAULT_SESSION_ONLY_HOURS = 12;

/** The lifetime of a session that was not remembered, in seconds. */
export const sessionOnlyTtlSeconds = (): number => {
    const remembered = sessionTtlSeconds();
    const fallback = Math.min(DEFAULT_SESSION_ONLY_HOURS * 3600, remembered);
    const raw = (process.env.JWT_SESSION_EXPIRES_IN ?? "").trim().toLowerCase();
    if (!raw) return fallback;

    const match = /^(\d+)\s*([a-z]*)$/.exec(raw);
    const perUnit = match ? UNIT_SECONDS[match[2]] : undefined;
    if (!match || perUnit === undefined) return fallback;

    const seconds = Number(match[1]) * perUnit;
    if (!Number.isFinite(seconds) || seconds <= 0) return fallback;

    /* Remembered or not, nothing outlives a remembered session: the ceiling is the same. */
    return Math.min(seconds, remembered);
};

/** How long the token handed out for this sign-in lives, in seconds. */
export const ttlFor = (remember: boolean): number =>
    remember ? sessionTtlSeconds() : sessionOnlyTtlSeconds();

/** ISO timestamp of when the token minted now stops working - the client stores and checks it. */
export const expiresAtFor = (remember: boolean): string =>
    new Date(Date.now() + ttlFor(remember) * 1000).toISOString();

/**
 * Session token returned by /auth/login and /auth/register.
 *
 * `remember` is the "Remember me" checkbox: true hands out JWT_EXPIRES_IN, false a session-only token
 * (JWT_SESSION_EXPIRES_IN). The two really are different tokens - the checkbox used to change only
 * which browser store held the session, so both lasted exactly as long.
 */
export const sign = (user: { id: string; email: string; role: string }, remember = false) =>
    jwt.sign(
        {sub: String(user.id), email: user.email, role: user.role},
        secret(),
        {expiresIn: ttlFor(remember)}
    );

export const verify = (token: string): TokenPayload =>
    jwt.verify(token, secret()) as TokenPayload;