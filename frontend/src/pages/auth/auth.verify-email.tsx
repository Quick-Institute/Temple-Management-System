import type {FormEvent} from 'react'
import {useEffect, useRef, useState} from 'react'
import {Link, useSearchParams} from 'react-router-dom'
import {useTranslation} from 'react-i18next'
import {LotusMark} from '../../components/AuthIcons'
import {AUTH_HEADING, AUTH_SUBTITLE, AuthShell} from '../../layouts/AuthShell'
import {LanguageToggle} from '../../components/LanguageToggle'
import {authRoutes} from '../../routes/authRoutes'
import {ApiRequestError, authApi} from '../../services/authApi'

/*
 * Email verification - ONE url, the same one the API puts in the email:
 *
 *     /auth/verify-email?token=<token>
 *
 * The page reads the token, asks GET /api/auth/verify-email, and renders the outcome in place.
 * Nothing is redirected to /success, /expired or /invalid: a real link keeps pointing at the address
 * the person clicked, and a refresh simply asks the API again (a spent token answers "already
 * confirmed", which is the truth).
 *
 *   checking   the request is in flight
 *   verified   200 EMAIL_VERIFIED      (already: 200 ALREADY_VERIFIED)
 *   expired    410 TOKEN_EXPIRED       - with the resend form
 *   invalid    400 TOKEN_INVALID       - with the resend form
 *   missing    the url arrived with no token at all - with the resend form
 *   failed     the server could not be reached, so nothing was decided - with a retry
 */

type IconName = 'arrow' | 'check' | 'clock' | 'mail' | 'shield' | 'wave'

const Icon = ({name, size = 22}: { name: IconName; size?: number }) => {
    const paths = {
        mail: <>
            <rect x="2.8" y="5" width="18.4" height="14" rx="2.4"/>
            <path d="m3.6 7 8.4 6.2L20.4 7"/>
        </>,
        check: <>
            <circle cx="12" cy="12" r="9"/>
            <path d="m7.5 12.4 3.2 3.2 6-6.4"/>
        </>,
        shield: <>
            <path d="M12 21c4.4-1.9 7-5.2 7-9.4V5.6L12 3 5 5.6v6c0 4.2 2.6 7.5 7 9.4Z"/>
            <path d="m9 12 2.2 2.2L15.4 10"/>
        </>,
        clock: <>
            <circle cx="12" cy="12" r="9"/>
            <path d="M12 7.5V12l3.2 2"/>
        </>,
        arrow: <path d="M4 12h16M14 6l6 6-6 6"/>,
        wave: <>
            <path d="M3 9c2.4-2.6 4.6-2.6 7 0s4.6 2.6 7 0 2.5-1.6 4-1.2"/>
            <path d="M3 15c2.4-2.6 4.6-2.6 7 0s4.6 2.6 7 0 2.5-1.6 4-1.2"/>
        </>,
    }

    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {paths[name]}
    </svg>
}

/* Same card shell as the login / forgot-password screens: soft blue card, gold lotus, Petrona heading. */
const CARD = 'relative mx-auto mt-0 w-full max-w-141.5 rounded-[24px] border border-white/40 bg-[linear-gradient(180deg,#f2fafe_0%,#e8f6fe_100%)] px-5 pb-7 pt-8 shadow-[0_26px_60px_-18px_rgba(4,24,43,.55)] sm:rounded-2xl sm:px-7 sm:pb-8 sm:pt-9 lg:my-auto lg:px-12 lg:pb-11 lg:pt-10'
const FIELD = 'flex h-12 items-center gap-3 rounded-[9px] border border-[#6f9db8] bg-white px-3 text-[#0f2b3d] transition placeholder:text-[#8299a8] focus-within:shadow-[0_0_0_3px_rgba(2,132,199,.16)] lg:h-11'
const INPUT = 'w-px min-w-0 flex-1 self-stretch border-0 bg-transparent p-0 font-temple text-base text-[#0f2b3d] outline-none placeholder:text-[#8299a8] lg:text-[.95rem]'
const PRIMARY = 'flex min-h-13 w-full items-center justify-center gap-3 rounded-[10px] border border-[#0284c7] bg-[#0284c7] text-base font-bold text-white transition hover:-translate-y-px hover:bg-[#0369a1] hover:shadow-[0_8px_16px_rgba(24,80,61,.24)] disabled:cursor-wait disabled:opacity-75 lg:min-h-12.75'

/** of***@domain.lk - enough to recognise, not enough to leak the whole address. */
const mask = (value: string) => {
    const [user = '', domain = ''] = value.split('@')
    return `${user.slice(0, 2)}${'*'.repeat(Math.max(3, user.length - 2))}@${domain}`
}

/** Shared frame: lotus, heading, subtitle, and the language switch in the corner. */
const Card = ({title, subtitle, children, labelledBy}: {
    title: string
    subtitle: React.ReactNode
    children: React.ReactNode
    labelledBy?: string
}) => (
    <AuthShell>
        <div className={CARD}>
            <LanguageToggle tone="card" label={false} className="absolute top-3 right-3 z-10"/>
            <header className="text-center">
                <LotusMark width={168} className="mx-auto mb-1"/>
                <h1 className={AUTH_HEADING} id={labelledBy}>{title}</h1>
                <p className={AUTH_SUBTITLE}>{subtitle}</p>
            </header>
            {children}
        </div>
    </AuthShell>
)

const FooterLinks = () => {
    const {t} = useTranslation()
    return (
        <div
            className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-[#d9d3bf] pt-5 text-[.94rem]">
            <Link to={authRoutes.login}
                  className="inline-flex min-h-11 items-center px-1 font-bold text-sage-700 hover:underline lg:min-h-0">
                {t('auth.backToSignIn')}
            </Link>
            <span aria-hidden="true" className="text-[#9a9484]">·</span>
            <Link to={authRoutes.registerAdmin}
                  className="inline-flex min-h-11 items-center px-1 font-bold text-sage-700 hover:underline lg:min-h-0">
                {t('auth.createAccountLink')}
            </Link>
        </div>
    )
}

/* ---------------------------------------------------------------------------
 * Shared resend form - POST /api/auth/resend-verification.
 * The API answers the same way whether or not the address has an account.
 * ------------------------------------------------------------------------- */
const ResendForm = () => {
    const {t} = useTranslation()
    const [email, setEmail] = useState('')
    const [error, setError] = useState<string | undefined>()
    const [sending, setSending] = useState(false)
    const [sentTo, setSentTo] = useState<string | null>(null)
    const [cooldown, setCooldown] = useState(0)
    const inputRef = useRef<HTMLInputElement>(null)

    useEffect(() => {
        if (cooldown <= 0) return
        const timer = window.setTimeout(() => setCooldown((n) => n - 1), 1000)
        return () => window.clearTimeout(timer)
    }, [cooldown])

    const submit = (event: FormEvent) => {
        event.preventDefault()
        const value = email.trim()

        if (!value) {
            setError(t('auth.verifyErrEmailRequired'))
            inputRef.current?.focus()
            return
        }
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)) {
            setError(t('auth.verifyErrEmailInvalid'))
            inputRef.current?.focus()
            return
        }

        setError(undefined)
        setSending(true)
        authApi.resendVerification(value)
            .then(() => {
                setSentTo(value)
                setCooldown(30)
            })
            .catch((resendError: unknown) => {
                setError(
                    resendError instanceof ApiRequestError
                        ? resendError.message
                        : t('auth.loginResendFailed'),
                )
            })
            .finally(() => setSending(false))
    }

    if (sentTo) {
        const [before, after] = t('auth.verifyResent').split('%%')
        return (
            <div role="status" aria-live="polite" className="mt-6 text-center">
                <p className="text-[.95rem] leading-relaxed text-[#33566c]">
                    {before}<b className="font-bold">{mask(sentTo)}</b>{after}
                </p>
                <button type="button" disabled={cooldown > 0} className={`${PRIMARY} mt-5`}
                        onClick={() => {
                            setSentTo(null)
                            setEmail('')
                            setCooldown(0)
                            window.setTimeout(() => inputRef.current?.focus(), 0)
                        }}>
                    <Icon name="mail" size={19}/>
                    {cooldown > 0
                        ? t('auth.verifyRetryIn').replace('%%', String(cooldown))
                        : t('auth.verifyUseDifferent')}
                </button>
            </div>
        )
    }

    return (
        <form className="mt-6" onSubmit={submit} noValidate>
            <label htmlFor="verify-email" className="mb-1.5 block text-[.88rem] font-bold text-ink">
                {t('auth.verifyEmailLabel')}
            </label>
            <div className={FIELD}>
                <span className="flex-none text-[#4b7791]"><Icon name="mail" size={18}/></span>
                <input
                    id="verify-email"
                    ref={inputRef}
                    className={INPUT}
                    type="email"
                    autoComplete="email"
                    inputMode="email"
                    placeholder="you@example.com"
                    value={email}
                    aria-invalid={Boolean(error)}
                    aria-describedby={error ? 'verify-email-error' : undefined}
                    onChange={(event) => {
                        setEmail(event.target.value)
                        if (error) setError(undefined)
                    }}
                />
            </div>
            {error &&
                <p id="verify-email-error" role="alert"
                   className="mt-1.5 text-[.84rem] font-bold text-[#b42318]">{error}</p>}

            <button type="submit" className={`${PRIMARY} mt-4`} disabled={sending}>
                <Icon name="mail" size={19}/>
                {sending ? t('auth.verifySending') : t('auth.verifySendNew')}
            </button>
        </form>
    )
}

/* The answer from the API, in the four shapes the page can be in. */
type Outcome =
    | { kind: 'checking' }
    | { kind: 'verified'; already: boolean }
    | { kind: 'expired' }
    | { kind: 'invalid' }
    | { kind: 'missing' }
    | { kind: 'failed'; message: string }

/* An amber note: the link is dead, but nothing is lost. */
const DeadEndNote = ({icon, text}: { icon: IconName; text: string }) => (
    <div role="alert"
         className="mt-6 flex items-start gap-3 rounded-[10px] border border-[#e0c9a6] bg-[#fdf6ea] px-4 py-3.5 text-[#6b5330]">
        <span className="mt-0.5 flex-none"><Icon name={icon} size={20}/></span>
        <span className="text-[.92rem] leading-relaxed">{text}</span>
    </div>
)

/* ---------------------------------------------------------------------------
 * /auth/verify-email?token=…  -  the one address the confirmation email points at
 * ------------------------------------------------------------------------- */
export const VerifyEmailPage = () => {
    const {t} = useTranslation()
    const [params] = useSearchParams()
    const token = (params.get('token') ?? '').trim()
    const [outcome, setOutcome] = useState<Outcome>(
        token ? {kind: 'checking'} : {kind: 'missing'},
    )
    const [attempt, setAttempt] = useState(0)

    useEffect(() => {
        /* The link arrived without a token - nothing to ask the server. */
        if (!token) return

        let live = true
        authApi.verifyEmail(token)
            .then((result) => {
                if (!live) return
                setOutcome({kind: 'verified', already: result.code === 'ALREADY_VERIFIED'})
            })
            .catch((error: unknown) => {
                if (!live) return
                if (error instanceof ApiRequestError) {
                    if (error.code === 'TOKEN_EXPIRED') {
                        setOutcome({kind: 'expired'})
                        return
                    }
                    if (error.code === 'TOKEN_INVALID' || error.code === 'TOKEN_REQUIRED') {
                        setOutcome({kind: 'invalid'})
                        return
                    }
                    /* Nothing was decided - the server is down or answered unexpectedly. */
                    setOutcome({kind: 'failed', message: error.message})
                    return
                }
                setOutcome({kind: 'failed', message: t('auth.verifyCheckFailed')})
            })

        return () => {
            live = false
        }
    }, [token, attempt, t])

    const retry = () => {
        setOutcome({kind: 'checking'})
        setAttempt((n) => n + 1)
    }

    const heading = (() => {
        switch (outcome.kind) {
            case 'verified':
                return {
                    title: t(outcome.already ? 'auth.verifyAlreadyTitle' : 'auth.verifySuccessTitle'),
                    subtitle: t(outcome.already ? 'auth.verifyAlreadyBody' : 'auth.verifySuccessBody'),
                }
            case 'expired':
                return {title: t('auth.verifyExpiredTitle'), subtitle: t('auth.verifyExpiredSubtitle')}
            case 'missing':
                return {title: t('auth.verifyMissingTitle'), subtitle: t('auth.verifyMissingSubtitle')}
            case 'invalid':
                return {title: t('auth.verifyInvalidTitle'), subtitle: t('auth.verifyInvalidSubtitle')}
            case 'failed':
                return {title: t('auth.verifyFailedTitle'), subtitle: t('auth.verifyFailedSubtitle')}
            default:
                return {title: t('auth.verifyConfirmTitle'), subtitle: t('auth.verifyConfirmSubtitle')}
        }
    })()

    return (
        <Card title={heading.title} subtitle={heading.subtitle}>
            {outcome.kind === 'checking' && (
                <div role="status" aria-live="polite" className="mt-9 flex flex-col items-center gap-4">
                    <span className="relative flex h-14 w-14 items-center justify-center">
                        <span className="absolute inset-0 animate-ping rounded-full bg-sage-600/15"/>
                        <span
                            className="relative grid h-14 w-14 place-items-center rounded-full bg-[#e3f2fd] text-sage-600">
                            <Icon name="mail" size={24}/>
                        </span>
                    </span>
                    <p className="text-[.92rem] leading-relaxed text-[#33566c]">{t('auth.verifyWorking')}</p>
                </div>
            )}

            {outcome.kind === 'verified' && (
                <>
                    <div role="status" aria-live="polite"
                         className="mt-7 flex items-start gap-3 rounded-[10px] border border-sage-600/25 bg-[#eef6ef] px-4 py-3.5 text-ink">
                        <span className="mt-0.5 flex-none text-sage-600"><Icon name="check" size={20}/></span>
                        <span className="text-[.92rem] leading-relaxed">{t('auth.verifySuccessNote')}</span>
                    </div>

                    <Link to={authRoutes.login} className={`${PRIMARY} mt-7`}>
                        <Icon name="arrow" size={19}/>
                        {t('auth.verifyContinue')}
                    </Link>

                    <p className="mt-4 text-center text-[.86rem] leading-relaxed text-[#33566c]">
                        {t('auth.verifySuccessFoot')}
                    </p>
                </>
            )}

            {outcome.kind === 'expired' && (
                <>
                    <DeadEndNote icon="clock" text={t('auth.verifyExpiredNote')}/>
                    <ResendForm/>
                    <FooterLinks/>
                </>
            )}

            {outcome.kind === 'invalid' && (
                <>
                    <DeadEndNote icon="shield" text={t('auth.verifyInvalidNote')}/>
                    <ResendForm/>
                    <FooterLinks/>
                </>
            )}

            {outcome.kind === 'missing' && (
                <>
                    <DeadEndNote icon="shield" text={t('auth.verifyMissingNote')}/>
                    <ResendForm/>
                    <FooterLinks/>
                </>
            )}

            {outcome.kind === 'failed' && (
                <>
                    <div role="alert"
                         className="mt-6 rounded-[10px] border border-[#f3c5c5] bg-[#fdf0f0] px-3 py-3 text-center">
                        <p className="text-[.9rem] font-semibold text-[#a3231c]">{outcome.message}</p>
                        <button type="button" onClick={retry}
                                className="mt-2 min-h-10 rounded-lg border border-[#a3231c] px-4 text-[.85rem] font-bold text-[#a3231c] underline underline-offset-2">
                            {t('auth.verifyRetry')}
                        </button>
                    </div>
                    <FooterLinks/>
                </>
            )}
        </Card>
    )
}