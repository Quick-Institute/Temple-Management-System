import {useEffect, useRef, useState} from 'react'
import {Link, useNavigate, useSearchParams} from 'react-router-dom'
import {Loader} from 'lucide-react'
import {useTranslation} from 'react-i18next'
import {LotusMark} from '../../components/AuthIcons'
import {SocialIcon} from '../../components/SocialIcons'
import {useAuth} from '../../context/AuthContext'
import {homeFor} from '../../data/demoUsers'
import {providerMeta} from '../../data/socialProviders'
import {authApi, type SocialProviderKey} from '../../services/authApi'
import {authService} from '../../services/authService'
import {authRoutes} from '../../routes/authRoutes'
import {safeReturnTo} from '../../utils/safeReturnTo'

/*
 * Where a provider sends the browser back: /auth/google/callback and /auth/facebook/callback.
 *
 * The backend has already done the hard part - it verified the identity (a signed ID token for Google,
 * an inspected access token and profile for Facebook), matched or created the account and applied the
 * same status rules as a password sign-in - and it hands this page one thing: a single-use code. That
 * code is traded for the application's own session, and nothing else.
 *
 * Two outcomes are not failures of the visitor's account but still leave them signed out:
 *
 *   OAUTH_CANCELLED             the consent screen was closed; the attempt is discarded
 *   OAUTH_ACCOUNT_LINK_REQUIRED an account already uses that address, so they must sign in with their
 *                               password first and connect the provider afterwards
 *
 * A failure never signs anybody in: every error path here ends on a panel with a way back to the
 * sign-in screen.
 */

/** Stable API codes onto sentences a person can act on. `{{provider}}` is filled in by the caller. */
const ERROR_KEYS: Record<string, string> = {
    OAUTH_CANCELLED: 'auth.socialCancelled',
    OAUTH_ACCOUNT_LINK_REQUIRED: 'auth.socialLinkRequired',
    OAUTH_ACCOUNT_ALREADY_LINKED: 'auth.socialAlreadyLinked',
    OAUTH_ACCOUNT_NOT_LINKED: 'auth.socialNotLinked',
    OAUTH_STATE_INVALID: 'auth.socialExpired',
    OAUTH_TOKEN_EXPIRED: 'auth.socialExpired',
    OAUTH_CODE_INVALID: 'auth.socialExpired',
    OAUTH_INVALID_TOKEN: 'auth.socialFailed',
    OAUTH_EXCHANGE_FAILED: 'auth.socialFailed',
    OAUTH_NONCE_MISMATCH: 'auth.socialFailed',
    OAUTH_NO_EMAIL: 'auth.socialNoEmail',
    OAUTH_EMAIL_UNVERIFIED: 'auth.socialEmailUnverified',
    OAUTH_DISABLED: 'auth.socialUnavailable',
    OAUTH_STORAGE_UNAVAILABLE: 'auth.socialUnavailable',
    OAUTH_PROVIDER_UNKNOWN: 'auth.socialFailed',
    ACCOUNT_SUSPENDED: 'auth.socialSuspended',
    ACCOUNT_INACTIVE: 'auth.socialSuspended',
    ACCOUNT_REJECTED: 'auth.socialSuspended',
    EMAIL_NOT_VERIFIED: 'auth.socialEmailUnverified',
}

type Phase =
    | { kind: 'working' }
    | { kind: 'error'; code: string }

export const SocialCallbackPage = ({provider}: { provider: SocialProviderKey }) => {
    const {t} = useTranslation()
    const navigate = useNavigate()
    const [params] = useSearchParams()
    const {signInWithProvider} = useAuth()
    const label = providerMeta(provider).label

    /*
     * A refusal the API already spelled out in the address bar is known on the first render, so it is
     * the initial state rather than something an effect has to set - one less render, and the panel
     * never flashes "Finishing sign-in" before saying no.
     */
    const [phase, setPhase] = useState<Phase>(() => {
        const errorCode = params.get('error')
        if (errorCode) return {kind: 'error', code: errorCode}
        if (!params.get('code') && params.get('linked') !== '1') return {kind: 'error', code: 'OAUTH_STATE_INVALID'}
        return {kind: 'working'}
    })
    /* The exchange must run once, even under React's double mount in development. */
    const started = useRef(false)

    useEffect(() => {
        if (started.current) return
        started.current = true

        const errorCode = params.get('error') ?? ''
        const code = params.get('code') ?? ''
        const linked = params.get('linked') === '1'
        const next = safeReturnTo(params.get('next'))

        /* Already on screen from the first render (see useState above). */
        if (errorCode) return

        /* The link flow ("connect this provider to my account") finished; the session was not touched. */
        if (linked) {
            navigate(next ?? '/settings', {replace: true})
            return
        }

        if (!code) return

        void (async () => {
            try {
                const user = await signInWithProvider(provider, code)

                /* A provider account with gaps is sent to the portal before anything else. */
                const token = authService.token()
                const completion = token ? await authApi.profileCompletion(token) : null
                if (completion?.provider && !completion.completed) {
                    const search = new URLSearchParams({reason: 'welcome'})
                    if (next) search.set('returnTo', next)
                    navigate(`${authRoutes.completeProfile}?${search.toString()}`, {replace: true})
                    return
                }

                navigate(next ?? homeFor(user.role), {replace: true})
            } catch (problem) {
                const apiCode = (problem as { code?: string }).code ?? 'OAUTH_FAILED'
                setPhase({kind: 'error', code: apiCode})
            }
        })()
    }, [navigate, params, provider, signInWithProvider])

    const messageKey = phase.kind === 'error' ? (ERROR_KEYS[phase.code] ?? 'auth.socialFailed') : ''

    /* "Sign in with your password, then connect it" needs a way to do exactly that. */
    const needsPasswordSignIn = phase.kind === 'error' && phase.code === 'OAUTH_ACCOUNT_LINK_REQUIRED'

    return (
        <div className="grid min-h-svh place-items-center bg-[linear-gradient(180deg,#f2fafe_0%,#e8f6fe_100%)] px-5">
            <div
                className="w-full max-w-104 rounded-2xl border border-white/60 bg-white/80 px-6 py-9 text-center shadow-[0_22px_46px_rgba(8,47,73,.14)]">
                <LotusMark width={132} className="mx-auto mb-2"/>

                {phase.kind === 'working' ? (
                    <>
                        <p className="inline-flex items-center gap-2 rounded-full bg-[#eef8ff] px-3 py-1 text-[0.74rem] font-bold tracking-widest text-sage-700 uppercase">
                            <Loader size={13} className="animate-spin"/> {label}
                        </p>
                        <h1 className="mt-3 font-arial text-[1.35rem] font-black text-sage-900">
                            {t('auth.socialFinishingTitle')}
                        </h1>
                        <p className="mt-1.5 text-[0.92rem] text-[#33566c]" role="status">
                            {t('auth.socialFinishingBody', {provider: label})}
                        </p>
                    </>
                ) : (
                    <>
                        <span className="mx-auto mb-2 inline-flex">
                            <SocialIcon provider={provider} className="h-8 w-8"/>
                        </span>
                        <h1 className="mt-2 font-arial text-[1.35rem] font-black text-sage-900">
                            {t('auth.socialFailedTitle', {provider: label})}
                        </h1>
                        <p className="mt-1.5 text-[0.92rem] text-[#33566c]" role="alert">
                            {t(messageKey, {provider: label})}
                        </p>
                        <Link
                            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-[10px] bg-sage-600 px-4 text-[0.95rem] font-bold text-white hover:bg-sage-700"
                            to={needsPasswordSignIn ? `${authRoutes.login}?link=${provider}` : authRoutes.login}>
                            {needsPasswordSignIn ? t('auth.socialLinkAction') : t('auth.backToSignIn')}
                        </Link>
                        {needsPasswordSignIn && (
                            <Link
                                className="mt-3 block text-[0.86rem] font-semibold text-sage-700 hover:underline"
                                to={authRoutes.forgotPassword}>
                                {t('auth.forgot')}
                            </Link>
                        )}
                    </>
                )}
            </div>
        </div>
    )
}
