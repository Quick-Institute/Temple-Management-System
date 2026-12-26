/*
 * Session handling for the real API.
 *
 * The screens keep reading a `DemoUser` - the shape every layout, guard and avatar in the app
 * already knows - but it is now built from the API's user object, and the page never sees the
 * password or the token. The token lives beside it in storage so later API calls (temple records,
 * audit log) can send it as a Bearer header.
 *
 * One store, shared by every tab: localStorage. A plain sign-in used to be written to sessionStorage,
 * which belongs to a single tab - so opening a second tab and typing the address showed the sign-in
 * screen even though the person was still signed in. "Remember me" now changes the token's lifetime
 * (the API issues a longer one) and the pre-filled box, not where the session is kept. The tab's own
 * storage is still read, so a session written by an older build is not orphaned, and it is cleared
 * whenever a new session is saved.
 *
 * Signing out clears both, and the tabs watch each other: `storage` events tell the other tabs, so a
 * sign-out in one closes the others instead of leaving them on a dashboard whose every call is
 * refused.
 */

import type {DemoRole, DemoUser} from '../data/demoUsers'
import {type ApiUser, authApi, type SocialProviderKey} from './authApi'

export type LoginCredentials = {
    identifier: string
    password: string
    remember: boolean
}

const USER_KEY = 'tms.session.user'
const TOKEN_KEY = 'tms.session.token'
/* When the API says this token stops working - a stored session past it is dropped, not trusted. */
const EXPIRES_KEY = 'tms.session.expiresAt'
/* '1' while a Temple Admin's registration is still waiting for Quick Solutions (PVT) Ltd. */
const PENDING_KEY = 'tms.session.pendingApproval'
/* '1' when the session was started with "Remember me" ticked - read back when the session is rewritten. */
const REMEMBERED_KEY = 'tms.session.remembered'
/*
 * The "Remember me" answer itself, so the box comes back ticked the next time this browser opens the
 * sign-in screen instead of resetting to empty and quietly shortening the next session. It holds no
 * account information - a '1' or a '0'.
 */
const REMEMBER_KEY = 'tms.login.remember'

/** The API's four roles onto the six the screens were designed around. */
const ROLE_BY_API: Record<ApiUser['role'], DemoRole> = {
    'super-admin': 'superAdmin',
    'temple-admin': 'templeAdmin',
    'committee-member': 'committeeRepresentative',
    'family-user': 'family',
}

const ROLE_LABEL: Record<DemoRole, string> = {
    superAdmin: 'Super Administrator',
    templeAdmin: 'Temple Admin',
    coAdmin: 'Co-Administrator',
    committeeRepresentative: 'Committee Representative',
    religiousRepresentative: 'Religious Representative',
    family: 'Family Member',
}

/** "Nimal Perera" -> "NP". Falls back to the first two letters of whatever there is. */
const initialsOf = (first: string, last: string, fallback: string) => {
    const letters = `${first.trim().charAt(0)}${last.trim().charAt(0)}`.trim()
    if (letters) return letters.toUpperCase()
    return fallback.trim().slice(0, 2).toUpperCase()
}

/**
 * A committee member who registers as the temple's religious representative should not be shown
 * the committee wording, so the designation decides between the two roles the API folds together.
 */
const roleOf = (user: ApiUser): DemoRole => {
    if (user.role === 'committee-member') {
        const designation = `${user.designation ?? ''} ${user.designationOther ?? ''}`.toLowerCase()
        if (designation.includes('religious')) return 'religiousRepresentative'
    }
    return ROLE_BY_API[user.role]
}

/** The API user, in the shape the rest of the app reads. */
export const toSessionUser = (user: ApiUser): DemoUser => {
    const role = roleOf(user)
    const name = `${user.firstName} ${user.lastName}`.trim()

    return {
        id: user.id,
        identifier: user.email,
        name,
        shortName: name,
        role,
        roleLabel: ROLE_LABEL[role],
        designation:
            user.designation === 'Other' && user.designationOther
                ? user.designationOther
                : user.designation ?? ROLE_LABEL[role],
        initials: initialsOf(user.firstName, user.lastName, name),
        /* Carried in the session so every avatar in every shell can draw the same picture at once. */
        avatarUrl: user.avatarUrl ?? null,
        templeName: user.templeName ?? 'Temple not set',
        templeId: user.templeId ?? '',
        templeCode: user.templeCode ?? '',
        contactNumber: user.phone ?? '',
    }
}

const stores = () => [window.localStorage, window.sessionStorage]

const readStored = () => {
    try {
        for (const store of stores()) {
            const raw = store.getItem(USER_KEY)
            if (raw) return {user: JSON.parse(raw) as DemoUser, store}
        }
    } catch {
        /* private mode, or something else wrote to the key */
    }
    return null
}

/** The stored expiry timestamp, or null. */
const readExpiry = (): string | null => {
    try {
        for (const store of stores()) {
            const value = store.getItem(EXPIRES_KEY)
            if (value) return value
        }
    } catch {
        /* private mode */
    }
    return null
}

/** True when the stored token says it is past its own expiry. Missing timestamp counts as alive. */
const storedExpired = (): boolean => {
    const value = readExpiry()
    if (!value) return false
    const at = Date.parse(value)
    return Number.isFinite(at) && at <= Date.now()
}

/**
 * Saves the session where every tab can see it.
 *
 * It goes to localStorage whatever the checkbox said, because a session only belongs to one tab if it
 * lives in sessionStorage - and then a second tab, or a link opened from an email, lands on the
 * sign-in screen. "Remember me" still decides how long the token lasts (the API issues a short-lived
 * one for a plain sign-in), and `expiresAt` is kept here so a token that has run out is not shown as
 * signed in even before the API is asked.
 */
const writeSession = (
    session: DemoUser,
    token: string,
    remember: boolean,
    extra: { expiresAt?: string; pendingApproval?: boolean } = {},
): void => {
    const [local, sessionStore] = stores()
    try {
        local.setItem(USER_KEY, JSON.stringify(session))
        local.setItem(TOKEN_KEY, token)
        local.setItem(REMEMBERED_KEY, remember ? '1' : '0')
        if (extra.expiresAt) local.setItem(EXPIRES_KEY, extra.expiresAt)
        else local.removeItem(EXPIRES_KEY)
        if (extra.pendingApproval) local.setItem(PENDING_KEY, '1')
        else local.removeItem(PENDING_KEY)
        /* A copy left in the tab by an older build must not outlive this answer. */
        sessionStore.removeItem(USER_KEY)
        sessionStore.removeItem(TOKEN_KEY)
        sessionStore.removeItem(EXPIRES_KEY)
        sessionStore.removeItem(PENDING_KEY)
    } catch {
        /* private mode - the session still works for this tab */
    }
}

/** The stored "Remember me" choice - false until the box has been used once. */
const readRememberChoice = (): boolean => {
    try {
        return window.localStorage.getItem(REMEMBER_KEY) === '1'
    } catch {
        /* private mode */
    }
    return false
}

/** Remembers the box for next time. No account data, just the choice. */
const writeRememberChoice = (remember: boolean): void => {
    try {
        window.localStorage.setItem(REMEMBER_KEY, remember ? '1' : '0')
    } catch {
        /* private mode */
    }
}

export const authService = {
    /**
     * Signs in through POST /api/auth/login.
     *
     * The API answers one message for a wrong password and an unknown address (it will not say
     * which), 403 EMAIL_NOT_VERIFIED when the address was never confirmed, and 403
     * ACCOUNT_SUSPENDED for a suspended account. All three surface as an ApiRequestError, so the
     * sign-in screen can offer the right next step.
     */
    login: async ({identifier, password, remember}: LoginCredentials): Promise<DemoUser> => {
        const {user, token, pendingApproval, expiresAt} = await authApi.login(
            identifier.trim(),
            password,
            remember,
        )
        const session = toSessionUser(user)
        writeSession(session, token, remember, {expiresAt, pendingApproval})
        /* The box keeps its last answer for the next visit. */
        writeRememberChoice(remember)
        return session
    },

    /**
     * Finishes a Google sign-in.
     *
     * The callback page holds a one-time code - not a Google token, and not the session - and swaps it
     * here for exactly the same session a password sign-in produces. Everything after this call is
     * unaware of which route the person came in by.
     */
    /**
     * Finishes a provider sign-in with the callback's one-time code.
     *
     * Google and Facebook end here identically: the API has already verified who the person is and
     * issued the application's own token, exactly as the password form does.
     */
    socialSignIn: async (provider: SocialProviderKey, code: string): Promise<DemoUser> => {
        const {user, token, pendingApproval, expiresAt, rememberMe} = await authApi.socialExchange(provider, code)
        const session = toSessionUser(user)
        writeSession(session, token, Boolean(rememberMe), {expiresAt, pendingApproval})
        return session
    },

    /**
     * Re-checks a stored session once, when the app starts.
     *
     * This is the other half of "Remember me": a remembered token that expired - or an account
     * deactivated since last time - is dropped here, instead of leaving the person on a dashboard
     * whose every request fails. An unreachable API is not a sign-out; the session is kept.
     */
    restore: async (): Promise<DemoUser | null> => {
        const stored = readStored()
        const token = authService.token()
        if (!stored || !token) return stored?.user ?? null

        if (storedExpired()) {
            authService.signOut()
            return null
        }

        try {
            const {user} = await authApi.me(token)
            const session = toSessionUser(user)
            const remembered = window.localStorage.getItem(REMEMBERED_KEY) === '1'
            writeSession(session, token, remembered, {
                expiresAt: readExpiry() ?? undefined,
                pendingApproval: authService.pendingApproval(),
            })
            return session
        } catch (error) {
            /* 401/403: the token is no longer good. Anything else (offline, 5xx) keeps the session. */
            const status = (error as { status?: number }).status ?? 0
            if (status === 401 || status === 403) {
                /*
                 * Say why. A remembered session that disappears is otherwise indistinguishable from
                 * "Remember me is broken": the usual reason is a token signed with a different
                 * JWT_SECRET than the server is running now, which happens after switching .env files
                 * or restarting against another build.
                 */
                console.warn(
                    '[session] The API would not accept the stored token (HTTP ' + status + '), so it was cleared. ' +
                    'Sign in again - if this repeats, check that JWT_SECRET has not changed.',
                )
                authService.signOut()
                return null
            }
            return stored.user
        }
    },

    /**
     * Rewrites the session after the Settings page saves the profile.
     *
     * The top bar reads the name, the initials and the role label out of this record, so the saved
     * answer replaces it in whichever store holds the session - and it therefore survives a reload.
     */
    replace: (user: ApiUser): DemoUser => {
        const session = toSessionUser(user)
        const found = readStored()
        try {
            const target = found?.store ?? window.localStorage
            target.setItem(USER_KEY, JSON.stringify(session))
        } catch {
            /* private mode - the in-memory session still updates */
        }
        return session
    },

    /** The signed-in user for this tab, or null. */
    current: (): DemoUser | null => readStored()?.user ?? null,

    /** The JWT to send as `Authorization: Bearer …`, or null. */
    token: (): string | null => {
        try {
            for (const store of stores()) {
                const token = store.getItem(TOKEN_KEY)
                if (token) return token
            }
        } catch {
            /* private mode */
        }
        return null
    },

    /**
     * The last "Remember me" answer, for the sign-in screen's initial state.
     *
     * Read from storage rather than held in memory, so the box comes back ticked after a reload and
     * every tab agrees.
     */
    rememberChoice: (): boolean => readRememberChoice(),

    /**
     * True while the signed-in Temple Admin is still waiting for Quick Solutions (PVT) Ltd. to approve the
     * registration. Every operation is refused by the API until then; the shell says so in a banner.
     */
    pendingApproval: (): boolean => {
        try {
            for (const store of stores()) {
                if (store.getItem(PENDING_KEY)) return true
            }
        } catch {
            /* private mode */
        }
        return false
    },

    signOut: () => {
        try {
            for (const store of stores()) {
                store.removeItem(USER_KEY)
                store.removeItem(TOKEN_KEY)
                store.removeItem(EXPIRES_KEY)
                store.removeItem(PENDING_KEY)
                store.removeItem(REMEMBERED_KEY)
            }
        } catch {
            /* nothing to clear */
        }
    },
}