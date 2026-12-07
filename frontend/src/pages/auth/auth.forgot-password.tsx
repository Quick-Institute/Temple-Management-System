import type {FormEvent} from 'react'
import {useEffect, useRef, useState} from 'react'
import {Link, useNavigate} from 'react-router-dom'
import {LotusMark} from '../../components/AuthIcons'
import {AUTH_HEADING, AUTH_SUBTITLE, AuthShell} from '../../layouts/AuthShell'
import {LanguageToggle} from '../../components/LanguageToggle'
import {useTranslation} from 'react-i18next'
import {authRoutes} from '../../routes/authRoutes'
import {ApiRequestError, authApi} from '../../services/authApi'

type ResetIconName = 'arrow' | 'check' | 'key' | 'mail' | 'person' | 'shield'

const ResetIcon = ({name, size = 22}: { name: ResetIconName; size?: number }) => {
    const paths = {
        mail: <>
            <rect x="2.8" y="5" width="18.4" height="14" rx="2.4"/>
            <path d="m3.6 7 8.4 6.2L20.4 7"/>
        </>,
        person: <>
            <circle cx="12" cy="7" r="3.6"/>
            <path d="M4.5 20.5v-1.7c0-3.5 3.3-5.7 7.5-5.7s7.5 2.2 7.5 5.7v1.7"/>
        </>,
        key: <>
            <circle cx="8.5" cy="15.5" r="3.5"/>
            <path d="m11 13 8-8M16 5h3v3M14 7l3 3"/>
        </>,
        arrow: <path d="M4 12h16M14 6l6 6-6 6"/>,
        check: <>
            <circle cx="12" cy="12" r="9"/>
            <path d="m7.5 12.4 3.2 3.2 6-6.4"/>
        </>,
        shield: <>
            <path d="M12 21c4.4-1.9 7-5.2 7-9.4V5.6L12 3 5 5.6v6c0 4.2 2.6 7.5 7 9.4Z"/>
            <path d="m9 12 2.2 2.2L15.4 10"/>
        </>,
    }

    return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
                strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">{paths[name]}</svg>
}


/** Card shell matching the login screen: cream card, gold lotus, Petrona heading. */
const CARD = 'relative mx-auto mt-0 w-full max-w-141.5 rounded-[24px] border border-white/40 bg-[linear-gradient(180deg,#f2fafe_0%,#e8f6fe_100%)] px-5 pb-7 pt-8 shadow-[0_26px_60px_-18px_rgba(4,24,43,.55)] sm:rounded-2xl sm:px-7 sm:pb-8 sm:pt-9 lg:my-auto lg:px-12 lg:pb-11 lg:pt-10'
const FIELD = 'flex h-12 items-center gap-3 rounded-[9px] border border-[#6f9db8] bg-white px-3 text-[#0f2b3d] transition placeholder:text-[#8299a8] focus-within:shadow-[0_0_0_3px_rgba(2,132,199,.16)] lg:h-11'
const INPUT = 'w-px min-w-0 flex-1 self-stretch border-0 bg-transparent p-0 font-temple text-base text-[#0f2b3d] outline-none placeholder:text-[#8299a8] lg:text-[.95rem]'
const PRIMARY = 'flex min-h-13 w-full items-center justify-center gap-3 rounded-[10px] border border-[#0284c7] bg-[#0284c7] text-base font-bold text-white transition hover:-translate-y-px hover:bg-[#0369a1] hover:shadow-[0_8px_16px_rgba(24,80,61,.24)] disabled:cursor-wait disabled:opacity-75 lg:min-h-12.75'

/** of***@domain.lk - enough to recognise, not enough to leak the whole address. */
const mask = (value: string) => {
    const [user = '', domain = ''] = value.split('@')
    return `${user.slice(0, 2)}${'*'.repeat(Math.max(3, user.length - 2))}@${domain}`
}

export const ForgotPasswordPage = () => {
    const {t} = useTranslation()
    const navigate = useNavigate()
    const [identifier, setIdentifier] = useState('')
    const [error, setError] = useState<string | undefined>()
    const [sending, setSending] = useState(false)
    const [sentTo, setSentTo] = useState<string | null>(null)
    const [cooldown, setCooldown] = useState(0)
    const [resent, setResent] = useState(false)
    /* How long the link lives - the API says so, so the sentence cannot drift from the server. */
    const [expiresIn, setExpiresIn] = useState(30)
    const inputRef = useRef<HTMLInputElement>(null)

    /* Resend cooldown - 30 seconds, counted down without another round trip. */
    useEffect(() => {
        if (cooldown <= 0) return
        const timer = window.setTimeout(() => setCooldown((n) => n - 1), 1000)
        return () => window.clearTimeout(timer)
    }, [cooldown])

    /*
     * POST /api/auth/forgot-password.
     *
     * The API answers the same way for an address with an account and one without, so the screen
     * cannot promise that an email really left - it says "if that address has an account", and the
     * only failure it reports is one it can see (no server, or the rate limit).
     */
    const request = async (value: string, focusOnError: boolean) => {
        setError(undefined)
        setSending(true)
        try {
            const answer = await authApi.forgotPassword(value)
            setExpiresIn(answer.expiresInMinutes ?? 30)
            setSentTo(value)
            setCooldown(30)
        } catch (requestError) {
            const message = requestError instanceof ApiRequestError
                ? requestError.errors?.email ?? requestError.message
                : t('auth.forgotFailed')
            setError(message)
            if (focusOnError) inputRef.current?.focus()
        } finally {
            setSending(false)
        }
    }

    const submit = (event: FormEvent) => {
        event.preventDefault()
        const value = identifier.trim()

        if (!value) {
            setError(t('auth.errEmailRequired'))
            inputRef.current?.focus()
            return
        }
        const looksEmail = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(value)
        if (!looksEmail) {
            setError(t('auth.errEmailInvalid'))
            inputRef.current?.focus()
            return
        }

        void request(value, true)
    }

    /* ---------------------------- Step 2 ---------------------------- */
    if (sentTo) {
        return (
            <AuthShell>
                <div className={CARD}>
                    <LanguageToggle tone="card" label={false} className="absolute top-3 right-3 z-10"/>
                    <header className="text-center">
                        <LotusMark width={168} className="mx-auto mb-1"/>
                        <h1 className={AUTH_HEADING}>
                            {t('auth.checkInbox')}
                        </h1>
                        {/*
                          * "%%" marks where the masked address goes, so the sentence can be reordered in
                          * Sinhala without splitting the markup in two hard-coded halves.
                          */}
                        <p className={AUTH_SUBTITLE}>
                            {t('auth.checkInboxBody').split('%%')[0]}
                            <b className="font-bold">{mask(sentTo ?? '')}</b>
                            {t('auth.checkInboxBody').split('%%')[1]}
                        </p>
                    </header>

                    <div role="status" aria-live="polite"
                         className="mt-7 flex items-start gap-3 rounded-[10px] border border-sage-600/25 bg-[#eef6ef] px-4 py-3.5 text-ink">
                        <span className="mt-0.5 flex-none text-sage-600"><ResetIcon name="check" size={20}/></span>
                        <span className="text-[.92rem] leading-relaxed">
                            {t('auth.linkExpiry').split('%%')[0]}
                            <b className="font-bold">{expiresIn}</b>
                            {t('auth.linkExpiry').split('%%')[1]}
                        </span>
                    </div>

                    <ul className="mt-6 space-y-2.5 text-[.92rem] leading-relaxed text-[#33566c]">
                        <li className="flex gap-2.5">
                            <span className="mt-0.5 flex-none text-sage-600"><ResetIcon name="mail" size={18}/></span>
                            <span>{t('auth.inboxNote1')}</span>
                        </li>
                        <li className="flex gap-2.5">
                            <span className="mt-0.5 flex-none text-sage-600"><ResetIcon name="shield"
                                                                                        size={18}/></span>
                            <span>{t('auth.inboxNote2')}</span>
                        </li>
                        <li className="flex gap-2.5">
                            <span className="mt-0.5 flex-none text-sage-600"><ResetIcon name="person"
                                                                                        size={18}/></span>
                            <span>{t('auth.inboxNote3')}</span>
                        </li>
                    </ul>

                    <button className={`${PRIMARY} mt-7`} type="button" disabled={cooldown > 0 || sending}
                            onClick={() => {
                                setResent(true)
                                if (sentTo) void request(sentTo, false)
                            }}>
                        <ResetIcon name="mail" size={19}/>
                        {cooldown > 0
                            ? t('auth.resendIn').replace('%%', String(cooldown))
                            : t('auth.resend')}
                    </button>

                    {resent && cooldown > 0 && !error &&
                        <p role="status" className="mt-2.5 text-center text-[.86rem] text-[#3d6b52]">
                            {t('auth.resentTo').replace('%%', mask(sentTo ?? ''))}
                        </p>}

                    {/* A resend can fail on its own (rate limit, server down) - say so in place. */}
                    {error &&
                        <p role="alert" className="mt-2.5 text-center text-[.86rem] font-bold text-status-rose">
                            {error}
                        </p>}

                    <div
                        className="mt-5 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-[#d9d3bf] pt-5 text-[.94rem]">
                        <Link to={authRoutes.login}
                              className="inline-flex min-h-11 items-center px-1 font-bold text-sage-700 hover:underline lg:min-h-0">
                            {t('auth.backToSignIn')}
                        </Link>
                        <span aria-hidden="true" className="text-[#9a9484]">·</span>
                        <button type="button"
                                className="inline-flex min-h-11 items-center px-1 font-bold text-sage-700 hover:underline lg:min-h-0"
                                onClick={() => {
                                    setSentTo(null)
                                    setResent(false)
                                    setCooldown(0)
                                    setIdentifier('')
                                    window.setTimeout(() => inputRef.current?.focus(), 0)
                                }}>
                            {t('auth.useDifferent')}
                        </button>
                    </div>
                </div>
            </AuthShell>
        )
    }

    /* ---------------------------- Step 1 ---------------------------- */
    return (
        <AuthShell>
            <div className={CARD}>
                <LanguageToggle tone="card" label={false} className="absolute top-3 right-3 z-10"/>
                <header className="text-center">
                    <LotusMark width={168} className="mx-auto mb-1"/>
                    <h1 className={AUTH_HEADING}>
                        {t('auth.forgotTitle')}
                    </h1>
                    <p className={AUTH_SUBTITLE}>
                        {t('auth.forgotSubtitle')}
                    </p>
                </header>

                <form className="mt-7 sm:mt-9" onSubmit={submit} noValidate>
                    <label className="block" htmlFor="reset-identifier">
                        <span className="mb-3 block text-base text-[#131313]">{t('auth.email')}</span>
                        <span
                            className={`${FIELD} ${error ? 'border-status-rose shadow-[0_0_0_3px_rgba(173,28,3,.12)]' : ''}`}>
                            <ResetIcon name="person" size={21}/>
                            <input
                                ref={inputRef}
                                id="reset-identifier"
                                className={INPUT}
                                type="email"
                                autoComplete="email"
                                inputMode="email"
                                autoCapitalize="none"
                                spellCheck={false}
                                placeholder={t('auth.emailPlaceholder')}
                                value={identifier}
                                aria-invalid={Boolean(error) || undefined}
                                aria-describedby={error ? 'reset-identifier-error' : undefined}
                                onChange={(event) => {
                                    setIdentifier(event.target.value)
                                    setError(undefined)
                                }}/>
                        </span>
                    </label>
                    {error &&
                        <span id="reset-identifier-error" role="alert"
                              className="mt-2 block text-[.8rem] leading-snug text-status-rose">{error}</span>}

                    <button className={`${PRIMARY} mt-7`} type="submit" disabled={sending}>
                        {sending ? t('auth.sending') : t('auth.sendReset')} <ResetIcon name="arrow" size={19}/>
                    </button>

                    <p className="mt-4 text-center text-[.88rem] leading-relaxed text-[#5b7b8f]">
                        {t('auth.forgotHint1')}
                        <br className="hidden sm:inline"/> {t('auth.forgotHint2')}
                    </p>
                </form>

                <div
                    className="mt-6 flex flex-wrap items-center justify-center gap-x-4 gap-y-1 border-t border-[#d9d3bf] pt-5 text-[.94rem]">
                    <Link to={authRoutes.login}
                          className="inline-flex min-h-11 items-center px-1 font-bold text-sage-700 hover:underline lg:min-h-0">
                        {t('auth.backToLogin')}
                    </Link>
                    <span aria-hidden="true" className="text-[#9a9484]">·</span>
                    <button type="button"
                            className="inline-flex min-h-11 items-center px-1 font-bold text-sage-700 hover:underline lg:min-h-0"
                            onClick={() => navigate(authRoutes.register)}>
                        {t('auth.createAccountLink')}
                    </button>
                </div>
            </div>
        </AuthShell>
    )
}