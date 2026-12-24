import {useEffect, useRef, useState} from 'react'
import {Link, useSearchParams} from 'react-router-dom'
import {useTranslation} from 'react-i18next'
import {Loader} from 'lucide-react'
import {LotusMark} from '../../components/AuthIcons'
import {SocialIcon} from '../../components/SocialIcons'
import type {SocialProviderKey} from '../../services/authApi'
import {authApi} from '../../services/authApi'
import {authService} from '../../services/authService'
import {authRoutes} from '../../routes/authRoutes'
import {providerMeta} from '../../data/socialProviders'
import {safeReturnTo} from '../../utils/safeReturnTo'

/*
 * The launcher for a provider sign-in: /auth/google and /auth/facebook.
 *
 * This screen does one thing - ask the API for the provider's authorization URL and go there - because
 * the URL has to be built by the side that remembers the attempt (the `state`, and for Google the
 * nonce and PKCE challenge). Nothing is decided in the browser.
 *
 * `?mode=link` attaches the provider to the account that is already signed in (used straight after a
 * password sign-in when the visitor was asked to prove the account is theirs).
 *
 * If the provider is not configured for this deployment, the API answers 503 and this screen says so
 * instead of leaving the visitor on a blank page. Nothing is signed in on any failure.
 */
export const SocialSignInRoute = ({provider}: { provider: SocialProviderKey }) => {
    const {t} = useTranslation()
    const [params] = useSearchParams()
    const [error, setError] = useState('')
    /* Strict-mode and double-click guard: the hand-off to the provider runs exactly once. */
    const started = useRef(false)

    const label = providerMeta(provider).label
    const mode = params.get('mode') === 'link' ? 'link' : 'login'

    useEffect(() => {
        if (started.current) return
        started.current = true

        void (async () => {
            try {
                const token = mode === 'link' ? authService.token() : null
                const {authorizationUrl} = await authApi.socialStart(provider, {
                    mode,
                    remember: params.get('remember') === '1',
                    returnTo: safeReturnTo(params.get('returnTo')) ?? undefined,
                    token,
                })

                /* A full navigation, not a router push: the next page is the provider's own site. */
                window.location.assign(authorizationUrl)
            } catch (problem) {
                setError(
                    (problem as { code?: string }).code === 'OAUTH_DISABLED'
                        ? t('auth.socialUnavailable', {provider: label})
                        : problem instanceof Error
                            ? problem.message
                            : t('auth.socialFailed', {provider: label}),
                )
            }
        })()
    }, [label, mode, params, provider, t])

    return (
        <div
            className="grid min-h-svh place-items-center bg-[linear-gradient(180deg,#f2fafe_0%,#e8f6fe_100%)] px-5">
            <div
                className="w-full max-w-104 rounded-2xl border border-white/60 bg-white/80 px-6 py-9 text-center shadow-[0_22px_46px_rgba(8,47,73,.14)]">
                <LotusMark width={132} className="mx-auto mb-2"/>

                {error ? (
                    <>
                        <h1 className="mt-2 font-arial text-[1.35rem] font-black text-sage-900">
                            {t('auth.socialFailedTitle', {provider: label})}
                        </h1>
                        <p className="mt-1.5 text-[0.92rem] text-[#33566c]" role="alert">{error}</p>
                        <Link
                            className="mt-4 inline-flex min-h-11 items-center justify-center rounded-[10px] bg-sage-600 px-4 text-[0.95rem] font-bold text-white hover:bg-sage-700"
                            to={authRoutes.login}>
                            {t('auth.backToSignIn')}
                        </Link>
                    </>
                ) : (
                    <>
                        <span
                            className="inline-flex items-center gap-2 rounded-full bg-[#eef8ff] px-3 py-1 text-[0.74rem] font-bold tracking-widest text-sage-700 uppercase">
                            <SocialIcon provider={provider} className="h-4 w-4"/>
                            {label}
                        </span>
                        <h1 className="mt-3 font-arial text-[1.35rem] font-black text-sage-900">
                            {t('auth.socialRedirectTitle', {provider: label})}
                        </h1>
                        <p className="mt-1.5 text-[0.92rem] text-[#33566c]" role="status">
                            {t('auth.socialRedirectBody')}
                        </p>
                        <p className="mt-4 inline-flex items-center gap-2 text-[0.82rem] font-semibold text-[#5b7285]">
                            <Loader size={14} className="animate-spin"/> {label}
                        </p>
                    </>
                )}
            </div>
        </div>
    )
}