import {OAuthError, readFlag, readValue} from "./oauthCore.js";

/*
 * Facebook sign-in, server side only.
 *
 * Facebook does not speak OpenID Connect, so the flow is its version of OAuth 2.0 - the authorization
 * code flow, without PKCE (Facebook's dialog does not accept a code challenge). What is left doing the
 * safety work is everything on this side of the browser:
 *
 *   1. the browser is sent to facebook.com/dialog/oauth with a `state` this server generated and
 *      remembered; there is no browser-held secret of any kind;
 *   2. Facebook sends the browser back with `code` and `state`;
 *   3. this server trades `code` + the app secret for an access token, over the back channel - so the
 *      token can only ever be the result of a code this app started;
 *   4. the token is inspected at /debug_token, which proves it was minted for *this* app id and is
 *      still valid, and then /me is read for the identity.
 *
 * Two consequences worth stating plainly:
 *
 *   - Facebook's identity is its app-scoped `id`, never the email address. That is what
 *     `oauth_accounts.providerAccountId` holds, exactly as it holds Google's `sub`.
 *   - Facebook has no "email_verified" claim. The `email` field only comes back when the person has a
 *     confirmed address on their Facebook account and granted the `email` permission, so the address
 *     is treated as provider-confirmed - and the account is created with `email_verified` set, the
 *     same way a Google account is. An address that does not come back at all is refused rather than
 *     guessed (`OAUTH_NO_EMAIL`), because an account here is keyed on an email address.
 *
 * Every function that touches the network takes `fetchImpl`, and the parsing is a separate pure
 * function, so the whole hand-off can be tested without a Facebook app and without the network.
 */

/** Facebook retires a Graph version roughly two years after its successor ships; this is the pin. */
export const DEFAULT_GRAPH_VERSION = "v27.0";

/** The dialog lives on www.facebook.com; everything else is graph.facebook.com. */
const DIALOG_HOST = "https://www.facebook.com";
const GRAPH_HOST = "https://graph.facebook.com";

/** Requested only what a sign-in needs: an id, a name and a confirmed address. */
const SCOPE = "email,public_profile";

export type FacebookConfig = {
    enabled: boolean;
    appId: string;
    appSecret: string;
    redirectUri: string;
    graphVersion: string;
};

/**
 * Reads the configuration.
 *
 * Off unless FACEBOOK_AUTH_ENABLED says otherwise AND the app id, the app secret and the redirect URI
 * are all present. `FACEBOOK_GRAPH_VERSION` is optional - an old pin would silently rot, so there is a
 * current default rather than a blank.
 */
export const facebookConfig = (env: NodeJS.ProcessEnv = process.env): FacebookConfig => {
    const appId = readValue(env, "FACEBOOK_APP_ID");
    const appSecret = readValue(env, "FACEBOOK_APP_SECRET");
    const redirectUri = readValue(env, "FACEBOOK_REDIRECT_URI");
    const graphVersion = readValue(env, "FACEBOOK_GRAPH_VERSION") || DEFAULT_GRAPH_VERSION;
    const wanted = readFlag(env, "FACEBOOK_AUTH_ENABLED");
    const configured = Boolean(appId && appSecret && redirectUri);

    return {enabled: wanted && configured, appId, appSecret, redirectUri, graphVersion};
};

export const facebookEnabled = (env: NodeJS.ProcessEnv = process.env): boolean =>
    facebookConfig(env).enabled;

const graphUrl = (config: FacebookConfig, path: string, params: Record<string, string>): string => {
    const url = new URL(`${GRAPH_HOST}/${config.graphVersion}/${path.replace(/^\/+/, "")}`);
    for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
    return url.toString();
};

/**
 * The URL that starts a sign-in.
 *
 * `auth_type=rerequest` asks Facebook for the email permission again when somebody declined it the
 * first time: without it a refusal is permanent for that person, and the sign-in could never complete.
 */
export const buildFacebookAuthorizationUrl = (
    config: FacebookConfig,
    input: { state: string }
): string => {
    const url = new URL(`${DIALOG_HOST}/${config.graphVersion}/dialog/oauth`);
    url.searchParams.set("client_id", config.appId);
    url.searchParams.set("redirect_uri", config.redirectUri);
    url.searchParams.set("state", input.state);
    url.searchParams.set("response_type", "code");
    url.searchParams.set("scope", SCOPE);
    url.searchParams.set("auth_type", "rerequest");
    return url.toString();
};

/* --------------------------------------------------------- token exchange */

export type FacebookToken = {
    access_token: string;
    token_type?: string;
    expires_in?: number;
};

/**
 * Trades the authorization code for an access token, over the back channel.
 *
 * The app secret is what proves this server is the application the code was issued to; the code
 * itself is worthless without it, and it never reaches the browser.
 */
export const exchangeFacebookCode = async (
    config: FacebookConfig,
    input: { code: string },
    fetchImpl: typeof fetch = fetch
): Promise<FacebookToken> => {
    const url = graphUrl(config, "oauth/access_token", {
        client_id: config.appId,
        client_secret: config.appSecret,
        redirect_uri: config.redirectUri,
        code: input.code,
    });

    const response = await fetchImpl(url);
    if (!response.ok) {
        /* Facebook's body says why (invalid_grant, redirect_uri mismatch, ...). Logged by the caller,
           never shown to the visitor: it names configuration they cannot fix. */
        const text = await response.text().catch(() => "");
        throw new OAuthError(
            "OAUTH_EXCHANGE_FAILED",
            `Facebook refused the authorization code (${response.status}). ${text.slice(0, 300)}`.trim(),
            502
        );
    }

    const json = (await response.json().catch(() => ({}))) as Partial<FacebookToken>;
    if (!json.access_token) {
        throw new OAuthError("OAUTH_EXCHANGE_FAILED", "Facebook returned no access token.", 502);
    }
    return json as FacebookToken;
};

/* ------------------------------------------------------- token inspection */

export type FacebookTokenInspection = {
    app_id?: string;
    is_valid?: boolean;
    user_id?: string;
    expires_at?: number;
};

/**
 * The answer /debug_token has to give before the token is used.
 *
 * `app_id` is the important one: a token minted for a different application would otherwise be a way
 * to present somebody else's identity to this one. This is checked here rather than trusted, and it is
 * a pure function so the rule is testable on its own.
 */
export const verifyTokenInspection = (
    data: FacebookTokenInspection | undefined,
    appId: string
): string => {
    if (!data || typeof data !== "object") {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "Facebook did not describe the access token.");
    }
    if (data.is_valid === false) {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "The Facebook access token is not valid.");
    }
    if (String(data.app_id ?? "") !== appId) {
        throw new OAuthError(
            "OAUTH_INVALID_TOKEN",
            "The Facebook access token was issued to a different application."
        );
    }
    const userId = String(data.user_id ?? "").trim();
    if (!userId) {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "The Facebook access token names no account.");
    }
    return userId;
};

/**
 * Asks Facebook whether the token is real, current, and ours.
 *
 * The app access token (`app_id|app_secret`) is what authorises the question; it stays on the server.
 */
export const inspectFacebookToken = async (
    config: FacebookConfig,
    input: { accessToken: string },
    fetchImpl: typeof fetch = fetch
): Promise<string> => {
    const url = graphUrl(config, "debug_token", {
        input_token: input.accessToken,
        access_token: `${config.appId}|${config.appSecret}`,
    });

    const response = await fetchImpl(url);
    if (!response.ok) {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "Facebook could not describe the access token.", 502);
    }

    const json = (await response.json().catch(() => ({}))) as { data?: FacebookTokenInspection };
    return verifyTokenInspection(json.data, config.appId);
};

/* --------------------------------------------------------------- profile */

export type FacebookProfile = {
    id?: string;
    name?: string;
    first_name?: string;
    last_name?: string;
    email?: string;
};

/** What a verified Facebook hand-off hands to the rest of the application. */
export type FacebookIdentity = {
    subject: string;
    email: string;
    firstName: string;
    lastName: string;
    displayName: string;
};

const AT_LEAST_ONE_NAME_PART = /\S/;

/**
 * Turns the Graph profile into an identity, or refuses it.
 *
 * A missing or malformed address is a refusal, not a placeholder: `public.users.email` is unique and
 * is what the office contacts people on, so inventing one would create an account nobody can use.
 */
export const parseFacebookProfile = (profile: FacebookProfile | undefined): FacebookIdentity => {
    if (!profile || typeof profile !== "object") {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "Facebook returned no profile.");
    }

    const subject = String(profile.id ?? "").trim();
    if (!subject) {
        throw new OAuthError("OAUTH_INVALID_TOKEN", "Facebook returned no stable account id.");
    }

    const email = String(profile.email ?? "").trim().toLowerCase();
    if (!email) {
        throw new OAuthError(
            "OAUTH_NO_EMAIL",
            "Facebook did not share an email address. Confirm the address on Facebook, allow it when asked, and try again.",
            403
        );
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        throw new OAuthError("OAUTH_NO_EMAIL", "Facebook returned an address that is not an email address.", 403);
    }

    const given = String(profile.first_name ?? "").trim();
    const family = String(profile.last_name ?? "").trim();
    const display = String(profile.name ?? "").trim().replace(/\s+/g, " ");

    /* Facebook allows a single-word name, exactly like Google - the surname then stays empty and the
       completion portal asks for it, because `public.users.last_name` is NOT NULL. */
    let firstName = given;
    let lastName = family;
    if (!firstName && !lastName) {
        const parts = display ? display.split(" ") : [];
        firstName = parts.length > 1 ? parts.slice(0, -1).join(" ") : (parts[0] ?? "");
        lastName = parts.length > 1 ? parts[parts.length - 1] : "";
    }
    if (!AT_LEAST_ONE_NAME_PART.test(firstName)) firstName = "";

    return {
        subject,
        email,
        firstName,
        lastName,
        displayName: display || [firstName, lastName].filter(Boolean).join(" "),
    };
};

/** Reads /me. Only the four fields a sign-in needs are requested. */
export const fetchFacebookProfile = async (
    config: FacebookConfig,
    input: { accessToken: string },
    fetchImpl: typeof fetch = fetch
): Promise<FacebookProfile> => {
    const url = graphUrl(config, "me", {
        fields: "id,name,first_name,last_name,email",
        access_token: input.accessToken,
    });

    const response = await fetchImpl(url);
    if (!response.ok) {
        throw new OAuthError("OAUTH_EXCHANGE_FAILED", "Facebook would not return the profile.", 502);
    }
    return ((await response.json().catch(() => ({}))) ?? {}) as FacebookProfile;
};