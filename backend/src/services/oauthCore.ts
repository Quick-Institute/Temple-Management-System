import crypto from "node:crypto";

/*
 * The parts of a sign-in hand-off that are the same whichever provider is used.
 *
 * Google and Facebook disagree about almost everything - PKCE, ID tokens, which endpoint returns the
 * profile - but they agree on this: an attempt is remembered server-side, a `state` ties the callback
 * to that attempt, and nothing about the browser is trusted. Those pieces live here so neither
 * provider's module has to own them, and so a third provider would not have to copy them.
 */

/** How long a sign-in attempt may take before its state row is useless. */
export const STATE_TTL_SECONDS = 10 * 60;

/** How long the callback's one-time code lives. Long enough for one redirect, no longer. */
export const EXCHANGE_CODE_TTL_SECONDS = 2 * 60;

export type OAuthErrorCode =
    | "OAUTH_DISABLED"
    | "OAUTH_NOT_CONFIGURED"
    | "OAUTH_CANCELLED"
    | "OAUTH_STATE_INVALID"
    | "OAUTH_EXCHANGE_FAILED"
    | "OAUTH_INVALID_TOKEN"
    | "OAUTH_TOKEN_EXPIRED"
    | "OAUTH_NONCE_MISMATCH"
    | "OAUTH_EMAIL_UNVERIFIED"
    | "OAUTH_NO_EMAIL"
    | "OAUTH_ACCOUNT_LINK_REQUIRED"
    | "OAUTH_ACCOUNT_ALREADY_LINKED"
    | "OAUTH_ACCOUNT_NOT_LINKED";

/** One error type for every way a hand-off can fail, so the controller maps them in one place. */
export class OAuthError extends Error {
    code: OAuthErrorCode;
    status: number;

    constructor(code: OAuthErrorCode, message: string, status = 400) {
        super(message);
        this.name = "OAuthError";
        this.code = code;
        this.status = status;
    }
}

/** The `state` and `nonce` values: 32 random bytes each, base64url so they survive a URL. */
export const randomUrlToken = (): string => crypto.randomBytes(32).toString("base64url");

/** What the browser is allowed to learn about a state row: nothing but the hash is stored. */
export const hashState = (state: string): string =>
    crypto.createHash("sha256").update(state).digest("hex");

/**
 * What a provider error means for the visitor.
 *
 * `access_denied` is the only one that is not really a failure: the person closed the consent screen
 * or pressed "Cancel". Everything else (invalid scope, server error, ...) is a failed hand-off. Both
 * leave the visitor signed out.
 */
export const outcomeForProviderError = (error: string): OAuthErrorCode =>
    error === "access_denied" ? "OAUTH_CANCELLED" : "OAUTH_EXCHANGE_FAILED";

/**
 * Reads a "flag on AND nothing missing" feature switch.
 *
 * Half-configured sign-in is worse than none, because the button would exist and always fail, so an
 * empty credential turns the feature off even when the flag says `true`.
 */
export const readFlag = (env: NodeJS.ProcessEnv, name: string): boolean =>
    (env[name] ?? "").trim().toLowerCase() === "true";

export const readValue = (env: NodeJS.ProcessEnv, name: string): string =>
    (env[name] ?? "").trim();