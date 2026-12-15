/*
 * Session handling for the real API.
 *
 * The screens keep reading a `DemoUser` - the shape every layout, guard and avatar in the app
 * already knows - but it is now built from the API's user object, and the page never sees the
 * password or the token. The token lives beside it in storage so later API calls (temple records,
 * audit log) can send it as a Bearer header.
 *
 * Two stores, as before: "remember me" writes to localStorage, a plain sign-in to sessionStorage.
 * Only one of them holds a session at a time, so a remembered login is not left behind in the tab's
 * storage when the next person signs in without ticking the box.
 */

import type {DemoRole, DemoUser} from '../data/demoUsers'
import {type ApiUser, authApi} from './authApi'

export type LoginCredentials = {
    identifier: string
    password: string
    remember: boolean
}

const USER_KEY = 'tms.session.user'
const TOKEN_KEY = 'tms.session.token'
/* '1' while a Temple Admin's registration is still waiting for Quick Solutions (PVT) Ltd. */
const PENDING_KEY = 'tms.session.pendingApproval'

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
        const {user, token, pendingApproval} = await authApi.login(identifier.trim(), password)
        const session = toSessionUser(user)

        const [local, sessionStore] = stores()
        const target = remember ? local : sessionStore
        const other = remember ? sessionStore : local
        try {
            target.setItem(USER_KEY, JSON.stringify(session))
            target.setItem(TOKEN_KEY, token)
            if (pendingApproval) target.setItem(PENDING_KEY, '1')
            else target.removeItem(PENDING_KEY)
            other.removeItem(USER_KEY)
            other.removeItem(TOKEN_KEY)
            other.removeItem(PENDING_KEY)
        } catch {
            /* private mode - the session still works for this tab */
        }

        return session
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
            const target = found?.store ?? window.sessionStorage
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
                store.removeItem(PENDING_KEY)
            }
        } catch {
            /* nothing to clear */
        }
    },
}