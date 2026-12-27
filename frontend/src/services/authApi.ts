import {fetchShared} from './fetchShared'
/*
 * HTTP client for the backend's /api/auth endpoints.
 *
 * Base URL: `VITE_API_URL` when it is set (for example http://localhost:5000/api), otherwise the
 * relative path `/api`, which the Vite dev server proxies to the Express app (see vite.config.ts).
 * A relative path is deliberate: the browser never needs to know the API's host, so the build works
 * behind a proxy, on a preview URL, and in production without a rebuild.
 */

export type ApiRole = 'super-admin' | 'temple-admin' | 'committee-member' | 'family-user'

/** The user object the API returns - `User.publicUser()` on the server side. */
export type ApiUser = {
    id: string
    role: ApiRole
    firstName: string
    lastName: string
    email: string
    phone: string | null
    templeId: string | null
    templeName: string | null
    templeCode: string | null
    designation: string | null
    designationOther: string | null
    committee: string | null
    committeeOther: string | null
    nic: string | null
    address: string | null
    village: string | null
    district: string | null
    postalCode: string | null
    emailVerified: boolean | null
    emailVerifiedAt: string | null
    status: string
    /** The URL of the uploaded picture (`/uploads/avatar/...`), or null. */
    avatarUrl?: string | null
    createdAt?: string
    updatedAt?: string
}

/** What `POST /api/auth/register` answers with. */
export type EmailVerificationInfo = {
    sent: boolean
    expiresInHours: number
    expiresAt: string
    messageId?: string
    error?: string
    /** Development only (`NODE_ENV !== 'production'`): the link and raw token. */
    verifyUrl?: string
    token?: string
}

export type RegisterResult = {
    success: true
    message: string
    user: ApiUser
    token: string
    emailVerification: EmailVerificationInfo
}

export type LoginResult = {
    success: true
    message: string
    /** True for a Temple Admin whose registration Quick Solutions (PVT) Ltd. has not approved yet. */
    pendingApproval?: boolean
    user: ApiUser
    token: string
    /** What the API did with the "Remember me" box: a long-lived token, or a session-only one. */
    rememberMe?: boolean
    /** ISO timestamp when that token stops working - the client stores it and drops a dead session. */
    expiresAt?: string
}

/*
 * Provider sign-in - Google and Facebook.
 *
 * The browser only ever handles two things: the authorization URL (from `start`) and, on the way back,
 * a single-use code (`exchange`). The provider's tokens, the client secret and the app secret never
 * reach this side of the connection. Every call takes the provider as its first argument, so the
 * screens have one code path rather than one per provider.
 */
export type SocialProviderKey = 'google' | 'facebook'

export type SocialStatus = {
    success: true
    /** False when the deployment has no credentials for this provider: the button is not drawn. */
    enabled: boolean
    provider: SocialProviderKey
    label: string
    redirectUri: string | null
}

/** What GET /api/auth/social/providers answers: which buttons may be drawn, in display order. */
export type SocialProviders = {
    success: true
    providers: { key: SocialProviderKey; label: string; enabled: boolean }[]
}

export type SocialStart = {
    success: true
    provider: SocialProviderKey
    mode: 'login' | 'link'
    /** Send the browser here. It carries state and, for Google, the nonce and the PKCE challenge. */
    authorizationUrl: string
}

export type SocialLinkStatus = {
    success: true
    provider: SocialProviderKey
    label: string
    linked: boolean
    providerEmail: string | null
    linkedAt: string | null
    lastLoginAt: string | null
    enabled: boolean
}

/** What the completion portal reads. The provider's name and email are read-only on the screen. */
export type ProfileCompletionState = {
    success: true
    completed: boolean
    provider: SocialProviderKey | null
    providerLabel: string | null
    providerEmail: string
    providerName: { first: string; last: string }
    missing: string[]
    profile: {
        role: string
        phone: string | null
        templeCode: string | null
        templeName: string | null
        designation: string | null
        designationOther: string | null
        committee: string | null
        committeeOther: string | null
        address: string | null
        village: string | null
        district: string | null
        postalCode: string | null
        nic: string | null
        status: string
    }
}

export type ProfileCompletionSave = {
    success: true
    message: string
    completed: boolean
    missing: string[]
    pendingApproval: boolean
    user: ApiUser
}

export type VerifyResult = {
    success: true
    /** `EMAIL_VERIFIED` the first time, `ALREADY_VERIFIED` on a repeat visit. */
    code: 'EMAIL_VERIFIED' | 'ALREADY_VERIFIED'
    message: string
    user: ApiUser
}

export type ResendResult = {
    success: true
    message: string
    emailVerification?: EmailVerificationInfo
}

/** What `POST /api/auth/forgot-password` answers with. */
export type ForgotPasswordResult = {
    success: true
    message: string
    expiresInMinutes: number
    /** Present only in development (`EXPOSE_VERIFICATION_LINK`): the link and raw token. */
    reset?: {
        sent: boolean
        expiresInMinutes: number
        expiresAt: string
        messageId?: string
        error?: string
        resetUrl?: string
        token?: string
    }
}

export type ResetPasswordResult = {
    success: true
    message: string
    user: ApiUser
}

/** What `GET /api/auth/reset-password/validate` answers with for a link that is still good. */
export type ResetTokenCheck = {
    success: true
    valid: true
    expiresAt: string
    expiresInMinutes: number
}

/** Everything the register form sends. Field names match the server's validator exactly. */
export type RegisterPayload = {
    role: ApiRole
    templeName?: string
    templeCode?: string
    firstName: string
    lastName: string
    email: string
    phone: string
    designation?: string
    designationOther?: string
    committee?: string
    committeeOther?: string
    address?: string
    village?: string
    district?: string
    postalCode?: string
    nic?: string
    password: string
    confirmPassword: string
    agreedToTerms: boolean
}

/*
 * One error type for every failure, so a screen can tell "the field is wrong" (errors), "the
 * account needs confirming" (code) and "the server is not there" (status 0) apart.
 */
export class ApiRequestError extends Error {
    /** HTTP status, or 0 when the request never reached the server. */
    status: number
    /** The API's own code, e.g. EMAIL_NOT_VERIFIED, ACCOUNT_SUSPENDED, TOKEN_EXPIRED. */
    code?: string
    /** Per-field messages from a 400/409 - keyed exactly like the form's fields. */
    errors?: Record<string, string>

    constructor(message: string, status: number, code?: string, errors?: Record<string, string>) {
        super(message)
        this.name = 'ApiRequestError'
        this.status = status
        this.code = code
        this.errors = errors
    }
}


const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

type RequestOptions = {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE'
    body?: unknown
    /** Bearer token for endpoints that need a signed-in user. */
    token?: string | null
}

async function request<T>(path: string, {method = 'POST', body, token}: RequestOptions = {}): Promise<T> {
    let response: Response
    try {
        response = await fetchShared(`${BASE_URL}${path}`, {
            method,
            headers: {
                Accept: 'application/json',
                ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
                ...(token ? {Authorization: `Bearer ${token}`} : {}),
            },
            ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        })
    } catch {
        /* Wrong port, server not started, or offline - not the API's answer, so say so plainly. */
        throw new ApiRequestError(
            'Cannot reach the server. Check that the API is running, then try again.',
            0,
        )
    }

    const data = (await response.json().catch(() => null)) as
        | (Record<string, unknown> & { message?: string; code?: string; errors?: Record<string, string> })
        | null

    if (!response.ok) {
        throw new ApiRequestError(
            data?.message || `Request failed with status ${response.status}.`,
            response.status,
            data?.code,
            data?.errors,
        )
    }

    return data as T
}

export const authApi = {
    /**
     * POST /api/auth/login - JWT plus the signed-in user.
     *
     * `rememberMe` decides how long that token lives: ticked, the person stays signed in for
     * JWT_EXPIRES_IN; unticked, the API mints a session-only token (JWT_SESSION_EXPIRES_IN).
     */
    login: (email: string, password: string, rememberMe = false) =>
        request<LoginResult>('/auth/login', {body: {email, password, rememberMe}}),

    /* --------------------- Google and Facebook sign-in -------------------- */

    /**
     * GET /api/auth/social/providers - one answer for every button on the screen.
     *
     * A provider appears here as enabled only when the deployment has its credentials, so the screens
     * never draw a button that would fail.
     */
    socialProviders: () => request<SocialProviders>('/auth/social/providers', {method: 'GET'}),

    /** GET /api/auth/{provider}/status - the same question for one provider. */
    socialStatus: (provider: SocialProviderKey) =>
        request<SocialStatus>(`/auth/${provider}/status`, {method: 'GET'}),

    /**
     * GET /api/auth/{provider}/start - the URL to send the browser to.
     *
     * `mode: 'link'` attaches the provider to the account in `token`; signing in needs no token at all.
     */
    socialStart: (
        provider: SocialProviderKey,
        options: { mode?: 'login' | 'link'; remember?: boolean; returnTo?: string; token?: string | null } = {},
    ) => {
        const params = new URLSearchParams()
        if (options.mode === 'link') params.set('mode', 'link')
        if (options.remember) params.set('remember', '1')
        if (options.returnTo) params.set('returnTo', options.returnTo)
        const query = params.toString()
        return request<SocialStart>(`/auth/${provider}/start${query ? `?${query}` : ''}`, {
            method: 'GET',
            token: options.token ?? null,
        })
    },

    /**
     * POST /api/auth/{provider}/exchange - the callback's one-time code becomes the normal session.
     *
     * The answer is shaped exactly like a password sign-in, because it is one: same JWT, same
     * pending-approval flag, same expiry.
     */
    socialExchange: (provider: SocialProviderKey, code: string) =>
        request<LoginResult>(`/auth/${provider}/exchange`, {body: {code}}),

    /** GET /api/auth/{provider}/link - what this account has attached. */
    socialLinkStatus: (provider: SocialProviderKey, token: string) =>
        request<SocialLinkStatus>(`/auth/${provider}/link`, {method: 'GET', token}),

    /** DELETE /api/auth/{provider}/link - detach it (refused when it is the only way in). */
    socialUnlink: (provider: SocialProviderKey, token: string) =>
        request<{ success: true; message: string; linked: false }>(`/auth/${provider}/link`, {
            method: 'DELETE',
            token,
        }),

    /* ------------------------ profile completion ------------------------ */

    /** GET /api/auth/profile-completion - the stored details, not a browser draft. */
    profileCompletion: (token: string) =>
        request<ProfileCompletionState>('/auth/profile-completion', {method: 'GET', token}),

    /** PUT /api/auth/profile-completion - validated as a registration, saved against the account. */
    saveProfileCompletion: (token: string, payload: Record<string, unknown>) =>
        request<ProfileCompletionSave>('/auth/profile-completion', {
            method: 'PUT',
            body: payload,
            token,
        }),

    /** POST /api/auth/register - creates the account and sends the confirmation email. */
    register: (payload: RegisterPayload) =>
        request<RegisterResult>('/auth/register', {body: payload}),

    /** GET /api/auth/verify-email?token=… - the emailed link lands here. */
    verifyEmail: (token: string) =>
        request<VerifyResult>(`/auth/verify-email?token=${encodeURIComponent(token)}`, {method: 'GET'}),

    /** POST /api/auth/resend-verification - always answers the same way. */
    resendVerification: (email: string) =>
        request<ResendResult>('/auth/resend-verification', {body: {email}}),

    /**
     * POST /api/auth/forgot-password - always answers the same way, so it cannot be used to find
     * out which addresses are registered.
     */
    forgotPassword: (email: string) =>
        request<ForgotPasswordResult>('/auth/forgot-password', {body: {email}}),

    /**
     * GET /api/auth/reset-password/validate?token=… - is this link still usable?
     *
     * Asked as soon as the reset page opens, so a link that was already used (or has lapsed) shows
     * the matching panel straight away instead of a form that cannot work. Nothing is spent here:
     * only POST .../reset-password does that. Resolves for a good link; throws ApiRequestError with
     * TOKEN_USED / TOKEN_EXPIRED / TOKEN_INVALID / TOKEN_REQUIRED / ACCOUNT_SUSPENDED otherwise.
     */
    validateResetToken: (token: string) =>
        request<ResetTokenCheck>(`/auth/reset-password/validate?token=${encodeURIComponent(token)}`, {
            method: 'GET',
        }),

    /** POST /api/auth/reset-password - spends the single-use token and saves the new password. */
    resetPassword: (token: string, password: string, confirmPassword: string) =>
        request<ResetPasswordResult>('/auth/reset-password', {
            body: {token, password, confirmPassword},
        }),

    /** GET /api/auth/me - refreshes the stored user from the token. */
    me: (token: string) => request<{ success: true; user: ApiUser }>('/auth/me', {method: 'GET', token}),
}
