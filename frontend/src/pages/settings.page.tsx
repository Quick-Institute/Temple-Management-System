import {useEffect, useMemo, useRef, useState} from 'react';
import {useTranslation} from 'react-i18next'
import {
    BadgeCheck,
    Bell,
    BellRing,
    Building2,
    CalendarCheck,
    Camera,
    CircleAlert,
    CircleCheck,
    KeyRound,
    Loader2,
    LogOut,
    Mail,
    Megaphone,
    RefreshCw,
    ShieldCheck,
    Trash2,
    Undo2,
    Unlink,
    X,
    ZoomIn,
} from 'lucide-react'
import {useAuth} from '../context/AuthContext'
import {usePermissions} from '../hooks/usePermissions'
import {prettyDate} from '../data/templeStatus'
import {
    AuditFootnote,
    FormActions,
    FormAlert,
    FormCard,
    FormSection,
    PageHero,
    type RailStep,
    StepRail,
} from '../components/temple/FormPageKit'
import {adminRoutes} from '../routes/adminRoutes'
import {ApiRequestError, authApi, type SocialProviderKey} from '../services/authApi'
import {SocialIcon} from '../components/SocialIcons'
import {providerMeta} from '../data/socialProviders'
import {authService} from '../services/authService'
import {
    type NoticeChannel,
    type NoticeType,
    type PreferencesPatch,
    type Profile,
    profileApi,
    type ProfilePreferences,
} from '../services/profileApi'
import {UserAvatar} from '../components/UserAvatar'

/*
 * Settings - the signed-in person's own account.
 *
 * Three cards, one API module behind them (services/profileApi.ts -> backend/src/controllers/profile.ts):
 *
 *   Personal details  PATCH /api/profile             name, phone, and the address block for a family user
 *   Password          POST  /api/profile/password    the current password is checked before the change
 *   Preferences       PATCH /api/profile/preferences language and the notification switches
 *   Picture           POST/DELETE /api/profile/avatar the photo, stored in backend/uploads/avatar
 *
 * The picture is the one field that is not part of the form: it is uploaded the moment a file is
 * chosen, because holding a stale picture next to a freshly saved name is the bug this avoids. The
 * server destroys the asset it replaces, and `applyProfile` pushes the new URL into the session so
 * every avatar in every shell updates without a reload.
 *
 * The email address, the role and the account status are shown but never editable here: the email is
 * what the verification link was mailed to, and the other two are the office's decision. The server
 * refuses them as well, so this is not only a disabled input.
 */

const LANGUAGES: { key: 'en' | 'si'; label: string }[] = [
    {key: 'en', label: 'English'},
    {key: 'si', label: 'සිංහල'},
]

/*
 * The rows of the notification matrix, in the order the card shows them.
 *
 * The columns are fixed: the in-app bell and email - the two channels the proposal allows. The
 * rows are the four kinds of notice the system actually sends, so every row means something:
 * announcements and events are dispatched by services/announcementNotification, dana reminders by
 * the reminder sweep, and account notices by the office acting on this account. `NoticeType` is
 * shared with the API module, so a row cannot be renamed on one side only.
 */
const NOTICE_ROWS: { key: NoticeType; labelKey: string; hintKey: string; icon: typeof Mail }[] = [
    {
        key: 'announcements',
        labelKey: 'settings.noticeAnnouncements',
        hintKey: 'settings.noticeAnnouncementsHint',
        icon: Megaphone
    },
    {key: 'events', labelKey: 'settings.noticeEvents', hintKey: 'settings.noticeEventsHint', icon: BellRing},
    {key: 'dana', labelKey: 'settings.noticeDana', hintKey: 'settings.noticeDanaHint', icon: CalendarCheck},
    {key: 'account', labelKey: 'settings.noticeAccount', hintKey: 'settings.noticeAccountHint', icon: ShieldCheck},
]

/** The two columns, with the icon the header shows. */
const NOTICE_COLUMNS: { key: NoticeChannel; labelKey: string; icon: typeof Mail }[] = [
    {key: 'bell', labelKey: 'settings.noticeColBell', icon: Bell},
    {key: 'email', labelKey: 'settings.noticeColEmail', icon: Mail},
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

    /*
     * The provider links live here rather than on the sign-in screen: connecting one is something you
     * do to an account you are already signed in to, proved by the session token.
     *
     * `providers` is empty until the API says which are configured, so a deployment with no Google or
     * Facebook credentials shows no section at all rather than a row that cannot work.
     */
    const [providers, setProviders] = useState<SocialProviderKey[]>([])
    const [links, setLinks] = useState<Partial<Record<SocialProviderKey, {
        linked: boolean;
        providerEmail: string | null;
        lastLoginAt: string | null
    }>>>({})
    const [linkBusy, setLinkBusy] = useState<SocialProviderKey | null>(null)
    const [linkNote, setLinkNote] = useState('')
    const [linkError, setLinkError] = useState('')

    /* Read once: which providers are on for this deployment, and what each has attached. */
    useEffect(() => {
        let live = true
        const token = authService.token()

        authApi
            .socialProviders()
            .then(async (answer) => {
                const keys = answer.providers.filter((entry) => entry.enabled).map((entry) => entry.key)
                if (!live) return
                setProviders(keys)
                if (!token || keys.length === 0) return

                const answers = await Promise.all(
                    keys.map((key) =>
                        authApi
                            .socialLinkStatus(key, token)
                            .then((link) => [key, {
                                linked: link.linked,
                                providerEmail: link.providerEmail ?? null,
                                lastLoginAt: link.lastLoginAt ?? null
                            }] as const)
                            .catch(() => [key, {linked: false, providerEmail: null, lastLoginAt: null}] as const),
                    ),
                )
                if (live) setLinks(Object.fromEntries(answers))
            })
            .catch(() => {
                /* Silent: a deployment without any provider simply has no section to show. */
            })

        return () => {
            live = false
        }
    }, [])

    /* The picture: chosen from a hidden file input, uploaded at once, removed on request. */
    const fileRef = useRef<HTMLInputElement>(null)
    const [avatarBusy, setAvatarBusy] = useState<'upload' | 'remove' | null>(null)
    /*
     * One bar for the whole job: 0-85 while the bytes go up, 85-98 while the server stores the file,
     * 100 when it is saved. `avatarPhase` only changes the label under it - the bar keeps moving.
     */
    const [avatarProgress, setAvatarProgress] = useState<number | null>(null)
    const [avatarPhase, setAvatarPhase] = useState<'uploading' | 'saving' | null>(null)
    /* The picture, opened full size by clicking the square on the identity card. */
    const [viewingPicture, setViewingPicture] = useState(false)
    const [avatarError, setAvatarError] = useState('')
    const [avatarFlash, setAvatarFlash] = useState('')

    const [preferences, setPreferences] = useState<ProfilePreferences | null>(null)
    const [preferenceBusy, setPreferenceBusy] = useState<string | null>(null)
    const [preferenceError, setPreferenceError] = useState('')

    /*
     * A switch with no answer feels broken: the knob moves, the page says "saved instantly", and
     * nothing confirms the setting reached the server. Every cell and the language save behind the
     * click, so the toast is the only evidence a person gets - it names the switch that changed
     * rather than saying "saved", and it lives long enough to be read without being in the way.
     */
    const [toast, setToast] = useState<{ title: string; desc: string } | null>(null)
    const toastTimer = useRef<number | null>(null)

    const showToast = (title: string, desc: string) => {
        if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
        setToast({title, desc})
        toastTimer.current = window.setTimeout(() => setToast(null), 3800)
    }

    /* One timer, cleared on unmount: leaving the page must not set state on a gone component. */
    useEffect(() => () => {
        if (toastTimer.current !== null) window.clearTimeout(toastTimer.current)
    }, [])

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

    /* Escape closes the picture viewer, like every other dialog. */
    useEffect(() => {
        if (!viewingPicture) return
        const onKey = (event: KeyboardEvent) => {
            if (event.key === 'Escape') setViewingPicture(false)
        }
        window.addEventListener('keydown', onKey)
        return () => window.removeEventListener('keydown', onKey)
    }, [viewingPicture])

    const initials = form
        ? `${form.firstName.charAt(0)}${form.lastName.charAt(0)}`.toUpperCase() || profile?.email.slice(0, 2).toUpperCase() || 'U'
        : 'U'

    const isFamily = profile?.role === 'family-user'
    const dirty = useMemo(
        () => Boolean(profile && form && JSON.stringify(form) !== JSON.stringify(formOf(profile))),
        [profile, form],
    )

    const field = (key: keyof Form) => ({
        value: form?.[key] ?? '',
        onChange: (event: React.ChangeEvent<HTMLInputElement>) => {
            /* A phone box takes ten digits; everything else is layout the API would strip anyway. */
            const value = key === 'phone'
                ? event.target.value.replace(/\D/g, '').slice(0, 10)
                : event.target.value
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

        /* Ten digits, starting with 0 - the same rule the API applies (and one number, one account). */
        if (!/^0\d{9}$/.test(form.phone)) {
            setFormErrors({phone: t('auth.errPhoneFormat')})
            setSaving(false)
            return
        }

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

    /**
     * The picture. The browser checks the type and the size first, the server checks them again, then
     * uploads to Cloudinary. The percentage comes from the browser's own upload events, so the bar
     * shows the real bytes sent - not a guess.
     */
    const uploadAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0]
        /* Clear the input straight away, so choosing the same file twice still fires a change. */
        event.target.value = ''
        if (!file || avatarBusy) return

        setAvatarError('')
        setAvatarFlash('')

        if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) {
            setAvatarError(t('settings.avatarWrongType'))
            return
        }
        /* 5 MB, the same figure the server enforces (services/uploads.ts, UPLOAD_KINDS.avatar). */
        if (file.size > 5 * 1024 * 1024) {
            setAvatarError(t('settings.avatarTooBig'))
            return
        }

        setAvatarBusy('upload')
        setAvatarProgress(0)
        setAvatarPhase('uploading')
        try {
            const answer = await profileApi.uploadAvatar(file, {
                onProgress: setAvatarProgress,
                onPhase: setAvatarPhase,
            })
            setProfile(answer.profile)
            applyProfile(answer.profile)
            setAvatarFlash(t('settings.avatarUpdated'))
        } catch (error) {
            setAvatarError(messageOf(error, t('settings.avatarFailed')))
        } finally {
            setAvatarBusy(null)
            setAvatarProgress(null)
            setAvatarPhase(null)
        }
    }

    /** Removes the picture here and the file on Cloudinary - both, or the page says why not. */
    const removeAvatar = async () => {
        if (avatarBusy) return
        setAvatarError('')
        setAvatarFlash('')

        setAvatarBusy('remove')
        try {
            const answer = await profileApi.deleteAvatar()
            setProfile(answer.profile)
            applyProfile(answer.profile)
            setAvatarFlash(answer.message || t('settings.avatarRemoved'))
        } catch (error) {
            setAvatarError(messageOf(error, t('settings.avatarFailed')))
        } finally {
            setAvatarBusy(null)
        }
    }

    /*
     * Connecting goes through the provider: the backend mints a state bound to this account, the
     * provider confirms the identity, and only then is the link written. Nothing about the provider
     * account is taken from this page.
     */
    const connectProvider = async (provider: SocialProviderKey) => {
        setLinkError('')
        setLinkNote('')
        setLinkBusy(provider)
        try {
            const token = authService.token()
            const {authorizationUrl} = await authApi.socialStart(provider, {mode: 'link', token, returnTo: '/settings'})
            window.location.assign(authorizationUrl)
        } catch (error) {
            setLinkError(messageOf(error, t('settings.socialFailed')))
            setLinkBusy(null)
        }
    }

    /*
     * Disconnecting is refused when that provider is the only way in (`409 OAUTH_ONLY_LOGIN_METHOD`),
     * and the server's own sentence is shown rather than a generic failure.
     */
    const disconnectProvider = async (provider: SocialProviderKey) => {
        setLinkError('')
        setLinkNote('')
        setLinkBusy(provider)
        try {
            const token = authService.token() ?? ''
            await authApi.socialUnlink(provider, token)
            setLinks((current) => ({
                ...current,
                [provider]: {...(current[provider] ?? {lastLoginAt: null}), linked: false, providerEmail: null},
            }))
            setLinkNote(t('settings.socialDisconnected', {provider: providerMeta(provider).label}))
        } catch (error) {
            setLinkError(
                error instanceof ApiRequestError && error.code === 'OAUTH_ONLY_LOGIN_METHOD'
                    ? t('settings.socialOnlyMethod', {provider: providerMeta(provider).label})
                    : messageOf(error, t('settings.socialFailed')),
            )
        } finally {
            setLinkBusy(null)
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

    /** What a save actually changed, in the words the table uses - "Events - Email: off". */
    const describePatch = (patch: PreferencesPatch): { title: string; desc: string } => {
        if (patch.language) {
            const label = LANGUAGES.find((option) => option.key === patch.language)?.label ?? patch.language
            return {
                title: t('settings.toastLanguageTitle'),
                desc: t('settings.toastLanguageDesc', {language: label}),
            }
        }

        const changes: string[] = []
        for (const [type, cell] of Object.entries(patch.notices ?? {})) {
            const row = NOTICE_ROWS.find((notice) => notice.key === type)
            for (const [channel, on] of Object.entries(cell ?? {})) {
                const column = NOTICE_COLUMNS.find((entry) => entry.key === channel)
                if (!row || !column || typeof on !== 'boolean') continue
                changes.push(t('settings.toastSwitch', {
                    notice: t(row.labelKey),
                    channel: t(column.labelKey),
                    state: on ? t('settings.noticeOn') : t('settings.noticeOff'),
                }))
            }
        }
        return {title: t('settings.toastSavedTitle'), desc: changes.join(' · ')}
    }

    /** A switch or the language: shown at once, saved behind, put back if the server refuses. */
    const changePreferences = async (patch: PreferencesPatch, key: string) => {
        if (!preferences || preferenceBusy) return
        const previous = preferences
        setPreferenceError('')
        setPreferenceBusy(key)
        /* One cell of the matrix changes; the other fifteen stay exactly as they are. */
        setPreferences({
            language: patch.language ?? preferences.language,
            notices: {
                ...preferences.notices,
                ...Object.fromEntries(
                    Object.entries(patch.notices ?? {}).map(([type, cell]) => [
                        type,
                        {...preferences.notices[type as NoticeType], ...cell},
                    ]),
                ),
            },
        })

        try {
            const answer = await profileApi.savePreferences(patch)
            setPreferences(answer.preferences)
            if (patch.language && patch.language !== i18n.resolvedLanguage) {
                void i18n.changeLanguage(patch.language)
            }
            /* Only after the server has answered: a toast on the optimistic state would lie. */
            const {title, desc} = describePatch(patch)
            showToast(title, desc)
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
    /*
     * The same shape as the Add User screen (components/temple/FormPageKit.tsx): banner, journey strip,
     * one card whose sections are numbered. Settings is four short sections rather than a long form,
     * so the strip doubles as the map of the page.
     */
    const steps: RailStep[] = [
        {
            id: 'sec-identity',
            label: t('settings.identityStep'),
            icon: 'account_circle',
            tone: 'sky',
            done: Boolean(profile?.avatarUrl)
        },
        {
            id: 'sec-profile',
            label: t('settings.profileStep'),
            icon: 'badge',
            tone: 'emerald',
            done: Boolean(form?.firstName && form?.lastName && form?.phone)
        },
        {id: 'sec-password', label: t('settings.passwordStep'), icon: 'lock', tone: 'indigo', done: false},
        {
            id: 'sec-preferences',
            label: t('settings.preferencesStep'),
            icon: 'tune',
            tone: 'purple',
            done: Boolean(preferences?.language)
        },
    ]

    return (
        <div className="temple-portal temple-info-scope flex w-full flex-col gap-6">

            <PageHero
                backTo={adminRoutes.dashboard}
                backLabel={t('settings.back')}
                badges={[
                    {label: t('settings.eyebrow')},
                    {label: t('users.addPage.auditTrail'), tone: 'amber'},
                ]}
                lead={t('settings.eyebrow')}
                title={t('settings.title')}
                meta={profile?.email ?? t('settings.lead')}
                tagline={t('settings.lead')}
                verse={{line1: t('common.heroBlessingLine1'), line2: t('common.heroBlessingLine2')}}
            />

            <StepRail
                steps={steps}
                completionLabel={t('families.addPage.formCompletion')}
                sectionsLabel={t('formPage.sectionsComplete', {
                    done: steps.filter((step) => step.done).length,
                    total: steps.length,
                })}
            />

            {loadError && (
                <FormAlert tone="error" icon="error" title={loadError}>
                    <button type="button" onClick={retry}
                            className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-[12.5px] font-bold text-white transition hover:brightness-110">
                        <RefreshCw size={14}/> {t('settings.retry')}
                    </button>
                </FormAlert>
            )}

            {loading && !profile ? (
                <div className="grid gap-4 lg:grid-cols-[minmax(0,20rem)_minmax(0,1fr)]" aria-busy="true">
                    <div className="section-card h-64 animate-pulse"/>
                    <div className="section-card h-96 animate-pulse"/>
                </div>
            ) : profile && form && preferences ? (
                <FormCard
                    icon="manage_accounts"
                    badge={t('settings.eyebrow')}
                    formId={`Form ID: USR-${new Date().getFullYear()}-SET`}
                    heading={t('settings.title')}
                    description={t('settings.lead')}
                    side={
                        <span
                            className="px-2.5 py-1 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-sky-300 whitespace-nowrap">
                                {t(`settings.status.${profile.status}`)}
                            </span>
                    }>

                    {/* ------------------------------------------------- who you are */}
                    <FormSection id="sec-identity" step={1} tone="sky" icon="account_circle"
                                 title={t('settings.identityTitle')} seal={t('settings.identitySeal')}
                                 columns={1}>
                        <div
                            className="flex flex-col items-center gap-3 border-b border-line-soft bg-cream/60 px-5 py-6 text-center">
                            {/* The picture: one square tile. Empty, it *is* the upload button; filled,
                                    clicking it opens the picture full size, and the two buttons under it
                                    change or remove it. */}
                            <input
                                ref={fileRef}
                                type="file"
                                accept="image/jpeg,image/png,image/webp"
                                className="sr-only"
                                aria-label={t('settings.avatarTitle')}
                                onChange={uploadAvatar}/>

                            <div className="flex w-full flex-col items-center gap-2">
                                <button
                                    type="button"
                                    disabled={avatarBusy !== null}
                                    onClick={() => {
                                        if (profile.avatarUrl) setViewingPicture(true)
                                        else fileRef.current?.click()
                                    }}
                                    aria-label={profile.avatarUrl ? t('settings.avatarView') : t('settings.avatarUpload')}
                                    title={profile.avatarUrl ? t('settings.avatarView') : t('settings.avatarUpload')}
                                    className={`group relative grid h-36 w-36 flex-none place-items-center overflow-hidden rounded-xl transition ${
                                        profile.avatarUrl
                                            ? 'border border-line bg-cream hover:ring-2 hover:ring-sage-300 focus-visible:ring-2 focus-visible:ring-sage-500'
                                            : 'border-2 border-dashed border-sage-300 bg-cream/70 hover:border-sage-500 hover:bg-cream'
                                    } disabled:cursor-wait`}>
                                    {profile.avatarUrl ? (
                                        <>
                                            <UserAvatar
                                                src={profile.avatarUrl}
                                                initials={initials}
                                                name={`${form.firstName} ${form.lastName}`.trim() || profile.email}
                                                size={144}
                                                shape="square"
                                                className="h-full w-full"/>
                                            {/* Hover/focus affordance: this is a picture you can open. */}
                                            <span
                                                aria-hidden="true"
                                                className="absolute inset-0 grid place-items-center bg-sage-950/55 text-white opacity-0 transition group-hover:opacity-100 group-focus-visible:opacity-100">
                                                    <span
                                                        className="flex flex-col items-center gap-1 text-[0.8rem] font-semibold">
                                                        <ZoomIn size={22}/> {t('settings.avatarView')}
                                                    </span>
                                                </span>
                                        </>
                                    ) : (
                                        <span
                                            className="flex flex-col items-center gap-1.5 px-2 text-center text-sage-800">
                                                <Camera size={26}/>
                                                <span
                                                    className="text-[0.85rem] font-semibold">{t('settings.avatarUpload')}</span>
                                                <span
                                                    className="text-[0.72rem] leading-tight text-muted">{t('settings.avatarEmptyHint')}</span>
                                            </span>
                                    )}
                                    {avatarBusy === 'upload' && (
                                        <span
                                            aria-hidden="true"
                                            className="absolute inset-0 flex flex-col items-center justify-center gap-2 bg-sage-950/60 px-3 text-white">
                                                <span className="text-[1.5rem] font-semibold tabular-nums leading-none">
                                                    {avatarProgress ?? 0}%
                                                </span>
                                            {/* The same bar inside the tile, so the whole job is one line on screen. */}
                                            <span className="h-1.5 w-24 overflow-hidden rounded-full bg-white/25">
                                                    <span
                                                        className="block h-full rounded-full bg-white transition-[width] duration-200 ease-out"
                                                        style={{width: `${avatarProgress ?? 0}%`}}/>
                                                </span>
                                                <span className="text-[0.72rem] font-semibold">
                                                    {avatarPhase === 'saving'
                                                        ? t('settings.avatarSaving')
                                                        : t('settings.avatarUploading')}
                                                </span>
                                            </span>
                                    )}
                                </button>

                                {/* With no picture the tile above *is* the upload button, so only the
                                        "change"/"remove" pair is shown once there is something to change. */}
                                <div className="flex flex-wrap items-center justify-center gap-2">
                                    {profile.avatarUrl && (
                                        <button
                                            type="button"
                                            onClick={() => fileRef.current?.click()}
                                            disabled={avatarBusy !== null}
                                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-paper px-3 text-[0.88rem] font-semibold text-ink transition hover:bg-cream disabled:cursor-wait disabled:opacity-60">
                                            {avatarBusy === 'upload'
                                                ? <Loader2 size={14} className="animate-spin"/>
                                                : <Camera size={14}/>}
                                            {avatarBusy === 'upload' ? t('settings.avatarBusy') : t('settings.avatarReplace')}
                                        </button>
                                    )}
                                    {profile.avatarUrl && (
                                        <button
                                            type="button"
                                            onClick={removeAvatar}
                                            disabled={avatarBusy !== null}
                                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-status-rose/30 bg-lotus-50 px-3 text-[0.88rem] font-semibold text-status-rose transition hover:brightness-95 disabled:cursor-wait disabled:opacity-60">
                                            {avatarBusy === 'remove'
                                                ? <Loader2 size={14} className="animate-spin"/>
                                                : <Trash2 size={14}/>}
                                            {avatarBusy === 'remove' ? t('settings.avatarRemoving') : t('settings.avatarRemove')}
                                        </button>
                                    )}
                                </div>
                                {/*
                                      * One bar for the whole job. The percentage is the same number the tile shows:
                                      * bytes sent (0-85), then the server storing it (85-98), then saved (100) - so it
                                      * never stops and restarts between "upload" and "save".
                                      */}
                                {avatarBusy === 'upload' && (
                                    <div className="w-full max-w-44">
                                        <div
                                            role="progressbar"
                                            aria-valuemin={0}
                                            aria-valuemax={100}
                                            aria-valuenow={avatarProgress ?? 0}
                                            aria-label={avatarPhase === 'saving'
                                                ? t('settings.avatarSaving')
                                                : t('settings.avatarUploading')}
                                            className="h-1.5 w-full overflow-hidden rounded-full bg-sage-200">
                                            <div
                                                className="h-full rounded-full bg-sage-700 transition-[width] duration-200 ease-out"
                                                style={{width: `${avatarProgress ?? 0}%`}}/>
                                        </div>
                                        <p aria-live="polite"
                                           className="mt-1 flex items-center justify-between gap-2 text-[0.74rem] font-semibold text-sage-800 tabular-nums">
                                                <span>
                                                    {avatarProgress === 100
                                                        ? t('settings.avatarSaved')
                                                        : avatarPhase === 'saving'
                                                            ? t('settings.avatarSaving')
                                                            : t('settings.avatarUploading')}
                                                </span>
                                            <span>{avatarProgress ?? 0}%</span>
                                        </p>
                                    </div>
                                )}
                                <p className="max-w-[30ch] text-[0.74rem] leading-snug text-muted">{t('settings.avatarHint')}</p>
                                {avatarError && (
                                    <p role="alert"
                                       className="flex items-start gap-1.5 text-[0.82rem] text-status-rose">
                                        <CircleAlert size={13} className="mt-0.5 flex-none"/><span>{avatarError}</span>
                                    </p>
                                )}
                                {avatarFlash && (
                                    <p role="status"
                                       className="flex items-center gap-1.5 text-[0.82rem] text-accent-green">
                                        <CircleCheck size={13}/><span>{avatarFlash}</span>
                                    </p>
                                )}
                            </div>

                            <div className="w-full min-w-0">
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
                                    {profile.emailVerified !== null &&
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
                                        </dd>}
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
                    </FormSection>

                    {/* ------------------------------------- 2. the details on the account */}
                    <FormSection id="sec-profile" step={2} tone="emerald" icon="badge"
                                 title={t('settings.profileTitle')} seal={t('common.required')}
                                 columns={1}>
                        <p className="-mt-1 text-[12.5px] text-[#64748B]">{t('settings.profileLead')}</p>

                        <form id="settings-profile-form" onSubmit={save} noValidate
                              className="flex flex-col gap-3.5">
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
                                    <input id="settings-phone" className="field-input" inputMode="numeric"
                                           autoComplete="tel" maxLength={10} {...field('phone')}/>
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
                                        <input id="settings-district" className="field-input" {...field('district')}/>
                                        {formErrors.district && <p className="field-error">{formErrors.district}</p>}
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
                    </FormSection>

                    {/* ------------------------------------------------ 3. the password */}
                    <FormSection id="sec-password" step={3} tone="indigo" icon="lock"
                                 title={t('settings.passwordTitle')} seal={t('settings.passwordStep')}
                                 columns={1}>
                        <p className="-mt-1 text-[12.5px] text-[#64748B]">{t('settings.passwordLead')}</p>

                        <form onSubmit={changePassword} noValidate className="flex flex-col gap-3.5">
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
                    </FormSection>

                    {/* ---------------------------------------------- 4. the preferences */}
                    <FormSection id="sec-preferences" step={4} tone="purple" icon="tune"
                                 title={t('settings.preferencesTitle')} seal={t('settings.instantSeal')}
                                 columns={1}>
                        <p className="-mt-1 text-[12.5px] text-[#64748B]">{t('settings.preferencesLead')}</p>

                        <div className="flex flex-col gap-4">
                            {preferenceError && (
                                <p role="alert"
                                   className="flex items-start gap-2 rounded-lg border border-status-rose/30 bg-lotus-50 px-3 py-2 text-[0.95rem] text-status-rose">
                                    <CircleAlert size={16} className="mt-0.5 flex-none"/>
                                    <span>{preferenceError}</span>
                                </p>
                            )}

                            <div>
                                <p className="field-label">{t('settings.language')}</p>
                                <div className="flex flex-wrap gap-2" role="group" aria-label={t('settings.language')}>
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

                            {/*
                              * The matrix the proposal describes: notification kinds as rows, the
                              * in-app bell and email as columns, one switch per cell. Each cell saves
                              * on its own, so a person never loses three settings to one failed
                              * request, and the server merges a single cell into the document.
                              */}
                            <div className="overflow-hidden rounded-xl border border-line-soft">
                                <table className="w-full table-fixed border-collapse text-left">
                                    <caption className="sr-only">{t('settings.noticeTableCaption')}</caption>
                                    <thead>
                                    <tr className="bg-cream/70">
                                        <th scope="col"
                                            className="px-3 py-2.5 text-[0.78rem] font-semibold uppercase tracking-[0.06em] text-muted">
                                            {t('settings.noticeKind')}
                                        </th>
                                        {NOTICE_COLUMNS.map((column) => {
                                            const Icon = column.icon
                                            return (
                                                <th key={column.key} scope="col"
                                                    className="w-[4.5rem] px-1 py-2.5 text-center text-[0.78rem] font-semibold uppercase tracking-[0.06em] text-muted sm:w-24">
                                                        <span className="flex flex-col items-center gap-1">
                                                            <Icon size={15} aria-hidden="true"/>
                                                            <span>{t(column.labelKey)}</span>
                                                        </span>
                                                </th>
                                            )
                                        })}
                                    </tr>
                                    </thead>
                                    <tbody>
                                    {NOTICE_ROWS.map((notice) => {
                                        const Icon = notice.icon
                                        return (
                                            <tr key={notice.key} className="border-t border-line-soft align-middle">
                                                <th scope="row" className="px-3 py-3 text-left font-normal">
                                                        <span className="flex items-start gap-2.5">
                                                            <span
                                                                className="mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-lg bg-cream text-sage-700">
                                                                <Icon size={15} aria-hidden="true"/>
                                                            </span>
                                                            <span className="min-w-0">
                                                                <span
                                                                    className="block text-[0.98rem] font-semibold text-ink">
                                                                    {t(notice.labelKey)}
                                                                </span>
                                                                <span
                                                                    className="mt-0.5 hidden text-[0.84rem] leading-snug text-muted sm:block">
                                                                    {t(notice.hintKey)}
                                                                </span>
                                                            </span>
                                                        </span>
                                                </th>
                                                {NOTICE_COLUMNS.map((column) => {
                                                    const on = preferences.notices[notice.key][column.key]
                                                    const label = `${t(notice.labelKey)} - ${t(column.labelKey)}`
                                                    return (
                                                        <td key={column.key} className="px-1 py-3 text-center">
                                                                <span className="inline-flex justify-center">
                                                                    <Toggle on={on} busy={preferenceBusy !== null}
                                                                            label={label}
                                                                            onChange={(next) => changePreferences(
                                                                                {notices: {[notice.key]: {[column.key]: next}}},
                                                                                `${notice.key}.${column.key}`,
                                                                            )}/>
                                                                </span>
                                                        </td>
                                                    )
                                                })}
                                            </tr>
                                        )
                                    })}
                                    </tbody>
                                </table>
                            </div>
                            <p className="text-[0.84rem] text-muted">{t('settings.noticeFootnote')}</p>
                        </div>
                    </FormSection>

                    {/* ---------------------------------------------- 5. how this account signs in */}
                    {providers.length > 0 && (
                        <FormSection id="sec-signin" step={5} tone="sky" icon="link"
                                     title={t('settings.socialTitle')} seal={t('settings.socialSeal')}
                                     columns={1}>
                            <p className="-mt-1 text-[12.5px] text-[#64748B]">{t('settings.socialLead')}</p>

                            {linkError && (
                                <p role="alert"
                                   className="flex items-start gap-2 rounded-lg border border-status-rose/30 bg-lotus-50 px-3 py-2 text-[0.95rem] text-status-rose">
                                    <CircleAlert size={16} className="mt-0.5 flex-none"/>
                                    <span>{linkError}</span>
                                </p>
                            )}
                            {linkNote && (
                                <p role="status"
                                   className="flex items-center gap-2 rounded-lg border border-accent-green/30 bg-accent-green-50 px-3 py-2 text-[0.95rem] text-accent-green">
                                    <CircleCheck size={16}/> {linkNote}
                                </p>
                            )}

                            {providers.map((provider) => {
                                const label = providerMeta(provider).label
                                const link = links[provider]
                                const busy = linkBusy === provider

                                return (
                                    <div key={provider}
                                         className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-line-soft bg-[#FBFBF9] px-3.5 py-3">
                                        <div className="flex min-w-0 items-center gap-3">
                                            <SocialIcon provider={provider} className="h-8 w-8 flex-none"/>
                                            <div className="min-w-0">
                                                <p className="flex items-center gap-2 text-[0.95rem] font-semibold text-ink">
                                                    <BadgeCheck size={16}
                                                                className={link?.linked ? 'text-accent-green' : 'text-muted'}/>
                                                    {link?.linked
                                                        ? t('settings.socialConnected', {provider: label})
                                                        : t('settings.socialNotConnected', {provider: label})}
                                                </p>
                                                <p className="mt-0.5 truncate text-[12.5px] text-[#64748B]">
                                                    {link?.linked
                                                        ? (link.providerEmail || t('settings.socialConnectedNote', {provider: label}))
                                                        : t('settings.socialNotConnectedNote', {provider: label})}
                                                </p>
                                            </div>
                                        </div>

                                        {link?.linked ? (
                                            <button type="button" onClick={() => disconnectProvider(provider)}
                                                    disabled={linkBusy !== null}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-rose-200 bg-white px-3 py-2 text-[13px] font-semibold text-[#991B1B] transition hover:bg-rose-50 disabled:cursor-not-allowed disabled:opacity-60">
                                                {busy ? <Loader2 size={16} className="animate-spin"/> :
                                                    <Unlink size={16}/>} {t('settings.socialDisconnect')}
                                            </button>
                                        ) : (
                                            <button type="button" onClick={() => connectProvider(provider)}
                                                    disabled={linkBusy !== null}
                                                    className="inline-flex items-center gap-1.5 rounded-lg border border-sage-300 bg-white px-3 py-2 text-[13px] font-semibold text-sage-800 transition hover:bg-sage-50 disabled:cursor-not-allowed disabled:opacity-60">
                                                {busy ? <Loader2 size={16} className="animate-spin"/> :
                                                    <KeyRound
                                                        size={16}/>} {t('settings.socialConnect', {provider: label})}
                                            </button>
                                        )}
                                    </div>
                                )
                            })}
                        </FormSection>
                    )}

                    <FormActions
                        cancel={
                            <button type="button" onClick={signOut}
                                    className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all hover:bg-rose-50 bg-white text-[#991B1B] border border-rose-200 shadow-2xs">
                                <LogOut size={16}/> {t('settings.signOut')}
                            </button>
                        }>
                        <button type="submit" form="settings-profile-form"
                                className="w-full sm:w-auto py-2.5 px-5 sm:px-6 rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-2 bg-sage-600 hover:bg-sage-700 text-white active:scale-95 shadow-md shadow-sky-600/25 transition-all cursor-pointer border border-sky-400/50 disabled:cursor-not-allowed disabled:opacity-60"
                                disabled={saving || !dirty}>
                                <span className="material-symbols-outlined text-[18px]">
                                    {saving ? 'progress_activity' : 'save'}
                                </span>
                            <span>{t('settings.save')}</span>
                        </button>
                    </FormActions>
                </FormCard>
            ) : null}

            <AuditFootnote note={t('settings.auditNote')} badge={t('users.addPage.encryptedBadge')}/>

            {/*
              * The confirmation for a switch. Bottom on a phone so it lands under the thumb that
              * just tapped, bottom-right on a wide screen so it never covers the table it reports
              * on; `role="status"` means a screen reader hears the change too, not just the click.
              */}
            {toast && (
                <div
                    role="status"
                    aria-live="polite"
                    className="settings-toast pointer-events-none fixed inset-x-4 bottom-4 z-100 sm:inset-x-auto sm:right-6 sm:bottom-6 sm:w-[22rem]">
                    <div
                        className="pointer-events-auto flex items-start gap-3 rounded-2xl border border-sage-200 bg-white/97 p-3.5 shadow-[0_16px_36px_rgba(2,132,199,0.20)] backdrop-blur-md">
                        <span
                            className="mt-0.5 grid h-9 w-9 flex-none place-items-center rounded-xl bg-sage-800 text-white shadow-sm">
                            <CircleCheck size={18} aria-hidden="true"/>
                        </span>
                        <div className="min-w-0 flex-1">
                            <p className="text-[0.92rem] font-bold leading-tight text-ink">{toast.title}</p>
                            {toast.desc && (
                                <p className="mt-0.5 text-[0.82rem] leading-snug text-muted">{toast.desc}</p>
                            )}
                        </div>
                        <button
                            type="button"
                            onClick={() => setToast(null)}
                            aria-label={t('settings.toastDismiss')}
                            className="-mr-1 -mt-1 rounded-lg p-1.5 text-muted transition hover:bg-cream hover:text-ink">
                            <X size={15} aria-hidden="true"/>
                        </button>
                    </div>
                </div>
            )}

            {/* The picture, full size. Clicking the square opens this; Escape, the close button or
                    the backdrop closes it. */}
            {viewingPicture && profile?.avatarUrl && (
                <div
                    role="dialog"
                    aria-modal="true"
                    aria-label={t('settings.avatarView')}
                    className="fixed inset-0 z-100 flex flex-col items-center justify-center gap-3 bg-sage-950/80 p-4 backdrop-blur-sm"
                    onClick={() => setViewingPicture(false)}>
                    <div className="flex w-full max-w-[min(90vw,42rem)] items-center justify-between gap-3 text-white"
                         onClick={(event) => event.stopPropagation()}>
                        <p className="truncate text-[1rem] font-semibold">
                            {`${form?.firstName ?? ''} ${form?.lastName ?? ''}`.trim() || profile.email}
                        </p>
                        <button
                            type="button"
                            onClick={() => setViewingPicture(false)}
                            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-white/15 px-3 text-[0.9rem] font-semibold text-white transition hover:bg-white/25">
                            <X size={16}/> {t('settings.avatarViewClose')}
                        </button>
                    </div>
                    <img
                        src={profile.avatarUrl}
                        alt={t('settings.avatarView')}
                        onClick={(event) => event.stopPropagation()}
                        className="max-h-[80vh] w-auto max-w-[min(90vw,42rem)] rounded-xl bg-paper object-contain shadow-2xl"/>
                </div>
            )}
        </div>
    )
}