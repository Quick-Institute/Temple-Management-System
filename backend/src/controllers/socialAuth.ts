import type {Request, Response} from "express";
import * as User from "../models/User.js";
import * as Temple from "../models/Temple.js";
import * as OAuth from "../models/OAuthAccount.js";
import ApiError from "../utils/errors.js";
import {hashPassword} from "../utils/password.js";
import {expiresAtFor, hashToken, randomToken, sign} from "../utils/tokens.js";
import {loginPolicy} from "../utils/loginPolicy.js";
import {decideProviderAccount, safeReturnTo,} from "../utils/oauthRules.js";
import {
    EXCHANGE_CODE_TTL_SECONDS,
    hashState,
    OAuthError,
    outcomeForProviderError,
    randomUrlToken,
    STATE_TTL_SECONDS,
} from "../services/oauthCore.js";
import {pkcePair} from "../services/googleOAuth.js";
import {
    buildAuthorizationUrl,
    completeHandoff,
    isProviderKey,
    PROVIDER_KEYS,
    type ProviderKey,
    providerLabel,
    providerStatus,
    providerStatuses,
} from "../services/socialProviders.js";
import {missingProfileFields, profileIsComplete, validateProfileCompletion,} from "../utils/profileCompletion.js";
import type {AuthedRequest} from "../middleware/auth.js";

/*
 * Provider sign-in and sign-up - Google and Facebook.
 *
 * The browser never sees a provider token, and this API never trusts one. The callback verifies the
 * identity (an ID token for Google, an inspected access token plus /me for Facebook), then either finds
 * the account, creates one, or asks the visitor to prove they own the existing account first - and
 * finishes by handing the browser a single-use code that becomes an ordinary application session.
 *
 * Everything here is written once for both providers: the routes carry the provider as a path segment
 * (`/api/auth/google/...`, `/api/auth/facebook/...`), and `completeHandoff` is the only function that
 * knows how to talk to a particular one. The account rules, the status gates and the session issuing
 * are shared, so a Facebook sign-in cannot drift into behaving differently from a Google one.
 *
 * Every response the browser lands on is a redirect back to the frontend with an outcome in the query
 * string (`?code=...` on success, `?error=CODE` otherwise). Failure codes are stable strings, so the
 * screens can say something useful without parsing prose.
 */

const frontendUrl = () => (process.env.FRONTEND_URL ?? "http://localhost:5173").replace(/\/+$/, "");

/** Where the callback page for a provider lives on the frontend. */
const callbackPath = (key: ProviderKey): string => `/auth/${key}/callback`;

/**
 * The provider in the path, or a refusal.
 *
 * `/api/auth/facebook/...` and `/api/auth/google/...` are the only two that exist; anything else is a
 * 404 with a code rather than a 500 further down.
 */
const providerOf = (req: Request): ProviderKey => {
    const raw = String((req.params as { provider?: string }).provider ?? "").toLowerCase();
    if (!isProviderKey(raw)) {
        throw new ApiError(404, `There is no sign-in provider called "${raw || "(none)"}".`, {
            code: "OAUTH_PROVIDER_UNKNOWN",
        });
    }
    return raw;
};

/** The provider in the path, or null - for the callback, which must always redirect somewhere. */
const providerOrNull = (req: Request): ProviderKey | null => {
    const raw = String((req.params as { provider?: string }).provider ?? "").toLowerCase();
    return isProviderKey(raw) ? raw : null;
};

const encode = (key: ProviderKey | null, params: Record<string, string | undefined>): string => {
    const search = new URLSearchParams();
    for (const [name, value] of Object.entries(params)) {
        if (value !== undefined && value !== "") search.set(name, value);
    }
    const query = search.toString();
    /* An unknown provider has no callback page; the sign-in screen is the one place to say so. */
    const path = key ? callbackPath(key) : "/login";
    return `${frontendUrl()}${path}${query ? `?${query}` : ""}`;
};

/**
 * Turns any failure into a code the browser can act on.
 *
 * A provider error body, a stack trace or a database message never reaches the URL: it would end up in
 * history, in a screenshot and in the referrer of the next request.
 */
const failureCode = (error: unknown): string => {
    if (error instanceof OAuthError) return error.code;
    if (error instanceof ApiError) {
        /* loginPolicy's refusals carry a code (ACCOUNT_SUSPENDED, EMAIL_NOT_VERIFIED, ...). */
        return error.code ?? `HTTP_${error.status}`;
    }
    const code = (error as { code?: string } | null)?.code;
    return code ? String(code) : "OAUTH_FAILED";
};

/* --------------------------------------------------------------------------- */
/* GET /api/auth/social/providers - which buttons may be drawn                 */
/* --------------------------------------------------------------------------- */

/*
 * One request answers for both providers, so a screen does not fire two status calls on every visit.
 * Nothing here is secret: a key, a label, and whether the deployment is configured for it.
 */
export const providers = async (_req: Request, res: Response) => {
    const storageReady = await OAuth.storageAvailable().catch(() => false);
    res.json({
        success: true,
        providers: providerStatuses().map(provider => ({...provider, enabled: provider.enabled && storageReady})),
    });
};

/* --------------------------------------------------------------------------- */
/* GET /api/auth/:provider/status - should this button be drawn at all?        */
/* --------------------------------------------------------------------------- */

export const status = async (req: Request, res: Response) => {
    const key = providerOf(req);
    const answer = providerStatus(key);
    const storageReady = await OAuth.storageAvailable().catch(() => false);
    res.json({
        success: true,
        enabled: answer.enabled && storageReady,
        provider: key,
        label: answer.label,
        /* Where the provider will send the browser back to. Useful while setting the console up. */
        redirectUri: answer.redirectUri,
    });
};

/* --------------------------------------------------------------------------- */
/* GET /api/auth/:provider/start - build the URL and remember the attempt      */
/* --------------------------------------------------------------------------- */

/*
 * The attempt is remembered server-side: the CSRF `state` (only its hash), the OIDC `nonce` and - for
 * Google - the PKCE verifier. The browser receives the state inside the authorization URL and nothing
 * else, so there is nothing in a cookie or in local storage for an attacker to swap.
 */
export const start = async (req: AuthedRequest, res: Response) => {
    const key = providerOf(req);
    const label = providerLabel(key);

    if (!providerStatus(key).enabled) {
        throw new ApiError(
            503,
            `${label} sign-in is not switched on for this deployment yet.`,
            {code: "OAUTH_DISABLED"}
        );
    }
    if (!(await OAuth.storageAvailable().catch(() => false))) {
        throw new ApiError(503, `${label} sign-in is unavailable because provider-link storage is not installed.`, {
            code: "OAUTH_STORAGE_UNAVAILABLE",
        });
    }

    const mode = req.query.mode === "link" ? "link" : "login";
    let userId: string | null = null;

    if (mode === "link") {
        /* Linking is an action on an existing account, so it needs that account's session. */
        if (!req.user) throw ApiError.unauthorized(`Sign in before linking a ${label} account.`);
        const existing = await OAuth.findByUser(req.user.id, key);
        if (existing) {
            throw new ApiError(409, `This account is already linked to ${label}.`, {
                code: "OAUTH_ACCOUNT_ALREADY_LINKED",
            });
        }
        userId = req.user.id;
    }

    const state = randomUrlToken();
    const nonce = randomUrlToken();
    /* Google uses PKCE; Facebook's dialog does not accept a code challenge, so nothing is kept. */
    const {verifier, challenge} = key === "google" ? pkcePair() : {verifier: null, challenge: ""};
    const remember = req.query.remember === "1" || req.query.remember === "true";

    await OAuth.createState({
        stateHash: hashState(state),
        provider: key,
        nonce,
        codeVerifier: verifier,
        mode,
        userId,
        returnTo: safeReturnTo(req.query.returnTo),
        remember,
        ttlSeconds: STATE_TTL_SECONDS,
    });

    /* Opportunistic housekeeping: the tables only ever need the attempts still in flight. */
    await OAuth.pruneExpired().catch(() => undefined);

    res.json({
        success: true,
        provider: key,
        mode,
        authorizationUrl: buildAuthorizationUrl(key, {
            state,
            nonce,
            codeChallenge: challenge,
        }),
    });
};

/* --------------------------------------------------------------------------- */
/* GET /api/auth/:provider/callback - the provider sends the browser here      */
/* --------------------------------------------------------------------------- */

export const callback = async (req: Request, res: Response) => {
    const key = providerOrNull(req);
    const label = key ? providerLabel(key) : "That";
    const fail = (code: string, extra: Record<string, string | undefined> = {}) =>
        res.redirect(encode(key, {error: code, ...extra}));

    if (!key) return fail("OAUTH_PROVIDER_UNKNOWN");
    if (!providerStatus(key).enabled) return fail("OAUTH_DISABLED");
    if (!(await OAuth.storageAvailable().catch(() => false))) return fail("OAUTH_STORAGE_UNAVAILABLE");

    const state = typeof req.query.state === "string" ? req.query.state : "";
    const providerError = typeof req.query.error === "string" ? req.query.error : "";

    try {
        /*
         * A cancelled consent screen arrives as `error=access_denied` with the state still attached.
         * The attempt is used up either way - a state must never survive its own round trip.
         */
        if (providerError) {
            if (state) await OAuth.consumeState(hashState(state));
            return fail(outcomeForProviderError(providerError));
        }

        if (!state) return fail("OAUTH_STATE_INVALID");

        const attempt = await OAuth.consumeState(hashState(state));
        if (!attempt) {
            /* Unknown, already used, or older than ten minutes. All three are the same refusal. */
            return fail("OAUTH_STATE_INVALID");
        }

        /*
         * A state belongs to the provider that issued it. Without this check a Google attempt could be
         * replayed against the Facebook callback (or the reverse) by editing the path.
         */
        if (attempt.provider !== key) return fail("OAUTH_STATE_INVALID");

        const code = typeof req.query.code === "string" ? req.query.code : "";
        if (!code) return fail("OAUTH_EXCHANGE_FAILED");

        /* From here on the identity is verified by the provider's own driver. */
        const identity = await completeHandoff(key, {
            code,
            nonce: attempt.nonce,
            codeVerifier: attempt.codeVerifier,
        });

        if (attempt.mode === "link") {
            return await finishLink(res, key, attempt, identity);
        }

        const accountForSubject = await OAuth.findByProviderSubject(key, identity.subject);
        const userByEmail = identity.email ? await User.findByEmail(identity.email) : undefined;
        const linkForThatUser = userByEmail
            ? await OAuth.findByUser(userByEmail.id, key)
            : undefined;

        const decision = decideProviderAccount({
            providerAccountId: identity.subject,
            accountForSubject,
            userByEmail,
            linkForThatUser,
            providerLabel: label,
        });

        if (decision.action === "link-required") {
            /*
             * Somebody already has this address. Signing them in here would be silent account takeover;
             * instead they are sent back to sign in with their own credentials and may link afterwards.
             */
            return fail("OAUTH_ACCOUNT_LINK_REQUIRED", {
                next: attempt.returnTo ?? undefined,
                provider: key,
            });
        }

        let user: User.UserRow | undefined;

        if (decision.action === "sign-in") {
            const linkedUserId = accountForSubject?.userId;
            user = linkedUserId ? await User.findById(linkedUserId) : undefined;
            if (!user) return fail("OAUTH_ACCOUNT_NOT_LINKED");
            if (accountForSubject) await OAuth.touchLastLogin(accountForSubject.id);
        } else {
            user = await User.createFromProvider({
                role: "family-user",
                /* A provider that returned no usable given name still has to produce a row. */
                firstName: identity.firstName || label,
                lastName: identity.lastName,
                email: identity.email,
                displayName: identity.displayName || identity.email,
                passwordHash: await hashPassword(randomToken()),
            });

            await OAuth.link({
                userId: user.id,
                provider: key,
                providerAccountId: identity.subject,
                providerEmail: identity.email,
                providerEmailVerified: identity.emailVerified,
            });
        }

        /*
         * The same gate as the password form: a suspended, rejected or inactive account is refused,
         * and an address the provider has not confirmed never got this far. A pending Temple Admin is
         * allowed in with `pendingApproval`, exactly as after a password sign-in.
         */
        loginPolicy(user);

        /* A single-use, two-minute code - never the session token itself, which would sit in the
           address bar and in history. */
        const exchangeCode = randomToken();
        await OAuth.createExchangeCode({
            codeHash: hashToken(exchangeCode),
            userId: user.id,
            remember: attempt.remember,
            ttlSeconds: EXCHANGE_CODE_TTL_SECONDS,
        });

        return res.redirect(
            encode(key, {code: exchangeCode, next: attempt.returnTo ?? undefined})
        );
    } catch (error) {
        return fail(failureCode(error));
    }
};

/** Attaches a verified provider identity to the account that started the link. */
const finishLink = async (
    res: Response,
    key: ProviderKey,
    attempt: OAuth.OAuthStateRow,
    identity: { subject: string; email: string; emailVerified: boolean }
) => {
    if (!attempt.userId) {
        return res.redirect(encode(key, {error: "OAUTH_STATE_INVALID"}));
    }

    const user = await User.findById(attempt.userId);
    if (!user) return res.redirect(encode(key, {error: "OAUTH_STATE_INVALID"}));

    const existing = await OAuth.findByProviderSubject(key, identity.subject);
    if (existing && existing.userId !== user.id) {
        return res.redirect(encode(key, {error: "OAUTH_ACCOUNT_ALREADY_LINKED"}));
    }

    const linked = await OAuth.link({
        userId: user.id,
        provider: key,
        providerAccountId: identity.subject,
        providerEmail: identity.email,
        providerEmailVerified: identity.emailVerified,
    });
    if (!linked) return res.redirect(encode(key, {error: "OAUTH_ACCOUNT_ALREADY_LINKED"}));

    return res.redirect(encode(key, {linked: "1", next: attempt.returnTo ?? undefined}));
};

/* --------------------------------------------------------------------------- */
/* POST /api/auth/:provider/exchange - the code becomes a normal session       */
/* --------------------------------------------------------------------------- */

export const exchange = async (req: Request, res: Response) => {
    const key = providerOrNull(req);
    if (!key) {
        throw new ApiError(404, "There is no such sign-in provider.", {code: "OAUTH_PROVIDER_UNKNOWN"});
    }
    if (!(await OAuth.storageAvailable().catch(() => false))) {
        throw new ApiError(503, "Provider sign-in is unavailable because provider-link storage is not installed.", {
            code: "OAUTH_STORAGE_UNAVAILABLE",
        });
    }

    const code = typeof req.body?.code === "string" ? req.body.code.trim() : "";
    if (!code) throw ApiError.badRequest("Validation failed.", {code: "The sign-in code is missing."});

    const redeemed = await OAuth.consumeExchangeCode(hashToken(code));
    if (!redeemed) {
        throw new ApiError(
            400,
            "This sign-in link has been used already or has expired. Please start again.",
            {code: "OAUTH_CODE_INVALID"}
        );
    }

    const user = await User.findById(redeemed.userId);
    if (!user) throw ApiError.unauthorized("That account no longer exists.");

    /* Same rules as the password form - the session that comes out is identical either way. */
    const {pendingApproval} = loginPolicy(user);

    res.json({
        success: true,
        provider: key,
        message: pendingApproval
            ? "Signed in. Your account is waiting for approval from Quick Solutions (PVT) Ltd."
            : "Signed in.",
        pendingApproval,
        user: User.publicUser(user),
        token: sign({id: user.id, email: user.email, role: user.role}, redeemed.remember),
        rememberMe: redeemed.remember,
        expiresAt: expiresAtFor(redeemed.remember),
    });
};

/* --------------------------------------------------------------------------- */
/* GET|DELETE /api/auth/:provider/link - what this account has attached        */
/* --------------------------------------------------------------------------- */

export const linkStatus = async (req: AuthedRequest, res: Response) => {
    const key = providerOf(req);
    if (!req.user) throw ApiError.unauthorized("Sign in first.");
    if (!(await OAuth.storageAvailable().catch(() => false))) {
        throw new ApiError(503, "Provider-link storage is not installed.", {code: "OAUTH_STORAGE_UNAVAILABLE"});
    }

    const link = await OAuth.findByUser(req.user.id, key);
    res.json({
        success: true,
        provider: key,
        label: providerLabel(key),
        linked: Boolean(link),
        providerEmail: link?.providerEmail ?? null,
        linkedAt: link?.createdAt ?? null,
        lastLoginAt: link?.lastLoginAt ?? null,
        enabled: providerStatus(key).enabled,
    });
};

export const unlink = async (req: AuthedRequest, res: Response) => {
    const key = providerOf(req);
    const label = providerLabel(key);
    if (!req.user) throw ApiError.unauthorized("Sign in first.");
    if (!(await OAuth.storageAvailable().catch(() => false))) {
        throw new ApiError(503, "Provider-link storage is not installed.", {code: "OAUTH_STORAGE_UNAVAILABLE"});
    }

    const user = await User.findById(req.user.id);
    if (!user) throw ApiError.notFound("User not found.");

    /*
     * An account with no password cannot lose its only way in. It sets a password first - the
     * forgot-password link does that, because the address is already confirmed.
     */
    if (!user.password_hash) {
        throw new ApiError(
            409,
            `Set a password before removing ${label} - otherwise there would be no way to sign in.`,
            {code: "OAUTH_ONLY_LOGIN_METHOD"}
        );
    }

    const removed = await OAuth.unlink(user.id, key);
    if (!removed) {
        throw new ApiError(404, `This account is not linked to ${label}.`, {
            code: "OAUTH_ACCOUNT_NOT_LINKED",
        });
    }

    res.json({
        success: true,
        provider: key,
        message: `${label} has been disconnected from this account.`,
        linked: false,
    });
};

/* --------------------------------------------------------------------------- */
/* GET|PUT /api/auth/profile-completion - the portal's data, stored server-side */
/* --------------------------------------------------------------------------- */

/**
 * What the portal shows.
 *
 * The provider's name and email are returned read-only, together with what the chosen role still
 * needs. Nothing here comes from the browser: it is the account row plus its provider link.
 */
export const readProfileCompletion = async (req: AuthedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Sign in first.");

    const user = await User.findById(req.user.id);
    if (!user) throw ApiError.notFound("User not found.");

    /* Whichever provider created the account - the portal is not tied to one of them. */
    const link = await OAuth.findAnyForUser(user.id);

    res.json({
        success: true,
        completed: profileIsComplete(user),
        provider: link?.provider ?? null,
        providerLabel: link ? providerLabel(link.provider) : null,
        /* Read-only on the portal. */
        providerEmail: user.email,
        providerName: {first: user.first_name, last: user.last_name},
        /* What this role still needs - the same list the banner uses. */
        missing: missingProfileFields(user),
        profile: {
            role: user.role,
            phone: user.phone,
            templeCode: user.temple_code,
            templeName: user.temple_name,
            designation: user.designation,
            designationOther: user.designation_other,
            committee: user.committee_name,
            committeeOther: user.custom_committee_name,
            address: user.address,
            village: user.village,
            district: user.district,
            postalCode: user.postal_code,
            nic: user.nic,
            status: user.status,
        },
    });
};

/**
 * Saves the portal.
 *
 * The request is validated as a registration - same roles, same district list, same NIC and postal
 * rules - because a provider account must not be able to hold a record the public form would refuse.
 * What it cannot do: change the confirmed name or email, or award a privileged role.
 */
export const saveProfileCompletion = async (req: AuthedRequest, res: Response) => {
    if (!req.user) throw ApiError.unauthorized("Sign in first.");

    const user = await User.findById(req.user.id);
    if (!user) throw ApiError.notFound("User not found.");

    const body = (req.body ?? {}) as Record<string, unknown>;
    const roleHint = typeof body.role === "string" ? body.role.trim() : "";

    /* committee-member / family-user join an existing temple. The code is looked up first, so the
       temple's own name is what validation sees - the person never spells it. */
    const codeHint = typeof body.templeCode === "string" ? body.templeCode.trim().toUpperCase() : "";
    const temple =
        roleHint && roleHint !== "temple-admin" && codeHint
            ? await Temple.findByCode(codeHint)
            : undefined;

    const link = await OAuth.findAnyForUser(user.id);

    const outcome = validateProfileCompletion(
        body,
        {
            email: user.email,
            storedFirstName: user.first_name,
            storedLastName: user.last_name,
            providerLabel: link ? providerLabel(link.provider) : undefined,
        },
        {templeName: temple?.name}
    );

    if (!outcome.ok) {
        throw ApiError.badRequest("Validation failed.", outcome.errors);
    }

    const data = outcome.data;

    let templeId: string | null = null;
    let templeName: string | null = null;
    if (data.role !== "temple-admin") {
        if (!temple) {
            throw ApiError.badRequest("Validation failed.", {
                templeCode: "Temple code not found. Check the code or pick a temple from GET /api/temples.",
            });
        }
        const availability = (temple as { availability?: string }).availability ?? "available";
        if (["suspended", "rejected", "pending"].includes(availability)) {
            throw ApiError.badRequest("Validation failed.", {
                templeCode: "That temple is not accepting registrations at the moment.",
            });
        }
        templeId = temple.id;
        templeName = temple.name;
    }

    /* Ten digits, one owner - as the register form enforces. */
    const phoneOwner = await User.findByPhone(data.phone);
    if (phoneOwner && phoneOwner.id !== user.id) {
        throw ApiError.conflict("An account with this phone number already exists.", {
            phone: "This phone number is already registered to another account.",
        });
    }

    if (data.nic) {
        const nicOwner = await User.findByNic(data.nic);
        if (nicOwner && nicOwner.id !== user.id) {
            throw ApiError.conflict("An account with this NIC already exists.", {
                nic: "This NIC is already registered to another account.",
            });
        }
    }

    const completed = missingProfileFields({
        role: data.role,
        phone: data.phone,
        designation: data.designation,
        temple_id: templeId,
        village: data.village,
        district: data.district,
        postal_code: data.postalCode,
        address: data.address,
        nic: data.nic,
        committee_name: data.committee,
    }).length === 0;

    const updated = await User.saveProfileCompletion(user.id, {
        role: data.role,
        phone: data.phone,
        /* Only when the provider gave us no surname and the portal supplied one. */
        lastName: user.last_name ? undefined : data.lastName,
        templeId,
        templeName,
        templeCode: data.templeCode,
        designation: data.designation,
        designationOther: data.designationOther,
        committee: data.committee,
        committeeOther: data.committeeOther,
        nic: data.nic,
        address: data.address,
        village: data.village,
        district: data.district,
        postalCode: data.postalCode,
        /* A Temple Admin applicant waits for the office, whichever screen they arrived from. */
        status: data.role === "temple-admin" ? "pending" : undefined,
        profileCompleted: completed,
    });

    if (!updated) throw ApiError.notFound("User not found.");

    res.json({
        success: true,
        message: data.role === "temple-admin"
            ? "Details saved. Your Temple Admin request is waiting for approval from Quick Solutions (PVT) Ltd."
            : "Details saved.",
        completed,
        missing: missingProfileFields(updated),
        pendingApproval: data.role === "temple-admin" && updated.status === "pending",
        user: User.publicUser(updated),
    });
};

/* Re-exported so a route file can describe the surface without importing the registry itself. */
export {PROVIDER_KEYS};
