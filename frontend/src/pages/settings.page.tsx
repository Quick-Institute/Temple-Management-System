import {useEffect, useMemo, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {
    BadgeCheck,
    BellRing,
    Building2,
    CircleAlert,
    CircleCheck,
    Globe2,
    KeyRound,
    Loader2,
    LogOut,
    Mail,
    RefreshCw,
    Save,
    ShieldCheck,
    Smartphone,
    Undo2,
    UserRound,
} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {usePermissions} from '../hooks/usePermissions'
import {prettyDate} from '../data/templeStatus'
import {ApiRequestError} from '../services/authApi'
import {type Profile, profileApi, type ProfilePreferences} from '../services/profileApi'

/*
 * Settings - the signed-in person's own account.
 *
 * Three cards, one API module behind them (services/profileApi.ts -> backend/src/controllers/profile.ts):
 *
 *   Personal details  PATCH /api/profile             name, phone, and the address block for a family user
 *   Password          POST  /api/profile/password    the current password is checked before the change
 *   Preferences       PATCH /api/profile/preferences language and the notification switches
 *
 * The email address, the role and the account status are shown but never editable here: the email is
 * what the verification link was mailed to, and the other two are the office's decision. The server
 * refuses them as well, so this is not only a disabled input.
 */

const LANGUAGES: { key: 'en' | 'si'; label: string }[] = [
    {key: 'en', label: 'English'},
    {key: 'si', label: 'සිංහල'},
]

/** The switches, in the order the card shows them. */
const NOTICES: {
    key: 'emailUpdates' | 'danaReminders' | 'smsAlerts';
    labelKey: string;
    hintKey: string;
    icon: typeof Mail
}[] = [
    {key: 'emailUpdates', labelKey: 'settings.noticeEmail', hintKey: 'settings.noticeEmailHint', icon: Mail},
    {key: 'danaReminders', labelKey: 'settings.noticeDana', hintKey: 'settings.noticeDanaHint', icon: BellRing},
    {key: 'smsAlerts', labelKey: 'settings.noticeSms', hintKey: 'settings.noticeSmsHint', icon: Smartphone},
]

type Errors = Record<string, string>
type Form = {
    firstName: string;
    lastName: string;
    phone: string;
    address: string;
    village: string;
    district: string;
    postalCode: string
}

const formOf = (profile: Profile): Form => ({
    firstName: profile.firstName ?? '',
    lastName: profile.lastName ?? '',
    phone: profile.phone ?? '',
    address: profile.address ?? '',
    village: profile.village ?? '',
    district: profile.district ?? '',
    postalCode: profile.postalCode ?? '',
})

const messageOf = (error: unknown, fallback: string): string =>
    error instanceof ApiRequestError || error instanceof Error ? error.message : fallback

/** A small on/off switch that reads as one control to a screen reader. */
const Toggle = ({on, busy, label, onChange}: {
    on: boolean
    busy: boolean
    label: string
    onChange: (next: boolean) => void
}) => (
    <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={label}
        disabled={busy}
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

export const SettingsPage = () => {
    const {t, i18n} = useTranslation()
    const {applyProfile, signOut} = useAuth()
    const {roleLabel} = usePermissions()

    /* The profile the page is showing, and the copy of its editable fields the form works on. */
    const [profile, setProfile] = useState<Profile | null>(null)
    const [form, setForm] = useState<Form | null>(null)
    const [loading, setLoading] = useState(true)
    const [loadError, setLoadError] = useState('')
    const [attempt, setAttempt] = useState(0)

    const [saving, setSaving] = useState(false)
    const [saved, setSaved] = useState(false)
    const [formErrors, setFormErrors] = useState<Errors>({})
    const [saveError, setSaveError] = useState('')

    const [passwords, setPasswords] = useState({current: '', next: '', confirm: ''})
    const [passwordBusy, setPasswordBusy] = useState(false)
    const [passwordErrors, setPasswordErrors] = useState<Errors>({})
    const [passwordFlash, setPasswordFlash] = useState('')

    const [preferences, setPreferences] = useState<ProfilePreferences | null>(null)
    const [preferenceBusy, setPreferenceBusy] = useState<string | null>(null)
    const [preferenceError, setPreferenceError] = useState('')

    /* One read: the profile, the form copy and the switches all come from the same answer. */
    useEffect(() => {
        let live = true

        profileApi
            .get()
            .then((answer) => {
                if (!live) return
                setProfile(answer.profile)
                setForm(formOf(answer.profile))
                setPreferences(answer.profile.preferences)
                setLoadError('')
            })
            .catch((error: unknown) => {
                if (live) setLoadError(messageOf(error, t('settings.loadFailed')))
            })
            .finally(() => {
                if (live) setLoading(false)
            })

        return () => {
            live = false
        }
    }, [attempt, t])

    const isFamily = profile?.role === 'family-user'
    const dirty = useMemo(
        () => Boolean(profile && form && JSON.stringify(form) !== JSON.stringify(formOf(profile))),
        [profile, form],
    )

    const field = (key: keyof Form) => ({
        value: form?.[key] ?? '',
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            const value = event.target.value
            setForm((current) => (current ? {...current, [key]: value} : current))
            setFormErrors((current) => ({...current, [key]: ''}))
            setSaved(false)
        },
        'aria-invalid': formErrors[key] ? true : undefined,
    })

    const save = async (event: React.FormEvent) => {
        event.preventDefault()
        if (!form || saving) return

        setSaving(true)
        setSaved(false)
        setSaveError('')
        setFormErrors({})

        try {
            const answer = await profileApi.save({
                firstName: form.firstName,
                lastName: form.lastName,
                phone: form.phone,
                ...(isFamily
                    ? {
                        address: form.address,
                        village: form.village,
                        district: form.district,
                        postalCode: form.postalCode,
                    }
                    : {}),
            })
            setProfile(answer.profile)
            setForm(formOf(answer.profile))
            /* The top bar shows this person's name, so it is rewritten with the saved answer. */
            applyProfile(answer.profile)
            setSaved(true)
        } catch (error) {
            if (error instanceof ApiRequestError) {
                setFormErrors(error.errors ?? {})
                setSaveError(error.message)
            } else {
                setSaveError(messageOf(error, t('settings.saveFailed')))
            }
        } finally {
            setSaving(false)
        }
    }

    const changePassword = async (event: React.FormEvent) => {
        event.preventDefault()
        if (passwordBusy) return

        const errors: Errors = {}
        if (!passwords.current) errors.currentPassword = t('settings.errCurrentRequired')
        if (!passwords.next) errors.newPassword = t('settings.errNewRequired')
        if (passwords.next && passwords.next !== passwords.confirm) {
            errors.confirmPassword = t('settings.errMismatch')
        }
        setPasswordErrors(errors)
        setPasswordFlash('')
        if (Object.keys(errors).length > 0) return

        setPasswordBusy(true)
        try {
            await profileApi.changePassword(passwords.current, passwords.next)
            setPasswords({current: '', next: '', confirm: ''})
            setPasswordFlash(t('settings.passwordChanged'))
        } catch (error) {
            if (error instanceof ApiRequestError) {
                setPasswordErrors(error.errors ?? {})
                if (!error.errors) setPasswordErrors({currentPassword: error.message})
            } else {
                setPasswordErrors({currentPassword: messageOf(error, t('settings.passwordFailed'))})
            }
        } finally {
            setPasswordBusy(false)
        }
    }

    /** A switch or the language: shown at once, saved behind, put back if the server refuses. */
    const changePreferences = async (patch: Partial<ProfilePreferences>, key: string) => {
        if (!preferences || preferenceBusy) return
        const previous = preferences
        setPreferenceError('')
        setPreferenceBusy(key)
        setPreferences({...preferences, ...patch})

        try {
            const answer = await profileApi.savePreferences(patch)
            setPreferences(answer.preferences)
            if (patch.language && patch.language !== i18n.resolvedLanguage) {
                void i18n.changeLanguage(patch.language)
            }
        } catch (error) {
            setPreferences(previous)
            setPreferenceError(messageOf(error, t('settings.preferenceFailed')))
        } finally {
            setPreferenceBusy(null)
        }
    }

    /* Retry is an event, so asking for the read again may put the skeleton back up. */
    const retry = () => {
        setLoading(true)
        setAttempt((current) => current + 1)
    }

    /*
     * No shell here: /settings and /profile both sit inside PortalLayout, which is itself an
     * AppShell (layouts/MainLayout.tsx). Wrapping the page again drew a second side menu and a
     * second top bar inside the first one.
     */
    return (
        <div className="mx-auto flex max-w-380 flex-col gap-4">

            {/* ------------------------------------------------------------ header */}
            <header>
                    <span className="eyebrow inline-flex items-center gap-1.5">
                        <UserRound size={13}/> {t('settings.eyebrow')}
                    </span>
                <h1 className="mt-2 font-temple text-[1.85rem] leading-tight font-semibold text-sage-900 sm:text-[2.1rem]">
                    {t('settings.title')}
                </h1>
                <p className="mt-1.5 max-w-[70ch] text-[1.02rem] leading-relaxed text-ink-soft">
                    {t('settings.lead')}
                </p>
            </header>

            {loadError && (
                <div role="alert"
                     className="flex flex-wrap items-center gap-2.5 rounded-xl border border-status-rose/30 bg-lotus-50 px-4 py-3 text-[1rem] text-status-rose">
                    <CircleAlert size={18} className="flex-none"/>
                    <span className="flex-1">{loadError}</span>
                    <button type="button" onClick={retry}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-status-rose px-3 text-[0.93rem] font-semibold text-white transition hover:brightness-95">
                        <RefreshCw size={14}/> {t('settings.retry')}
                    </button>
                </div>
            )}

            {loading && !profile ? (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" aria-busy="true">
                    <div className="section-card h-64 animate-pulse"/>
                    <div className="section-card h-96 animate-pulse"/>
                </div>
            ) : profile && form && preferences ? (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)] lg:items-start">

                    {/* ------------------------------------------------- who you are */}
                    <section className="section-card overflow-hidden lg:sticky lg:top-24">
                        <div
                            className="flex flex-col items-center gap-3 border-b border-line-soft bg-cream/60 px-5 py-6 text-center">
                                <span
                                    className="grid h-16 w-16 place-items-center rounded-full bg-gold-500 text-[1.3rem] font-bold text-sage-950 ring-2 ring-gold-200">
                                    {(form.firstName.charAt(0) + form.lastName.charAt(0)).toUpperCase() || profile.email.slice(0, 2).toUpperCase()}
                                </span>
                            <div className="min-w-0">
                                <h2 className="truncate font-temple text-[1.3rem] font-semibold text-ink">
                                    {`${form.firstName} ${form.lastName}`.trim() || t('settings.unnamed')}
                                </h2>
                                <p className="mt-0.5 text-[0.92rem] text-ink-soft">{roleLabel}</p>
                            </div>
                            <span className="badge badge-muted">{t(`settings.status.${profile.status}`)}</span>
                        </div>

                        <dl className="flex flex-col gap-3.5 px-5 py-4 text-[0.98rem]">
                            <div className="flex items-start gap-2.5">
                                <Mail size={16} className="mt-0.5 flex-none text-muted"/>
                                <div className="min-w-0">
                                    <dt className="text-[0.78rem] font-bold tracking-[0.08em] text-muted uppercase">
                                        {t('settings.email')}
                                    </dt>
                                    <dd className="mt-0.5 wrap-break-word text-ink">{profile.email}</dd>
                                    <dd className="mt-1 flex items-center gap-1.5 text-[0.86rem]">
                                        {profile.emailVerified ? (
                                            <span className="inline-flex items-center gap-1 text-accent-green">
                                                    <BadgeCheck size={13}/> {t('settings.verified')}
                                                </span>
                                        ) : (
                                            <span className="inline-flex items-center gap-1 text-status-amber">
                                                    <CircleAlert size={13}/> {t('settings.unverified')}
                                                </span>
                                        )}
                                    </dd>
                                </div>
                            </div>

                            {profile.templeName && (
                                <div className="flex items-start gap-2.5">
                                    <Building2 size={16} className="mt-0.5 flex-none text-muted"/>
                                    <div className="min-w-0">
                                        <dt className="text-[0.78rem] font-bold tracking-[0.08em] text-muted uppercase">
                                            {t('settings.temple')}
                                        </dt>
                                        <dd className="mt-0.5 wrap-break-word text-ink">{profile.templeName}</dd>
                                        {profile.templeCode && (
                                            <dd className="mt-0.5 font-mono text-[0.86rem] text-muted">{profile.templeCode}</dd>
                                        )}
                                    </div>
                                </div>
                            )}

                            {profile.createdAt && (
                                <div className="flex items-start gap-2.5">
                                    <ShieldCheck size={16} className="mt-0.5 flex-none text-muted"/>
                                    <div className="min-w-0">
                                        <dt className="text-[0.78rem] font-bold tracking-[0.08em] text-muted uppercase">
                                            {t('settings.memberSince')}
                                        </dt>
                                        <dd className="mt-0.5 text-ink">
                                            {/* The API sends a full timestamp; the formatter wants the day. */}
                                            {prettyDate(profile.createdAt.slice(0, 10), i18n.language)}
                                        </dd>
                                    </div>
                                </div>
                            )}
                        </dl>

                        <div className="border-t border-line-soft px-5 py-3.5">
                            <button type="button" onClick={signOut}
                                    className="inline-flex items-center gap-1.5 text-[0.95rem] font-semibold text-ink-soft transition hover:text-status-rose">
                                <LogOut size={15}/> {t('settings.signOut')}
                            </button>
                        </div>
                    </section>

                    {/* ------------------------------------------------- the three cards */}
                    <div className="flex flex-col gap-4">

                        {/* -------- personal details -------- */}
                        <section className="section-card overflow-hidden">
                            <div className="section-card-head">
                                    <span
                                        className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-accent-blue-50 text-status-blue">
                                        <UserRound size={19}/>
                                    </span>
                                <div className="min-w-0">
                                    <h2 className="font-temple text-[1.24rem] font-semibold text-ink">
                                        {t('settings.profileTitle')}
                                    </h2>
                                    <p className="text-[0.92rem] text-ink-soft">{t('settings.profileLead')}</p>
                                </div>
                            </div>

                            <form onSubmit={save} noValidate className="flex flex-col gap-3.5 px-4 py-4 sm:px-5">
                                {saved && (
                                    <p role="status"
                                       className="flex items-center gap-2 rounded-lg border border-accent-green/30 bg-accent-green-50 px-3 py-2 text-[0.95rem] text-accent-green">
                                        <CircleCheck size={16}/> {t('settings.saved')}
                                    </p>
                                )}
                                {saveError && (
                                    <p role="alert"
                                       className="flex items-start gap-2 rounded-lg border border-status-rose/30 bg-lotus-50 px-3 py-2 text-[0.95rem] text-status-rose">
                                        <CircleAlert size={16} className="mt-0.5 flex-none"/>
                                        <span>{saveError}</span>
                                    </p>
                                )}

                                <div className="grid gap-3.5 sm:grid-cols-2">
                                    <div>
                                        <label className="field-label" htmlFor="settings-first">
                                            {t('settings.firstName')}
                                        </label>
                                        <input id="settings-first" className="field-input" autoComplete="given-name"
                                               {...field('firstName')}/>
                                        {formErrors.firstName && <p className="field-error">{formErrors.firstName}</p>}
                                    </div>
                                    <div>
                                        <label className="field-label" htmlFor="settings-last">
                                            {t('settings.lastName')}
                                        </label>
                                        <input id="settings-last" className="field-input" autoComplete="family-name"
                                               {...field('lastName')}/>
                                        {formErrors.lastName && <p className="field-error">{formErrors.lastName}</p>}
                                    </div>
                                    <div className="sm:col-span-2">
                                        <label className="field-label" htmlFor="settings-phone">
                                            {t('settings.phone')}
                                        </label>
                                        <input id="settings-phone" className="field-input" inputMode="tel"
                                               autoComplete="tel" {...field('phone')}/>
                                        {formErrors.phone ? (
                                            <p className="field-error">{formErrors.phone}</p>
                                        ) : (
                                            <p className="field-hint">{t('settings.phoneHint')}</p>
                                        )}
                                    </div>
                                </div>

                                {isFamily && (
                                    <div className="grid gap-3.5 border-t border-line-soft pt-3.5 sm:grid-cols-2">
                                        <div className="sm:col-span-2">
                                            <label className="field-label" htmlFor="settings-address">
                                                {t('settings.address')}
                                            </label>
                                            <input id="settings-address" className="field-input"
                                                   autoComplete="street-address" {...field('address')}/>
                                            {formErrors.address && <p className="field-error">{formErrors.address}</p>}
                                        </div>
                                        <div>
                                            <label className="field-label" htmlFor="settings-village">
                                                {t('settings.village')}
                                            </label>
                                            <input id="settings-village" className="field-input" {...field('village')}/>
                                            {formErrors.village && <p className="field-error">{formErrors.village}</p>}
                                        </div>
                                        <div>
                                            <label className="field-label" htmlFor="settings-district">
                                                {t('settings.district')}
                                            </label>
                                            <input id="settings-district"
                                                   className="field-input" {...field('district')}/>
                                            {formErrors.district &&
                                                <p className="field-error">{formErrors.district}</p>}
                                        </div>
                                        <div>
                                            <label className="field-label" htmlFor="settings-postal">
                                                {t('settings.postalCode')}
                                            </label>
                                            <input id="settings-postal" className="field-input" inputMode="numeric"
                                                   autoComplete="postal-code" {...field('postalCode')}/>
                                            {formErrors.postalCode &&
                                                <p className="field-error">{formErrors.postalCode}</p>}
                                        </div>
                                    </div>
                                )}

                                <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3.5">
                                    <button type="submit" className="btn btn-primary btn-sm"
                                            disabled={saving || !dirty}>
                                        {saving ? <Loader2 size={16} className="animate-spin"/> :
                                            <Save size={16}/>} {t('settings.save')}
                                    </button>
                                    <button type="button" className="btn btn-outline btn-sm"
                                            disabled={saving || !dirty}
                                            onClick={() => {
                                                setForm(formOf(profile))
                                                setFormErrors({})
                                                setSaveError('')
                                                setSaved(false)
                                            }}>
                                        <Undo2 size={16}/> {t('settings.reset')}
                                    </button>
                                    <span className="text-[0.88rem] text-muted">
                                            {t('settings.emailLocked')}
                                        </span>
                                </div>
                            </form>
                        </section>

                        {/* -------- password -------- */}
                        <section className="section-card overflow-hidden">
                            <div className="section-card-head">
                                    <span
                                        className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-accent-gold-50 text-status-amber">
                                        <KeyRound size={19}/>
                                    </span>
                                <div className="min-w-0">
                                    <h2 className="font-temple text-[1.24rem] font-semibold text-ink">
                                        {t('settings.passwordTitle')}
                                    </h2>
                                    <p className="text-[0.92rem] text-ink-soft">{t('settings.passwordLead')}</p>
                                </div>
                            </div>

                            <form onSubmit={changePassword} noValidate
                                  className="flex flex-col gap-3.5 px-4 py-4 sm:px-5">
                                {passwordFlash && (
                                    <p role="status"
                                       className="flex items-center gap-2 rounded-lg border border-accent-green/30 bg-accent-green-50 px-3 py-2 text-[0.95rem] text-accent-green">
                                        <CircleCheck size={16}/> {passwordFlash}
                                    </p>
                                )}

                                <div className="grid gap-3.5 sm:grid-cols-3">
                                    <div>
                                        <label className="field-label" htmlFor="settings-current">
                                            {t('settings.currentPassword')}
                                        </label>
                                        <input id="settings-current" type="password" className="field-input"
                                               autoComplete="current-password"
                                               value={passwords.current}
                                               onChange={(event) => {
                                                   setPasswords({...passwords, current: event.target.value})
                                                   setPasswordErrors((current) => ({...current, currentPassword: ''}))
                                               }}/>
                                        {passwordErrors.currentPassword &&
                                            <p className="field-error">{passwordErrors.currentPassword}</p>}
                                    </div>
                                    <div>
                                        <label className="field-label" htmlFor="settings-new">
                                            {t('settings.newPassword')}
                                        </label>
                                        <input id="settings-new" type="password" className="field-input"
                                               autoComplete="new-password"
                                               value={passwords.next}
                                               onChange={(event) => {
                                                   setPasswords({...passwords, next: event.target.value})
                                                   setPasswordErrors((current) => ({...current, newPassword: ''}))
                                               }}/>
                                        {passwordErrors.newPassword &&
                                            <p className="field-error">{passwordErrors.newPassword}</p>}
                                    </div>
                                    <div>
                                        <label className="field-label" htmlFor="settings-confirm">
                                            {t('settings.confirmPassword')}
                                        </label>
                                        <input id="settings-confirm" type="password" className="field-input"
                                               autoComplete="new-password"
                                               value={passwords.confirm}
                                               onChange={(event) => {
                                                   setPasswords({...passwords, confirm: event.target.value})
                                                   setPasswordErrors((current) => ({...current, confirmPassword: ''}))
                                               }}/>
                                        {passwordErrors.confirmPassword &&
                                            <p className="field-error">{passwordErrors.confirmPassword}</p>}
                                    </div>
                                </div>

                                <div className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3.5">
                                    <button type="submit" className="btn btn-primary btn-sm" disabled={passwordBusy}>
                                        {passwordBusy ? <Loader2 size={16} className="animate-spin"/> :
                                            <KeyRound size={16}/>} {t('settings.changePassword')}
                                    </button>
                                    <span className="text-[0.88rem] text-muted">{t('settings.passwordRule')}</span>
                                </div>
                            </form>
                        </section>

                        {/* -------- preferences -------- */}
                        <section className="section-card overflow-hidden">
                            <div className="section-card-head">
                                    <span
                                        className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-accent-purple-50 text-accent-purple">
                                        <Globe2 size={19}/>
                                    </span>
                                <div className="min-w-0">
                                    <h2 className="font-temple text-[1.24rem] font-semibold text-ink">
                                        {t('settings.preferencesTitle')}
                                    </h2>
                                    <p className="text-[0.92rem] text-ink-soft">{t('settings.preferencesLead')}</p>
                                </div>
                            </div>

                            <div className="flex flex-col gap-4 px-4 py-4 sm:px-5">
                                {preferenceError && (
                                    <p role="alert"
                                       className="flex items-start gap-2 rounded-lg border border-status-rose/30 bg-lotus-50 px-3 py-2 text-[0.95rem] text-status-rose">
                                        <CircleAlert size={16} className="mt-0.5 flex-none"/>
                                        <span>{preferenceError}</span>
                                    </p>
                                )}

                                <div>
                                    <p className="field-label">{t('settings.language')}</p>
                                    <div className="flex flex-wrap gap-2" role="group"
                                         aria-label={t('settings.language')}>
                                        {LANGUAGES.map((option) => {
                                            const selected = preferences.language === option.key
                                            return (
                                                <button key={option.key} type="button" lang={option.key}
                                                        aria-pressed={selected}
                                                        disabled={preferenceBusy !== null}
                                                        onClick={() => changePreferences({language: option.key}, 'language')}
                                                        className={`inline-flex min-h-10 items-center gap-1.5 rounded-lg border px-4 text-[0.98rem] font-semibold transition disabled:cursor-wait disabled:opacity-70 ${
                                                            selected
                                                                ? 'border-sage-800 bg-sage-800 text-white shadow-sm'
                                                                : 'border-line bg-white text-ink-soft hover:border-sage-300 hover:text-ink'
                                                        }`}>
                                                    {option.label}
                                                </button>
                                            )
                                        })}
                                    </div>
                                    <p className="field-hint">{t('settings.languageHint')}</p>
                                </div>

                                <ul className="flex list-none flex-col divide-y divide-line-soft border-t border-line-soft p-0">
                                    {NOTICES.map((notice) => {
                                        const Icon = notice.icon
                                        const on = preferences[notice.key]
                                        return (
                                            <li key={notice.key}
                                                className="flex items-start gap-3 py-3">
                                                    <span
                                                        className="mt-0.5 grid h-9 w-9 flex-none place-items-center rounded-lg bg-cream text-sage-700">
                                                        <Icon size={16}/>
                                                    </span>
                                                <div className="min-w-0 flex-1">
                                                    <p className="text-[1rem] font-semibold text-ink">
                                                        {t(notice.labelKey)}
                                                    </p>
                                                    <p className="text-[0.88rem] text-muted">{t(notice.hintKey)}</p>
                                                </div>
                                                <Toggle on={on} busy={preferenceBusy !== null}
                                                        label={t(notice.labelKey)}
                                                        onChange={(next) => changePreferences({[notice.key]: next}, notice.key)}/>
                                            </li>
                                        )
                                    })}
                                </ul>
                            </div>
                        </section>
                    </div>
                </div>
            ) : null}
        </div>
    )
}