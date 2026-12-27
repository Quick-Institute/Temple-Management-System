import {useEffect, useMemo, useRef, useState} from 'react'
import {useTranslation} from 'react-i18next'
import type {TFunction} from 'i18next'
import {
    CircleAlert,
    CircleCheck,
    Database,
    Gauge,
    Globe2,
    Loader2,
    Mail,
    RefreshCw,
    ShieldCheck,
    SlidersHorizontal,
} from 'lucide-react'
import {adminRoutes} from '../routes/adminRoutes'
import {AuditFootnote, FormActions, FormCard, FormSection, PageHero,} from '../components/temple/FormPageKit'
import {ApiRequestError} from '../services/authApi'
import {
    type PlatformSettings,
    platformSettingsApi,
    type PlatformSettingsMeta,
    type PlatformSettingsPatch,
    type PlatformStatus,
    type SettingsBounds,
} from '../services/platformSettingsApi'

/*
 * Platform Settings - the deployment, not the person.
 *
 * This is deliberately a different screen from /settings: there, a signed-in account edits its own
 * name and preferences; here, the Super Administrator edits values that apply to every temple and
 * every account at once. The two are not merged, and neither reuses the other's API.
 *
 * Four groups, each wired into code that reads it:
 *
 *   Registration   password rules (utils/password.ts) and the deletion grace window (templeRecords)
 *   Limits         reads per minute before 429 (routes.ts) and failed-email retries (Notification)
 *   Mail           the platform switch, the sender name and the reply-to address (utils/mailer.ts)
 *   Platform       the first-visit language and the contacts the legal pages print
 *
 * Every field states its bounds, because a number refused by the API is better shown as a range
 * than explained after the fact. Nothing here is saved on change: these are system-wide values, so
 * they are reviewed together and committed with one button.
 */

type Form = {
    passwordMinLength: string
    requireUppercase: boolean
    requireNumber: boolean
    requireSymbol: boolean
    deletionGraceDays: string
    readRateLimitPerMinute: string
    emailRetryAttempts: string
    emailEnabled: boolean
    mailFromName: string
    mailReplyTo: string
    defaultLanguage: 'en' | 'si'
    supportEmail: string
    supportPhone: string
}

const formOf = (settings: PlatformSettings): Form => ({
    passwordMinLength: String(settings.registration.passwordMinLength),
    requireUppercase: settings.registration.requireUppercase,
    requireNumber: settings.registration.requireNumber,
    requireSymbol: settings.registration.requireSymbol,
    deletionGraceDays: String(settings.registration.deletionGraceDays),
    readRateLimitPerMinute: String(settings.limits.readRateLimitPerMinute),
    emailRetryAttempts: String(settings.limits.emailRetryAttempts),
    emailEnabled: settings.notifications.emailEnabled,
    mailFromName: settings.notifications.mailFromName,
    mailReplyTo: settings.notifications.mailReplyTo,
    defaultLanguage: settings.platform.defaultLanguage,
    supportEmail: settings.platform.supportEmail,
    supportPhone: settings.platform.supportPhone,
})

const messageOf = (error: unknown, fallback: string) =>
    error instanceof Error ? error.message : fallback

/** A labelled on/off switch that reads as one control to a screen reader. */
const Switch = ({on, label, disabled, onChange}: {
    on: boolean
    label: string
    disabled?: boolean
    onChange: (next: boolean) => void
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={disabled}
        onClick={() => onChange(!on)}
        className={`relative h-6.5 w-12 flex-none rounded-full border transition disabled:cursor-wait disabled:opacity-60 ${
            on ? 'border-sage-700 bg-sage-800' : 'border-line bg-cream'
        }`}>
        <span
            aria-hidden="true"
            className={`absolute top-0.5 h-5 w-5 rounded-full bg-white shadow-sm transition-all ${
                on ? 'left-6' : 'left-0.5'
            }`}/>
    </button>
)

/** One field, with the bounds printed under it. */
const Field = ({id, label, hint, error, children, wide}: {
    id: string
    label: string
    hint: string
    error?: string
    children: React.ReactNode
    wide?: boolean
}) => (
    <div className={wide ? 'md:col-span-2' : undefined}>
        <label htmlFor={id} className="field-label">{label}</label>
        {children}
        {error
            ? <p role="alert" className="field-hint text-status-rose">{error}</p>
            : <p className="field-hint">{hint}</p>}
    </div>
)

/**
 * "2 d 3 h", "4 h 12 m", "37 m", "48 s".
 *
 * The backend reports process uptime in seconds, so anything under an hour used to read "0 h" -
 * a panel that looks broken right after a restart. Opening with the largest unit that is non-zero
 * (and always a second unit) keeps it honest at every age and in both languages.
 */
const formatUptime = (seconds: number, t: TFunction<'translation'>): string => {
    const total = Math.max(0, Math.floor(seconds || 0))
    const days = Math.floor(total / 86400)
    const hours = Math.floor((total % 86400) / 3600)
    const minutes = Math.floor((total % 3600) / 60)
    if (days > 0) return `${t('platform.uptimeDays', {days})} ${t('platform.uptimeHours', {hours})}`
    if (hours > 0) return `${t('platform.uptimeHours', {hours})} ${t('platform.uptimeMinutes', {minutes})}`
    if (minutes > 0) return t('platform.uptimeMinutes', {minutes})
    return t('platform.uptimeSeconds', {seconds: total})
}

export const PlatformSettingsPage = () => {
    const {t} = useTranslation()
    const uptimeText = (seconds: number) => formatUptime(seconds, t)

    const [settings, setSettings] = useState<PlatformSettings | null>(null)
    const [meta, setMeta] = useState<PlatformSettingsMeta | null>(null)
    const [bounds, setBounds] = useState<SettingsBounds | null>(null)
    const [form, setForm] = useState<Form | null>(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [attempt, setAttempt] = useState(0)

    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [saveError, setSaveError] = useState('')
    const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({})

    const [status, setStatus] = useState<PlatformStatus | null>(null)
    const [statusBusy, setStatusBusy] = useState(false)
    const [statusError, setStatusError] = useState('')

    /*
     * The translator, in a ref: the read below must not re-run when the language changes. It did,
     * and switching to Sinhala to read the page in Sinhala quietly threw away every edit on screen -
     * the form was rebuilt from the server's answer while the person was still filling it in.
     */
    const tRef = useRef(t)
    useEffect(() => {
        tRef.current = t
    }, [t])

    /* One read: the values, who last changed them, and the bounds the page prints. */
    useEffect(() => {
        let live = true
        platformSettingsApi
            .get()
            .then((answer) => {
                if (!live) return
                setSettings(answer.settings)
                setMeta(answer.meta)
                setBounds(answer.bounds)
                setForm(formOf(answer.settings))
                setLoadError('')
            })
            .catch((error: unknown) => {
                if (live) setLoadError(messageOf(error, tRef.current('platform.loadFailed')))
            })
            .finally(() => {
                if (live) setLoading(false)
            })
        return () => {
            live = false
        }
    }, [attempt])

    /* The status panel is read once and then on demand: it is a snapshot, not a live feed. */
    const readStatus = () => {
        setStatusBusy(true)
        setStatusError('')
        platformSettingsApi
            .status()
            .then((answer) => setStatus(answer.status))
            .catch((error: unknown) => setStatusError(messageOf(error, t('platform.statusFailed'))))
            .finally(() => setStatusBusy(false))
    }

    /*
     * The first read, separate from `readStatus`: calling that helper here would set the busy flag
     * during the effect body, which React warns about. The panel starts on "reading..." anyway.
     */
    useEffect(() => {
        let live = true
        platformSettingsApi
            .status()
            .then((answer) => {
                if (live) setStatus(answer.status)
            })
            .catch(() => {
                if (live) setStatusError(tRef.current('platform.statusFailed'))
            })
        return () => {
            live = false
        }
    }, [])

    const dirty = useMemo(
        () => Boolean(settings && form && JSON.stringify(form) !== JSON.stringify(formOf(settings))),
        [settings, form],
    )

    const set = <K extends keyof Form>(key: K, value: Form[K]) => {
        setForm((current) => (current ? {...current, [key]: value} : current))
        setFieldErrors((current) => ({...current, [key]: ''}))
        setSaved(false)
    }

    /** Turns the form back into the small patch the API takes - only what actually changed. */
    const patchOf = (form: Form, settings: PlatformSettings): PlatformSettingsPatch => {
        const patch: PlatformSettingsPatch = {}
        const registration: NonNullable<PlatformSettingsPatch['registration']> = {}
        const limits: NonNullable<PlatformSettingsPatch['limits']> = {}
        const notifications: NonNullable<PlatformSettingsPatch['notifications']> = {}
        const platform: NonNullable<PlatformSettingsPatch['platform']> = {}

        if (Number(form.passwordMinLength) !== settings.registration.passwordMinLength) {
            registration.passwordMinLength = Number(form.passwordMinLength)
        }
        if (form.requireUppercase !== settings.registration.requireUppercase) {
            registration.requireUppercase = form.requireUppercase
        }
        if (form.requireNumber !== settings.registration.requireNumber) {
            registration.requireNumber = form.requireNumber
        }
        if (form.requireSymbol !== settings.registration.requireSymbol) {
            registration.requireSymbol = form.requireSymbol
        }
        if (Number(form.deletionGraceDays) !== settings.registration.deletionGraceDays) {
            registration.deletionGraceDays = Number(form.deletionGraceDays)
        }

        if (Number(form.readRateLimitPerMinute) !== settings.limits.readRateLimitPerMinute) {
            limits.readRateLimitPerMinute = Number(form.readRateLimitPerMinute)
        }
        if (Number(form.emailRetryAttempts) !== settings.limits.emailRetryAttempts) {
            limits.emailRetryAttempts = Number(form.emailRetryAttempts)
        }

        if (form.emailEnabled !== settings.notifications.emailEnabled) {
            notifications.emailEnabled = form.emailEnabled
        }
        if (form.mailFromName !== settings.notifications.mailFromName) {
            notifications.mailFromName = form.mailFromName
        }
        if (form.mailReplyTo !== settings.notifications.mailReplyTo) {
            notifications.mailReplyTo = form.mailReplyTo
        }

        if (form.defaultLanguage !== settings.platform.defaultLanguage) {
            platform.defaultLanguage = form.defaultLanguage
        }
        if (form.supportEmail !== settings.platform.supportEmail) {
            platform.supportEmail = form.supportEmail
        }
        if (form.supportPhone !== settings.platform.supportPhone) {
            platform.supportPhone = form.supportPhone
        }

        if (Object.keys(registration).length) patch.registration = registration
        if (Object.keys(limits).length) patch.limits = limits
        if (Object.keys(notifications).length) patch.notifications = notifications
        if (Object.keys(platform).length) patch.platform = platform
        return patch
    }

    const save = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!form || !settings || saving) return

        /*
         * The bounds are checked here as well as on the server, and `noValidate` keeps the browser's
         * own bubble out of it: a native tooltip says the number is wrong in the browser's language
         * and leaves the field's own message empty. One voice, one place, the same sentence the API
         * would have answered with.
         */
        const rangeErrors: Record<string, string> = {}
        const numeric: [string, string, keyof SettingsBounds][] = [
            ['registration.passwordMinLength', form.passwordMinLength, 'passwordMinLength'],
            ['registration.deletionGraceDays', form.deletionGraceDays, 'deletionGraceDays'],
            ['limits.readRateLimitPerMinute', form.readRateLimitPerMinute, 'readRateLimitPerMinute'],
            ['limits.emailRetryAttempts', form.emailRetryAttempts, 'emailRetryAttempts'],
        ]
        for (const [path, raw, key] of numeric) {
            const bound = bounds?.[key]
            const value = Number(raw)
            if (!bound) continue
            if (raw === '' || !Number.isInteger(value) || value < bound.min || value > bound.max) {
                rangeErrors[path] = t('platform.range', {min: bound.min, max: bound.max})
            }
        }
        if (Object.keys(rangeErrors).length > 0) {
            setFieldErrors(rangeErrors)
            setSaveError('')
            setSaving(false)
            return
        }

        const patch = patchOf(form, settings)
        if (Object.keys(patch).length === 0) return

        setSaving(true)
        setSaved(false)
        setSaveError('')
        setFieldErrors({})

        try {
            const answer = await platformSettingsApi.save(patch)
            setSettings(answer.settings)
            setMeta(answer.meta)
            setForm(formOf(answer.settings))
            setSaved(true)
            readStatus()
        } catch (error) {
            if (error instanceof ApiRequestError) {
                setFieldErrors(error.errors ?? {})
                setSaveError(error.message)
            } else {
                setSaveError(messageOf(error, t('platform.saveFailed')))
            }
        } finally {
            setSaving(false)
        }
    }

    const undo = () => {
        if (!settings) return
        setForm(formOf(settings))
        setFieldErrors({})
        setSaveError('')
        setSaved(false)
    }

    const range = (key: keyof SettingsBounds): string => {
        const bound = bounds?.[key]
        return bound ? t('platform.range', {min: bound.min, max: bound.max}) : ''
    }

    return (
        <div className="temple-portal temple-info-scope flex w-full flex-col gap-6">
            <PageHero
                backTo={adminRoutes.dashboard}
                backLabel={t('platform.back')}
                badges={[{label: t('platform.eyebrow')}, {label: t('platform.systemBadge'), tone: 'amber'}]}
                lead={t('platform.lead')}
                title={t('platform.title')}
                meta={meta?.updatedAt
                    ? t('platform.updatedBy', {
                        when: new Date(meta.updatedAt).toLocaleString(),
                        who: meta.updatedBy ?? t('platform.unknownActor'),
                    })
                    : t('platform.neverChanged')}
                verse={{line1: t('platform.verse1'), line2: t('platform.verse2')}}
            />

            {loading ? (
                <div className="card flex items-center gap-3 p-6 text-muted" role="status" aria-busy="true">
                    <Loader2 size={18} className="animate-spin"/> {t('platform.loading')}
                </div>
            ) : loadError || !form || !settings ? (
                <div role="alert"
                     className="card flex flex-col gap-3 border-status-rose/30 bg-lotus-50 p-5 text-status-rose sm:flex-row sm:items-center sm:justify-between">
                    <span className="flex items-start gap-2">
                        <CircleAlert size={18} className="mt-0.5 flex-none"/>
                        <span>{loadError || t('platform.loadFailed')}</span>
                    </span>
                    <button type="button" onClick={() => {
                        setLoading(true)
                        setAttempt((current) => current + 1)
                    }}
                            className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-status-rose/40 bg-white px-3 text-[0.9rem] font-semibold">
                        <RefreshCw size={15}/> {t('platform.retry')}
                    </button>
                </div>
            ) : (
                <>
                    {meta?.usingDefaults && (
                        <p className="card flex items-start gap-2 border-amber-300/60 bg-amber-50 p-3.5 text-[0.9rem] text-amber-900">
                            <CircleAlert size={16} className="mt-0.5 flex-none"/>
                            <span>{t('platform.defaultsNotice')}</span>
                        </p>
                    )}

                    <form onSubmit={save} id="platform-settings-form" noValidate>
                        <FormCard
                            icon="settings"
                            badge={t('platform.formBadge')}
                            heading={t('platform.formTitle')}
                            description={t('platform.formDescription')}
                            side={<span
                                className="inline-flex items-center gap-1.5 rounded-full bg-white px-3 py-1 text-[11px] font-bold uppercase tracking-[0.1em] text-sage-800 ring-1 ring-[#BAE6FD]">
                                <ShieldCheck size={13}/> {t('platform.superAdminOnly')}
                            </span>}>

                            {saveError && (
                                <div className="md:col-span-2">
                                    <p role="alert"
                                       className="flex items-start gap-2 rounded-lg border border-status-rose/30 bg-lotus-50 px-3 py-2 text-[0.92rem] text-status-rose">
                                        <CircleAlert size={16} className="mt-0.5 flex-none"/>
                                        <span>{saveError}</span>
                                    </p>
                                </div>
                            )}
                            {saved && (
                                <div className="md:col-span-2">
                                    <p role="status"
                                       className="flex items-center gap-2 rounded-lg border border-accent-green/30 bg-accent-green-50 px-3 py-2 text-[0.92rem] text-accent-green">
                                        <CircleCheck size={16}/> {t('platform.saved')}
                                    </p>
                                </div>
                            )}

                            {/* ------------------------------------------ registration rules */}
                            <div className="md:col-span-2">
                                <FormSection id="sec-registration" step={1} tone="emerald" icon="badge"
                                             title={t('platform.registrationTitle')}
                                             seal={t('platform.registrationSeal')}>
                                    <Field id="passwordMinLength" label={t('platform.passwordMinLength')}
                                           hint={range('passwordMinLength')}
                                           error={fieldErrors['registration.passwordMinLength']}>
                                        <input
                                            id="passwordMinLength" type="number" inputMode="numeric"
                                            min={bounds?.passwordMinLength.min} max={bounds?.passwordMinLength.max}
                                            className="field-input" value={form.passwordMinLength}
                                            onChange={(event) => set('passwordMinLength', event.target.value.replace(/\D/g, ''))}/>
                                    </Field>
                                    <Field id="deletionGraceDays" label={t('platform.deletionGraceDays')}
                                           hint={t('platform.deletionGraceDaysHint', {range: range('deletionGraceDays')})}
                                           error={fieldErrors['registration.deletionGraceDays']}>
                                        <input
                                            id="deletionGraceDays" type="number" inputMode="numeric"
                                            min={bounds?.deletionGraceDays.min} max={bounds?.deletionGraceDays.max}
                                            className="field-input" value={form.deletionGraceDays}
                                            onChange={(event) => set('deletionGraceDays', event.target.value.replace(/\D/g, ''))}/>
                                    </Field>

                                    {([
                                        ['requireUppercase', 'platform.requireUppercase', 'platform.requireUppercaseHint'],
                                        ['requireNumber', 'platform.requireNumber', 'platform.requireNumberHint'],
                                        ['requireSymbol', 'platform.requireSymbol', 'platform.requireSymbolHint'],
                                    ] as const).map(([key, labelKey, hintKey]) => (
                                        <div key={key}
                                             className="flex items-start justify-between gap-4 rounded-lg border border-line-soft px-3 py-2.5 md:col-span-2">
                                            <span className="min-w-0">
                                                <span className="block text-[0.96rem] font-semibold text-ink">
                                                    {t(labelKey)}
                                                </span>
                                                <span
                                                    className="mt-0.5 block text-[0.85rem] text-muted">{t(hintKey)}</span>
                                            </span>
                                            <Switch on={form[key]} label={t(labelKey)} disabled={saving}
                                                    onChange={(next) => set(key, next)}/>
                                        </div>
                                    ))}
                                </FormSection>
                            </div>

                            {/* ------------------------------------------------ limits */}
                            <div className="md:col-span-2">
                                <FormSection id="sec-limits" step={2} tone="sky" icon="speed"
                                             title={t('platform.limitsTitle')}
                                             seal={t('platform.limitsSeal')}>
                                    <Field id="readRateLimitPerMinute" label={t('platform.readRateLimitPerMinute')}
                                           hint={t('platform.readRateLimitPerMinuteHint', {range: range('readRateLimitPerMinute')})}
                                           error={fieldErrors['limits.readRateLimitPerMinute']}>
                                        <input
                                            id="readRateLimitPerMinute" type="number" inputMode="numeric"
                                            min={bounds?.readRateLimitPerMinute.min}
                                            max={bounds?.readRateLimitPerMinute.max}
                                            className="field-input" value={form.readRateLimitPerMinute}
                                            onChange={(event) => set('readRateLimitPerMinute', event.target.value.replace(/\D/g, ''))}/>
                                    </Field>
                                    <Field id="emailRetryAttempts" label={t('platform.emailRetryAttempts')}
                                           hint={t('platform.emailRetryAttemptsHint', {range: range('emailRetryAttempts')})}
                                           error={fieldErrors['limits.emailRetryAttempts']}>
                                        <input
                                            id="emailRetryAttempts" type="number" inputMode="numeric"
                                            min={bounds?.emailRetryAttempts.min} max={bounds?.emailRetryAttempts.max}
                                            className="field-input" value={form.emailRetryAttempts}
                                            onChange={(event) => set('emailRetryAttempts', event.target.value.replace(/\D/g, ''))}/>
                                    </Field>
                                </FormSection>
                            </div>

                            {/* -------------------------------------------------- mail */}
                            <div className="md:col-span-2">
                                <FormSection id="sec-mail" step={3} tone="indigo" icon="mail"
                                             title={t('platform.mailTitle')}
                                             seal={t('platform.mailSeal')}>
                                    <div
                                        className="flex items-start justify-between gap-4 rounded-lg border border-line-soft px-3 py-2.5 md:col-span-2">
                                        <span className="min-w-0">
                                            <span className="block text-[0.96rem] font-semibold text-ink">
                                                {t('platform.emailEnabled')}
                                            </span>
                                            <span className="mt-0.5 block text-[0.85rem] text-muted">
                                                {t('platform.emailEnabledHint')}
                                            </span>
                                        </span>
                                        <Switch on={form.emailEnabled} label={t('platform.emailEnabled')}
                                                disabled={saving} onChange={(next) => set('emailEnabled', next)}/>
                                    </div>

                                    <Field id="mailFromName" label={t('platform.mailFromName')}
                                           hint={t('platform.mailFromNameHint')}
                                           error={fieldErrors['notifications.mailFromName']}>
                                        <input id="mailFromName" type="text" className="field-input"
                                               maxLength={80} value={form.mailFromName}
                                               onChange={(event) => set('mailFromName', event.target.value)}/>
                                    </Field>
                                    <Field id="mailReplyTo" label={t('platform.mailReplyTo')}
                                           hint={t('platform.mailReplyToHint')}
                                           error={fieldErrors['notifications.mailReplyTo']}>
                                        <input id="mailReplyTo" type="email" className="field-input"
                                               value={form.mailReplyTo}
                                               onChange={(event) => set('mailReplyTo', event.target.value)}/>
                                    </Field>
                                </FormSection>
                            </div>

                            {/* ---------------------------------------------- platform */}
                            <div className="md:col-span-2">
                                <FormSection id="sec-platform" step={4} tone="purple" icon="tune"
                                             title={t('platform.platformTitle')}
                                             seal={t('platform.platformSeal')}>
                                    <div className="md:col-span-2">
                                        <p className="field-label">{t('platform.defaultLanguage')}</p>
                                        <div className="flex flex-wrap gap-2" role="group"
                                             aria-label={t('platform.defaultLanguage')}>
                                            {(['en', 'si'] as const).map((key) => {
                                                const selected = form.defaultLanguage === key
                                                return (
                                                    <button key={key} type="button" lang={key}
                                                            aria-pressed={selected}
                                                            onClick={() => set('defaultLanguage', key)}
                                                            className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-4 text-[0.96rem] font-semibold transition ${
                                                                selected
                                                                    ? 'border-sage-800 bg-sage-800 text-white shadow-sm'
                                                                    : 'border-line bg-white text-ink-soft hover:border-sage-300 hover:text-ink'
                                                            }`}>
                                                        {key === 'en' ? 'English' : 'සිංහල'}
                                                    </button>
                                                )
                                            })}
                                        </div>
                                        <p className="field-hint">{t('platform.defaultLanguageHint')}</p>
                                    </div>

                                    <Field id="supportEmail" label={t('platform.supportEmail')}
                                           hint={t('platform.supportEmailHint')}
                                           error={fieldErrors['platform.supportEmail']}>
                                        <input id="supportEmail" type="email" className="field-input"
                                               value={form.supportEmail}
                                               onChange={(event) => set('supportEmail', event.target.value)}/>
                                    </Field>
                                    <Field id="supportPhone" label={t('platform.supportPhone')}
                                           hint={t('platform.supportPhoneHint')}
                                           error={fieldErrors['platform.supportPhone']}>
                                        <input id="supportPhone" type="tel" className="field-input"
                                               value={form.supportPhone}
                                               onChange={(event) => set('supportPhone', event.target.value)}/>
                                    </Field>
                                </FormSection>
                            </div>

                            <div className="md:col-span-2">
                                <FormActions
                                    cancel={
                                        <button type="button" onClick={undo} disabled={!dirty || saving}
                                                className="inline-flex w-full items-center justify-center gap-1.5 rounded-xl border border-line bg-white px-4 py-2.5 text-[13px] font-semibold text-ink-soft transition hover:bg-cream disabled:cursor-not-allowed disabled:opacity-50 sm:w-auto">
                                            <RefreshCw size={15}/> {t('platform.undo')}
                                        </button>
                                    }>
                                    <button type="submit" disabled={saving || !dirty}
                                            className="inline-flex w-full items-center justify-center gap-2 rounded-xl border border-sky-400/50 bg-sage-600 px-5 py-2.5 text-[13px] font-bold text-white shadow-md shadow-sky-600/25 transition hover:bg-sage-700 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto">
                                        {saving
                                            ? <><Loader2 size={16} className="animate-spin"/> {t('platform.saving')}</>
                                            : <><CircleCheck size={16}/> {t('platform.save')}</>}
                                    </button>
                                </FormActions>
                            </div>
                        </FormCard>
                    </form>

                    {/* ------------------------------------------------ status panel */}
                    <section className="card p-4 sm:p-5" aria-labelledby="status-heading">
                        <div className="mb-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
                            <h2 id="status-heading"
                                className="flex items-center gap-2 text-[1rem] font-bold text-ink">
                                <Gauge size={17} className="text-sage-700"/> {t('platform.statusTitle')}
                            </h2>
                            <button type="button" onClick={readStatus} disabled={statusBusy}
                                    className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[0.88rem] font-semibold text-ink-soft transition hover:bg-cream disabled:cursor-wait disabled:opacity-60">
                                <RefreshCw size={14} className={statusBusy ? 'animate-spin' : undefined}/>
                                {t('platform.statusRefresh')}
                            </button>
                        </div>
                        <p className="mb-4 text-[0.85rem] text-muted">{t('platform.statusLead')}</p>

                        {statusError && (
                            <p role="alert" className="mb-3 text-[0.9rem] text-status-rose">{statusError}</p>
                        )}

                        {status ? (
                            <dl className="grid grid-cols-1 gap-2.5 sm:grid-cols-2 lg:grid-cols-3">
                                {[
                                    {
                                        key: 'database',
                                        label: t('platform.statusDatabase'),
                                        value: status.database ? t('platform.up') : t('platform.down'),
                                        ok: status.database,
                                        icon: Database,
                                    },
                                    {
                                        key: 'smtp',
                                        label: t('platform.statusSmtp'),
                                        value: status.smtpConfigured ? t('platform.configured') : t('platform.notConfigured'),
                                        ok: status.smtpConfigured,
                                        icon: Mail,
                                    },
                                    {
                                        key: 'mail',
                                        label: t('platform.statusMailChannel'),
                                        value: status.mailDelivering ? t('platform.delivering') : t('platform.held'),
                                        ok: status.mailDelivering,
                                        icon: Mail,
                                    },
                                    {
                                        key: 'version',
                                        label: t('platform.statusVersion'),
                                        value: status.version,
                                        ok: true,
                                        icon: SlidersHorizontal,
                                    },
                                    {
                                        key: 'node',
                                        label: t('platform.statusNode'),
                                        value: status.node,
                                        ok: true,
                                        icon: Globe2,
                                    },
                                    {
                                        key: 'uptime',
                                        label: t('platform.statusUptime'),
                                        value: uptimeText(status.uptimeSeconds),
                                        ok: true,
                                        icon: Gauge,
                                    },
                                    {
                                        key: 'temples',
                                        label: t('platform.statusTemples'),
                                        value: String(status.counts.temples ?? '-'),
                                        ok: true,
                                        icon: Database,
                                    },
                                    {
                                        key: 'users',
                                        label: t('platform.statusUsers'),
                                        value: String(status.counts.users ?? '-'),
                                        ok: true,
                                        icon: Database,
                                    },
                                    {
                                        key: 'notifications',
                                        label: t('platform.statusNotifications'),
                                        value: `${status.counts.notifications ?? '-'} (${status.counts.unread ?? '-'} ${t('platform.statusUnread')})`,
                                        ok: true,
                                        icon: Mail,
                                    },
                                ].map((row) => {
                                    const Icon = row.icon
                                    return (
                                        <div key={row.key}
                                             className="flex items-center justify-between gap-2 rounded-lg border border-line-soft bg-white px-3 py-2.5">
                                            <dt className="flex min-w-0 items-center gap-2 text-[0.85rem] text-muted">
                                                <Icon size={14} className="flex-none text-sage-700"/>
                                                <span className="truncate">{row.label}</span>
                                            </dt>
                                            <dd className={`flex-none text-[0.88rem] font-semibold ${row.ok ? 'text-ink' : 'text-status-rose'}`}>
                                                {row.value}
                                            </dd>
                                        </div>
                                    )
                                })}
                            </dl>
                        ) : (
                            !statusError && (
                                <p className="flex items-center gap-2 text-[0.9rem] text-muted" role="status">
                                    <Loader2 size={15} className="animate-spin"/> {t('platform.statusLoading')}
                                </p>
                            )
                        )}
                    </section>
                </>
            )}

            <AuditFootnote note={t('platform.auditNote')} badge={t('platform.superAdminOnly')}/>
        </div>
    )
}

export default PlatformSettingsPage