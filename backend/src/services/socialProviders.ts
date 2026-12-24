import {
    buildAuthorizationUrl as buildGoogleAuthorizationUrl,
    exchangeCodeForTokens,
    fetchGoogleJwks,
    googleConfig,
    verifyGoogleIdToken,
} from "./googleOAuth.js";
import {
    buildFacebookAuthorizationUrl,
    exchangeFacebookCode,
    facebookConfig,
    fetchFacebookProfile,
    inspectFacebookToken,
    parseFacebookProfile,
} from "./facebookOAuth.js";
import {OAuthError} from "./oauthCore.js";
import {splitProviderName} from "../utils/oauthRules.js";

/*
 * The list of sign-in providers, and the one place that knows how to talk to each of them.
 *
 * Everything above this file - the routes, the callback logic, the account rules, the profile portal,
 * the frontend - works with a provider *key* and a normalized identity. Adding a third provider means
 * adding a driver here and a row in `oauth_accounts_provider_check`; it does not mean touching the
 * account rules again.
 *
 * A provider is `enabled` only when its flag is on AND its credentials are present, so a deployment
 * that never configured Facebook serves no Facebook button and answers 503 on its endpoints - exactly
 * the behaviour Google already had.
 */

export type ProviderKey = "google" | "facebook";

export const PROVIDER_KEYS = ["google", "facebook"] as const;

/** The name used in messages and in the UI. Never invented from the key, so "Facebook" stays spelled right. */
export const PROVIDER_LABELS: Record<ProviderKey, string> = {
    google: "Google",
    facebook: "Facebook",
};

export const isProviderKey = (value: unknown): value is ProviderKey =>
    typeof value === "string" && (PROVIDER_KEYS as readonly string[]).includes(value);

export const providerLabel = (key: ProviderKey): string => PROVIDER_LABELS[key];

/** What a provider's status endpoint answers, and what the buttons are drawn from. */
export type ProviderStatus = {
    key: ProviderKey;
    label: string;
    enabled: boolean;
    /* Only while enabled: where the provider sends the browser back to. Useful during setup. */
    redirectUri: string | null;
};

export const providerStatus = (
    key: ProviderKey,
    env: NodeJS.ProcessEnv = process.env
): ProviderStatus => {
    if (key === "google") {
        const config = googleConfig(env);
        return {
            key,
            label: PROVIDER_LABELS[key],
            enabled: config.enabled,
            redirectUri: config.enabled ? config.redirectUri : null,
        };
    }

    const config = facebookConfig(env);
    return {
        key,
        label: PROVIDER_LABELS[key],
        enabled: config.enabled,
        redirectUri: config.enabled ? config.redirectUri : null,
    };
};

export const providerStatuses = (env: NodeJS.ProcessEnv = process.env): ProviderStatus[] =>
    PROVIDER_KEYS.map((key) => providerStatus(key, env));

/** Only the providers that are switched on - what the sign-in screen may show. */
export const enabledProviders = (env: NodeJS.ProcessEnv = process.env): ProviderStatus[] =>
    providerStatuses(env).filter((provider) => provider.enabled);

/**
 * The identity a provider has just proved, normalized.
 *
 * `subject` is the provider's own stable id (`sub` for Google, app-scoped `id` for Facebook). The email
 * is present and non-empty by the time this type exists: an identity without one is refused inside the
 * driver, because an account here is keyed on an address.
 */
export type VerifiedIdentity = {
    provider: ProviderKey;
    subject: string;
    email: string;
    /* Facebook has no such claim; see facebookOAuth.ts for why it is still recorded as confirmed. */
    emailVerified: boolean;
    firstName: string;
    lastName: string;
    displayName: string;
};

/** Builds the URL that starts a hand-off. PKCE and nonce are Google-only; Facebook ignores them. */
export const buildAuthorizationUrl = (
    key: ProviderKey,
    input: { state: string; nonce: string; codeChallenge: string }
): string => {
    if (key === "google") {
        const config = googleConfig();
        if (!config.enabled) throw new OAuthError("OAUTH_DISABLED", "Google sign-in is not configured.", 503);
        return buildGoogleAuthorizationUrl(config, {
            state: input.state,
            nonce: input.nonce,
            codeChallenge: input.codeChallenge,
        });
    }

    const config = facebookConfig();
    if (!config.enabled) throw new OAuthError("OAUTH_DISABLED", "Facebook sign-in is not configured.", 503);
    return buildFacebookAuthorizationUrl(config, {state: input.state});
};

export type HandoffDeps = {
    fetchImpl?: typeof fetch;
    /* Test seam: a key set instead of Google's published one. */
    googleJwks?: Awaited<ReturnType<typeof fetchGoogleJwks>>;
};

/**
 * Turns the authorization code into a verified identity, or throws.
 *
 * This is the only step that knows which provider is in play. What comes out is the same shape either
 * way, so the controller's account decision, status gates and session issuing are written once.
 */
export const completeHandoff = async (
    key: ProviderKey,
    input: { code: string; nonce: string; codeVerifier: string | null; redirectUri?: string },
    deps: HandoffDeps = {}
): Promise<VerifiedIdentity> => {
    const fetchImpl = deps.fetchImpl ?? fetch;

    if (key === "google") {
        const config = googleConfig();
        if (!config.enabled) throw new OAuthError("OAUTH_DISABLED", "Google sign-in is not configured.", 503);
        if (!input.codeVerifier) {
            throw new OAuthError("OAUTH_STATE_INVALID", "That attempt has no PKCE verifier.");
        }

        const tokens = await exchangeCodeForTokens(
            config,
            {code: input.code, codeVerifier: input.codeVerifier},
            fetchImpl
        );

        const claims = await verifyGoogleIdToken({
            idToken: tokens.id_token,
            clientId: config.clientId,
            jwks: deps.googleJwks ?? (await fetchGoogleJwks(fetchImpl)),
            expectedNonce: input.nonce,
        });

        const {firstName, lastName} = splitProviderName(claims);

        return {
            provider: "google",
            subject: claims.sub,
            email: (claims.email as string).trim().toLowerCase(),
            /* verifyGoogleIdToken refuses an unverified address, so reaching here means verified. */
            emailVerified: true,
            firstName,
            lastName,
            displayName: (claims.name ?? "").trim() || [firstName, lastName].filter(Boolean).join(" "),
        };
    }

    const config = facebookConfig();
    if (!config.enabled) throw new OAuthError("OAUTH_DISABLED", "Facebook sign-in is not configured.", 503);

    const token = await exchangeFacebookCode(config, {code: input.code}, fetchImpl);

    /* The token has to be one Facebook minted for this app, and still be valid. */
    await inspectFacebookToken(config, {accessToken: token.access_token}, fetchImpl);

    const profile = await fetchFacebookProfile(config, {accessToken: token.access_token}, fetchImpl);
    const identity = parseFacebookProfile(profile);

    return {
        provider: "facebook",
        subject: identity.subject,
        email: identity.email,
        emailVerified: true,
        firstName: identity.firstName,
        lastName: identity.lastName,
        displayName: identity.displayName,
    };
};