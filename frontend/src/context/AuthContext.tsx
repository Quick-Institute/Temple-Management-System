import {createContext, type ReactNode, useContext, useEffect, useMemo, useState} from 'react'
import {authService, type LoginCredentials} from '../services/authService'
import type {ApiUser, SocialProviderKey} from '../services/authApi'
import {clearDraft} from '../data/profileCompletion'
import type {DemoUser} from '../data/demoUsers'

type AuthContextValue = {
    isSigningIn: boolean
    /** The signed-in user (built from the API's answer), or null before sign-in. */
    user: DemoUser | null
    /** The JWT for this session - pass it as a Bearer header for protected endpoints. */
    token: string | null
    /** A Temple Admin signs in before approval; every operation is refused until it comes. */
    pendingApproval: boolean
    signIn: (credentials: LoginCredentials) => Promise<DemoUser>
    /**
     * Finishes a Google or Facebook sign-in with the callback's one-time code.
     *
     * It produces the same session as `signIn`: the screens and guards cannot tell the two apart.
     */
    signInWithProvider: (provider: SocialProviderKey, code: string) => Promise<DemoUser>
    signOut: () => void
    /** Replaces the session user after the Settings page saves a new name or phone number. */
    applyProfile: (profile: ApiUser) => void
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined)

export const AuthProvider = ({children}: { children: ReactNode }) => {
    const [isSigningIn, setIsSigningIn] = useState(false)
    const [user, setUser] = useState<DemoUser | null>(() => authService.current())
    const [token, setToken] = useState<string | null>(() => authService.token())
    const [pendingApproval, setPendingApproval] = useState(() => authService.pendingApproval())

    /*
     * One check per page load: the stored session is confirmed against the API. A token that has
     * expired, or an account suspended since last time, is cleared here rather than letting the
     * person walk around a dashboard whose every request is refused. Offline keeps the session.
     */
    useEffect(() => {
        let cancelled = false
        void authService.restore().then((restored) => {
            if (cancelled) return
            setUser(restored)
            setToken(authService.token())
            setPendingApproval(authService.pendingApproval())
        })
        return () => {
            cancelled = true
        }
    }, [])

    /*
     * Tabs share one session, so they have to agree about it. Signing in, refreshing the profile or
     * signing out in another tab arrives here as a `storage` event; without this listener the tab in
     * front keeps drawing a dashboard for an account that has just signed out, and keeps sending a
     * token the API has stopped accepting.
     */
    useEffect(() => {
        const onStorage = (event: StorageEvent) => {
            /* Only the session keys matter - the rail's fold state and language also live here. */
            if (event.key && !event.key.startsWith('tms.session.')) return
            setUser(authService.current())
            setToken(authService.token())
            setPendingApproval(authService.pendingApproval())
        }
        window.addEventListener('storage', onStorage)
        return () => window.removeEventListener('storage', onStorage)
    }, [])

    const value = useMemo<AuthContextValue>(() => ({
        isSigningIn,
        user,
        token,
        pendingApproval,
        signIn: async (credentials) => {
            setIsSigningIn(true)
            try {
                /* Throws an ApiRequestError when the API refuses - the screen shows its message. */
                const signedIn = await authService.login(credentials)
                setUser(signedIn)
                setToken(authService.token())
                setPendingApproval(authService.pendingApproval())
                return signedIn
            } finally {
                setIsSigningIn(false)
            }
        },
        signInWithProvider: async (provider, code) => {
            setIsSigningIn(true)
            try {
                const signedIn = await authService.socialSignIn(provider, code)
                setUser(signedIn)
                setToken(authService.token())
                setPendingApproval(authService.pendingApproval())
                return signedIn
            } finally {
                setIsSigningIn(false)
            }
        },
        applyProfile: (profile) => {
            setUser(authService.replace(profile))
        },
        signOut: () => {
            authService.signOut()
            /* A half-filled social profile belongs to the account that was signed in, not the next one. */
            clearDraft()
            setUser(null)
            setToken(null)
            setPendingApproval(false)
        },
    }), [isSigningIn, user, token, pendingApproval])

    return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export const useAuth = () => {
    const context = useContext(AuthContext)

    if (!context) {
        throw new Error('useAuth must be used within AuthProvider')
    }

    return context
}