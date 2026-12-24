import crypto from "node:crypto";
import jwt from "jsonwebtoken";
import {OAuthError, readFlag, readValue} from "./oauthCore.js";

/*
 * The generic half of a hand-off - the error type, the state helpers and the two lifetimes - lives in
 * oauthCore.ts, because Facebook needs exactly the same ones. They are re-exported here so existing
 * imports keep working and there is one obvious place to look for Google's own behaviour.
 */
export {
    EXCHANGE_CODE_TTL_SECONDS,
    OAuthError,
    STATE_TTL_SECONDS,
    hashState,
    outcomeForProviderError,
    randomUrlToken,
} from "./oauthCore.js";
export type {OAuthErrorCode} from "./oauthCore.js";

/*
 * Google sign-in, server side only.
 *
 * The flow is Google's "Authorization Code with PKCE" + OpenID Connect:
 *
 *   1. the browser is sent to accounts.google.com with a `state` (CSRF), a `nonce` (replay) and a
 *      PKCE challenge, all generated and remembered by this server;
 *   2. Google sends the browser back to this backend's callback with `code` and `state`;
 *   3. this server trades `code` + the PKCE verifier for tokens, over the back channel;
 *   4. the ID token is verified here - signature against Google's published keys, issuer, audience,
 *      expiry and the `nonce` we sent - and only then is the person treated as identified.
 *
 * Nothing the browser sends is trusted as a profile, and Google's tokens are never used as the
 * application's session: the callback ends by handing the browser a one-time code that the frontend
 * trades for a normal JWT.
 *
 * Every function takes its dependencies as arguments (fetch, key set, clock) so the flow can be
 * tested without a Google account and without the network.
 */

export const GOOGLE_AUTHORIZE_URL = "https://accounts.google.com/o/oauth2/v2/auth";
export const GOOGLE_TOKEN_URL = "https://oauth2.googleapis.com/token";
export const GOOGLE_JWKS_URL = "https://www.googleapis.com/oauth2/v3/certs";

/** Google answers with either spelling, depending on how old the client is. */
const GOOGLE_ISSUERS = ["accounts.google.com", "https://accounts.google.com"] as const;

/* jsonwebtoken's types want a non-empty tuple for a list of accepted issuers. */
const GOOGLE_ISSUER_LIST = GOOGLE_ISSUERS as unknown as [string, ...string[]];

export type GoogleConfig = {
    enabled: boolean;
    clientId: string;
    clientSecret: string;
    redirectUri: string;
};

/**
 * Reads the configuration.
 *
 * The feature is off unless GOOGLE_AUTH_ENABLED says otherwise AND the three values are present:
 * half-configured sign-in is worse than none, because the button would exist and always fail. With no
 * credentials the API answers 503 with OAUTH_DISABLED and the frontend hides the button.
 */
export const googleConfig = (env: NodeJS.ProcessEnv = process.env): GoogleConfig => {
    const clientId = readValue(env, "GOOGLE_CLIENT_ID");
    const clientSecret = readValue(env, "GOOGLE_CLIENT_SECRET");
    const redirectUri = readValue(env, "GOOGLE_REDIRECT_URI");
    const wanted = readFlag(env, "GOOGLE_AUTH_ENABLED");
    const configured = Boolean(clientId && clientSecret && redirectUri);

    return {enabled: wanted && configured, clientId, clientSecret, redirectUri};
};

/** True when the button should appear and the endpoints should work. */
export const googleEnabled = (): boolean => googleConfig().enabled;

/* ------------------------------------------------------------------ PKCE */

/** RFC 7636: a 43-128 character verifier and its SHA-256 challenge, both base64url. */
export const pkcePair = (): { verifier: string; challenge: string } => {
    const verifier = crypto.randomBytes(32).toString("base64url");
    const challenge = crypto.createHash("sha256").update(verifier).digest("base64url");
    return {verifier, challenge};
};

/** The URL that starts a sign-in. `prompt=select_account` lets a shared computer pick an account. */
export const buildAuthorizationUrl = (
    config: GoogleConfig,
    input: { state: string; nonce: string; codeChallenge: string; loginHint?: string }
): string => {
    const url = new URL(GOOGLE_AUTHORIZE_URL);
    url.searchParams.set("client_id", config.clientId);
    url.searchParams.set("redirect_uri", config.redirectUri);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", "openid email profile");
    url.searchParams.set("state", input.state);
    url.searchParams.set("nonce", input.nonce);
    url.searchParams.set("code_challenge", input.codeChallenge);
    url.searchParams.set("code_challenge_method", "S256");
    url.searchParams.set("prompt", "select_account");
    if (input.loginHint) url.searchParams.set("login_hint", input.loginHint);
    return url.toString();
};

/* --------------------------------------------------------- token exchange */

export type GoogleTokens = {
    id_token: string;
    access_token?: string;
    expires_in?: number;
    token_type?: string;
};

/**
 * Trades the authorization code for tokens, over the back channel.
 *
 * The code verifier is what proves this server is the one that started the flow: Google will not
 * answer otherwise. `fetchImpl` is injected so tests can answer without the network.
 */
export const exchangeCodeForTokens = async (
    config: GoogleConfig,
    input: { code: string; codeVerifier: string },
    fetchImpl: typeof fetch = fetch
): Promise<GoogleTokens> => {
    const body = new URLSearchParams({
        client_id: config.clientId,
        client_secret: config.clientSecret,
        code: input.code,
        code_verifier: input.codeVerifier,
        grant_type: "authorization_code",
        redirect_uri: config.redirectUri,
    });

    const response = await fetchImpl(GOOGLE_TOKEN_URL, {
        method: "POST",
        headers: {"content-type": "application/x-www-form-urlencoded"},
        body,
    });

    if (!response.ok) {
        /* Google's error body says why (invalid_grant, redirect_uri_mismatch, ...). It is logged by
           the caller, never shown to the visitor: it can name configuration the visitor cannot fix. */
        const text = await response.text().catch(() => "");
        throw new OAuthError(
            "OAUTH_EXCHANGE_FAILED",
            `Google refused the authorization code (${response.status}). ${text.slice(0, 300)}`.trim(),
            502
        );
    }

    const json = (await response.json().catch(() => ({}))) as Partial<GoogleTokens>;
    if (!json.id_token) {
        throw new OAuthError("OAUTH_EXCHANGE_FAILED", "Google returned no ID token.", 502);
    }
    return json as GoogleTokens;
};

/* ------------------------------------------------------------- ID tokens */

export type GoogleIdClaims = {
    iss: string;
    aud: string;
    sub: string;
    email?: string;
    email_verified?: boolean | string;
    name?: string;
    given_name?: string;
    family_name?: string;
    picture?: string;
    nonce?: string;
    iat: number;
    exp: number;
};

export type GoogleJwks = { keys: Array<Record<string, unknown> & { kid?: string; alg?: string }> };

/* Google's key set, cached for an hour: signing keys rotate, but not per request. */
let jwksCache: { keys: GoogleJwks; expiresAt: number } | undefined;

export const fetchGoogleJwks = async (
    fetchImpl: typeof fetch = fetch,
    now: number = Date.now()
): Promise<GoogleJwks> => {
    if (jwksCache && jwksCache.expiresAt > now) return jwksCache.keys;

    const response = await fetchImpl(GOOGLE_JWKS_URL);
    if (!response.ok) {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "Google's signing keys are unavailable.", 502);
    }
    const keys = (await response.json()) as GoogleJwks;
    jwksCache = {keys, expiresAt: now + 60 * 60 * 1000};
    return keys;
};

/** Test seam: forget the cached key set. */
export const resetJwksCache = (): void => {
    jwksCache = undefined;
};

const pemForKid = (jwks: GoogleJwks, kid: string | undefined): string => {
    const jwk = jwks.keys.find((key) => (kid ? key.kid === kid : true));
    if (!jwk) throw new OAuthError("OAUTH_INVALID_TOKEN", "The signing key is not one of Google's.");
    /*
     * node:crypto turns Google's published JWK into a usable public key, so no extra dependency is
     * needed. The cast is only for the typings: the objects are Google's own published keys.
     */
    const key = crypto.createPublicKey({
        key: jwk as unknown as { kty: string },
        format: "jwk",
    } as unknown as crypto.PublicKeyInput);
    return key.export({type: "spki", format: "pem"}).toString();
};

/**
 * Verifies an ID token and returns its claims.
 *
 * Everything here has to hold, in this order: the token is a JWT, it is RS256, it names a key Google
 * publishes, the signature matches, the issuer is Google, the audience is *our* client id, it has not
 * expired or been issued in the future, the nonce is the one we sent, the address is verified, and
 * there is an email to key the account on. Anything else is a refusal.
 */
export const verifyGoogleIdToken = async (input: {
    idToken: string;
    clientId: string;
    jwks: GoogleJwks;
    expectedNonce?: string;
    /** Seconds since the epoch, for tests. */
    now?: number;
}): Promise<GoogleIdClaims> => {
    const {idToken, clientId, jwks, expectedNonce} = input;

    const decoded = jwt.decode(idToken, {complete: true});
    if (!decoded || typeof decoded === "string") {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "The ID token is not a JWT.");
    }

    const header = decoded.header as { alg?: string; kid?: string };
    if (header.alg !== "RS256") {
        /* "none" and the HMAC family are how ID tokens get forged. Only Google's algorithm is accepted. */
        throw new OAuthError("OAUTH_INVALID_TOKEN", "The ID token is not RS256-signed.");
    }

    const pem = pemForKid(jwks, header.kid);

    let claims: GoogleIdClaims;
    try {
        claims = jwt.verify(idToken, pem, {
            algorithms: ["RS256"],
            audience: clientId,
            issuer: GOOGLE_ISSUER_LIST,
            clockTolerance: 60,
            ...(input.now === undefined ? {} : {clockTimestamp: Math.floor(input.now / 1000)}),
        }) as GoogleIdClaims;
    } catch (error) {
        const name = (error as Error).name;
        if (name === "TokenExpiredError") {
            throw new OAuthError("OAUTH_TOKEN_EXPIRED", "The sign-in took too long. Please try again.");
        }
        throw new OAuthError("OAUTH_INVALID_TOKEN", "The ID token could not be verified.");
    }

    if (!claims.sub || !claims.iss) {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "The ID token is missing its subject or issuer.");
    }

    if (expectedNonce !== undefined && claims.nonce !== expectedNonce) {
        throw new OAuthError("OAUTH_NONCE_MISMATCH", "The ID token does not belong to this attempt.");
    }

    /* Google returns the flag as a boolean; older tokens carry the string "true". */
    const verified = claims.email_verified === true || claims.email_verified === "true";
    if (!verified) {
        throw new OAuthError(
            "OAUTH_EMAIL_UNVERIFIED",
            "That Google account has not confirmed its email address, so it cannot be used here.",
            403
        );
    }

    if (!claims.email) {
        throw new OAuthError("OAUTH_NO_EMAIL", "Google did not return an email address for this account.", 403);
    }

    return claims;
};