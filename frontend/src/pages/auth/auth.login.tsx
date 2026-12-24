import {useEffect, useState} from 'react'
import {Link, Navigate, useNavigate, useSearchParams} from 'react-router-dom'
import {useAuth} from '../../context/AuthContext'
import {homeFor} from '../../data/demoUsers'
import {ApiRequestError, authApi, type SocialProviderKey} from '../../services/authApi'
import {authService} from '../../services/authService'
import {SocialIcon} from '../../components/SocialIcons'
import {SOCIAL_PROVIDERS} from '../../data/socialProviders'
import {useTranslation} from 'react-i18next'
import {LotusMark} from '../../components/AuthIcons'
import {AUTH_HEADING, AUTH_SUBTITLE, AuthShell} from '../../layouts/AuthShell'
import {LanguageToggle} from '../../components/LanguageToggle'
import {authRoutes} from '../../routes/authRoutes'

type LoginIconName = 'arrow' | 'eye' | 'eyeOff' | 'key' | 'person' | 'userPlus'
type LoginIconProps = { name: LoginIconName; size?: number; strokeWidth?: number }

const LoginIcon = ({name, size = 24, strokeWidth = 1.8}: LoginIconProps) => {
    const paths = {
        person: <>
            <circle cx="12" cy="7" r="3.6"/>
            <path d="M4.5 20.5v-1.7c0-3.5 3.3-5.7 7.5-5.7s7.5 2.2 7.5 5.7v1.7"/>
        </>,
        key: <>
            <circle cx="8.5" cy="15.5" r="3.5"/>
            <path d="m11 13 8-8M16 5h3v3M14 7l3 3"/>
        </>,
        arrow: <>
            <path d="M4 12h16M14 6l6 6-6 6"/>
        </>,
        userPlus: <>
            <circle cx="9" cy="8" r="3"/>
            <path d="M3.5 20v-1.5C3.5 15.9 5.9 14 9 14s5.5 1.9 5.5 4.5V20M18 8v7M14.5 11.5h7"/>
        </>,
        eye: <>
            <path d="M2.5 12s3.5-5 9.5-5 9.5 5 9.5 5-3.5 5-9.5 5-9.5-5-9.5-5Z"/>
            <circle cx="12" cy="12" r="2.4"/>
        </>,
        eyeOff: <>
            <path
                d="m3 3 18 18M10.6 7.2A9.8 9.8 0 0 1 12 7c6 0 9.5 5 9.5 5a17.5 17.5 0 0 1-3.1 3.3M6.2 6.2A17.8 17.8 0 0 0 2.5 12s3.5 5 9.5 5c.9 0 1.8-.1 2.5-.4"/>
            <path d="M9.9 9.9a3 3 0 0 0 4.2 4.2"/>
        </>,
    }
    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth={strokeWidth} strokeLinecap="round" strokeLinejoin="round"
                aria-hidden="true">{paths[name]}</svg>
}

export const AuthLoginPage = () => {
    const {t} = useTranslation()
    const {isSigningIn, signIn, user} = useAuth()
    const navigate = useNavigate()
    const [identifier, setIdentifier] = useState('')
    const [password, setPassword] = useState('')
    /* Starts from the last answer, so "Remember me" really does remember something. */
    const [rememberMe, setRememberMe] = useState(() => authService.rememberChoice())
    const [showPassword, setShowPassword] = useState(false)
    const [error, setError] = useState('')
    /* Set when the API says the address was never confirmed - the password was right, so the way
       forward is a new confirmation link, not retyping it. */
    const [needsVerification, setNeedsVerification] = useState(false)
    const [resending, setResending] = useState(false)
    const [resent, setResent] = useState('')

    /*
     * `?link=google` or `?link=facebook` arrives from that provider's callback when the address already
     * had an account: signing in here proves the account is theirs, and the link is then attached. It
     * is a request, not a grant - the link still has to go through the provider and be verified again.
     */
    const [params] = useSearchParams()
    const linkParam = params.get('link')
    const linkProvider = SOCIAL_PROVIDERS.find((provider) => provider.key === linkParam)?.key ?? null

    /*
     * Only the providers this deployment is configured for get a button: the API answers with the
     * enabled ones, so a missing GOOGLE_CLIENT_ID or FACEBOOK_APP_ID means no button rather than one
     * that always fails. A failed read means "no provider buttons" - the password form is right there.
     */
    const [providers, setProviders] = useState<SocialProviderKey[]>([])
    useEffect(() => {
        let live = true
        authApi
            .socialProviders()
            .then((answer) => {
                if (live) setProviders(answer.providers.filter((entry) => entry.enabled).map((entry) => entry.key))
            })
            .catch(() => {
                /* Leave the list empty. */
            })
        return () => {
            live = false
        }
    }, [])

    const handleSubmit = async () => {
        setError('')
        setNeedsVerification(false)
        setResent('')
        try {
            const user = await signIn({identifier, password, remember: rememberMe})

            /*
             * Arrived here from "this address already has an account - sign in to connect it". Now that
             * they have proved it is their account, the link finishes in the same visit.
             */
            if (linkProvider) {
                const token = authService.token()
                const {authorizationUrl} = await authApi.socialStart(linkProvider, {mode: 'link', token})
                window.location.assign(authorizationUrl)
                return
            }

            /* Each user type lands on its own home screen. */
            navigate(homeFor(user.role))
        } catch (signInError) {
            setError(signInError instanceof Error ? signInError.message : t('auth.signInFailed'))
            setNeedsVerification(
                signInError instanceof ApiRequestError && signInError.code === 'EMAIL_NOT_VERIFIED',
            )
        }
    }

    /* POST /api/auth/resend-verification - the API answers the same way even when no account
       matches, so the wording here must not promise an email exists. */
    const resend = async () => {
        setResending(true)
        setResent('')
        try {
            await authApi.resendVerification(identifier.trim())
            setResent(t('auth.loginResendSent'))
        } catch (resendError) {
            setResent(resendError instanceof Error ? resendError.message : t('auth.loginResendFailed'))
        } finally {
            setResending(false)
        }
    }

    /*
     * A remembered session is already a signed-in person: opening the sign-in screen (a bookmark, the
     * back button, a typed URL) goes to their own home instead of asking for the password again.
     */
    if (user) return <Navigate to={homeFor(user.role)} replace/>

    return (
        <AuthShell>
            <div
                className="relative mx-auto mt-0 w-full max-w-141.5 rounded-3xl border border-white/40 bg-[linear-gradient(180deg,#f2fafe_0%,#e8f6fe_100%)] px-5 pb-7 pt-8 shadow-[0_26px_60px_-18px_rgba(4,24,43,.55)] sm:rounded-2xl sm:px-7 sm:pb-8 sm:pt-9 lg:my-auto lg:min-h-[clamp(520px,80svh,860px)] lg:px-9 lg:pb-11.5 lg:pt-10">
                {/* Language switch, inside the card's top corner on every auth screen. */}
                <LanguageToggle tone="card" label={false} className="absolute top-3 right-3 z-10"/>

                <header className="text-center">
                    <LotusMark width={168} className="mx-auto mb-1"/>
                    {/*
                      * Lotus, heading, subtitle - exactly the three lines the register, forgot-password
                      * and reset-password cards show. The little blue divider that used to sit under
                      * this heading was the only thing still making the login card look different.
                      */}
                    <h1 className={AUTH_HEADING}>{t('auth.welcomeBack')}</h1>
                    <p className={AUTH_SUBTITLE}>{t('auth.loginTitle')}</p>
                </header>

                <form className="mt-7 sm:mt-12 lg:mt-14" onSubmit={(event) => {
                    event.preventDefault();
                    void handleSubmit()
                }}>
                    <label className="mb-7.5 block" htmlFor="identifier">
                        <span className="mb-4 block text-base text-[#131313]">{t('auth.email')}</span>
                        <span
                            className="flex h-12 items-center gap-3 rounded-[9px] border border-[#6f9db8] bg-white px-3 text-[#2c5468] transition focus-within:shadow-[0_0_0_3px_rgba(2,132,199,.16)] lg:h-11"><LoginIcon
                            name="person" size={22}/><input
                            className="w-px min-w-0 flex-1 self-stretch border-0 bg-transparent p-0 font-temple text-base outline-none placeholder:text-[#8299a8] lg:text-[.9rem]"
                            id="identifier" type="email" autoComplete="email" placeholder={t('auth.emailPlaceholder')}
                            value={identifier} onChange={(event) => setIdentifier(event.target.value)} required/></span>
                    </label>

                    <label className="mb-7.5 block" htmlFor="password">
                        <span className="mb-4 block text-base text-[#131313]">{t('auth.password')}</span>
                        <span
                            className="flex h-12 items-center gap-3 rounded-[9px] border border-[#6f9db8] bg-white px-3 text-[#2c5468] transition focus-within:shadow-[0_0_0_3px_rgba(2,132,199,.16)] lg:h-11"><LoginIcon
                            name="key" size={21}/><input
                            className="w-px min-w-0 flex-1 self-stretch border-0 bg-transparent p-0 font-temple text-base text-ink outline-none lg:text-[.9rem]"
                            id="password" type={showPassword ? 'text' : 'password'} autoComplete="current-password"
                            placeholder={t('auth.passwordPlaceholder')} value={password}
                            onChange={(event) => setPassword(event.target.value)} required/><button
                            className="grid h-11 w-11 shrink-0 place-items-center border-0 bg-transparent text-[#4a7c96] hover:text-sage-600 lg:h-9 lg:w-9"
                            type="button" aria-label={showPassword ? t('auth.hidePassword') : t('auth.showPassword')}
                            onClick={() => setShowPassword((visible) => !visible)}><LoginIcon
                            name={showPassword ? 'eyeOff' : 'eye'} size={19}/></button></span>
                    </label>

                    {/*
                      * The API's answer sits under the field it is about - the password and the email - not
                      * under the social button, where it read like a comment on it.
                      * Centred, because these are one-line sentences rather than field-level hints.
                      */}
                    {error && (
                        <div role="alert"
                             className="-mt-4 mb-6 rounded-[10px] border border-[#f3c5c5] bg-[#fdf0f0] px-3 py-2 text-center">
                            <p className="text-[.85rem] font-semibold text-[#a3231c]">{error}</p>
                            {needsVerification && (
                                <div className="mt-2 border-t border-[#f3c5c5] pt-2">
                                    <button type="button" onClick={resend} disabled={resending}
                                            className="text-[.85rem] font-bold text-[#a3231c] underline underline-offset-2 disabled:cursor-wait disabled:opacity-70">
                                        {resending ? t('auth.loginResending') : t('auth.loginResend')}
                                    </button>
                                    {resent && (
                                        <p aria-live="polite"
                                           className="mt-1 text-[.8rem] font-medium text-[#5b7285]">{resent}</p>
                                    )}
                                </div>
                            )}
                        </div>
                    )}

                    {linkProvider && (
                        <div
                            className="mt-3 rounded-[10px] border border-[#bcd9ea] bg-white/80 px-3.5 py-3 text-[0.85rem] leading-relaxed text-[#33566c]"
                            role="status">
                            {t('auth.socialLinkNotice', {
                                provider: SOCIAL_PROVIDERS.find((entry) => entry.key === linkProvider)?.label,
                            })}
                        </div>
                    )}

                    <div
                        className="-mt-1 mb-8 flex flex-wrap items-center justify-between gap-x-4 gap-y-1 text-[.85rem] lg:mb-10">
                        <label className="inline-flex cursor-pointer items-center gap-2.5 text-[#222]"><input
                            className="h-6 w-6 cursor-pointer rounded-[5px] border-[#6f9db8] accent-sage-600 lg:h-5 lg:w-5"
                            type="checkbox" checked={rememberMe}
                            onChange={(event) => setRememberMe(event.target.checked)}/><span>{t('auth.remember')}</span></label>
                        <Link
                            className="inline-flex min-h-11 items-center text-[.85rem] font-bold text-sage-600 hover:underline lg:min-h-0 lg:py-0.75"
                            to={authRoutes.forgotPassword}>{t('auth.forgot')}</Link>
                    </div>

                    <button
                        className="flex min-h-13 w-full items-center justify-center gap-6 rounded-[10px] border border-sage-600 bg-sage-600 text-base font-bold text-white transition hover:-translate-y-px hover:bg-sage-700 hover:shadow-[0_8px_16px_rgba(2,132,199,.24)] disabled:cursor-wait disabled:opacity-75 lg:min-h-12.75"
                        type="submit" disabled={isSigningIn}>
                        <span>{isSigningIn ? t('auth.signingIn') : t('auth.signIn')}</span>{!isSigningIn &&
                        <LoginIcon name="arrow" size={25} strokeWidth={2}/>}</button>
                    {providers.length > 0 && (
                        <div className="mt-4 space-y-2.5">
                            {/* A real hand-off: the launcher asks the API for the provider's own address. */}
                            {providers.map((provider) => (
                                <Link
                                    key={provider}
                                    className="flex min-h-13 w-full items-center justify-center gap-3 rounded-[10px] border border-[#9dc2d6] bg-white text-base font-bold text-ink shadow-sm transition hover:-translate-y-px hover:border-sage-600 hover:bg-cream sm:min-h-12.75"
                                    to={`${authRoutes[provider]}?remember=${rememberMe ? '1' : '0'}`}>
                                    <SocialIcon provider={provider} className="h-7 w-7"/>
                                    <span>{t('auth.continueWith', {provider: SOCIAL_PROVIDERS.find((entry) => entry.key === provider)?.label})}</span>
                                </Link>
                            ))}
                            <p className="mt-2 text-center text-[0.78rem] leading-relaxed text-[#5b7285]">
                                {t('auth.socialNote')}
                            </p>
                        </div>
                    )}
                    <div
                        className="my-6 text-center text-[.84rem] font-bold text-[#656565] sm:my-8">{t('common.or')}</div>
                    <Link
                        className="flex min-h-13 w-full items-center justify-center gap-3.25 rounded-[10px] border border-[#9dc2d6] bg-white text-base font-bold text-[#2c5468] transition hover:border-sage-600 hover:bg-[#eff8ff] hover:text-sage-700 lg:min-h-12.75"
                        to={authRoutes.register}><LoginIcon name="userPlus"
                                                            size={24}/><span>{t('auth.createAccount')}</span></Link>
                </form>
            </div>
        </AuthShell>
    )
}