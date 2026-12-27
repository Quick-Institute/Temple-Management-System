import {type ReactNode, useEffect, useMemo, useState} from 'react'
import {
    ArrowRightLeft,
    CalendarDays,
    Check,
    CircleAlert,
    Clock,
    Landmark,
    Mail,
    MapPin,
    Phone,
    Send,
    Users,
} from 'lucide-react'
import {AppShell} from '../../layouts/AppShell'
import TempleFooterWave from '../../components/TempleFooterWave'
import {useAuth} from '../../context/AuthContext'
import {usePermissions} from '../../hooks/usePermissions'
import {useTemples} from '../../data/templeStore.tsx'
import {prettyDate} from '../../data/templeStatus'
import {type FamilyTransfer, familyTransferApi} from '../../services/familyTransferApi'
import {ApiRequestError, authApi} from '../../services/authApi'
import {authService} from '../../services/authService'
import {type ApiTempleSummary, templesApi} from '../../services/api'
import {TempleCombobox} from '../../components/TempleCombobox'
import {useTranslation} from 'react-i18next'
import type {Temple} from '../../data/temples'

/*
 * "You have just moved" - remembered for this tab only.
 *
 * The session carries the new temple name straight after a move, so the page re-reads it; but the
 * temple records this build shows come from the local store, and a destination that is not one of
 * them would leave the family on "record unavailable" the second after a successful move. This memo
 * (UI state, never the workflow record - that lives in the database) lets both branches say what
 * actually happened.
 */
const LAST_MOVE_KEY = 'tms.transfer.lastMove'

const readLastMove = (): { templeName: string } | null => {
    try {
        const raw = sessionStorage.getItem(LAST_MOVE_KEY)
        if (!raw) return null
        const parsed = JSON.parse(raw) as { templeName?: string }
        return parsed?.templeName ? {templeName: parsed.templeName} : null
    } catch {
        return null
    }
}

const rememberLastMove = (templeName: string) => {
    try {
        sessionStorage.setItem(LAST_MOVE_KEY, JSON.stringify({templeName, at: Date.now()}))
    } catch {
        /* A blocked storage quota must not undo a move that already succeeded. */
    }
}

/* A self-service move is completed the moment the server answers, so its history is one colour. */
const STATUS_TONE: Record<string, string> = {
    Completed: 'border-accent-green/30 bg-accent-green-50 text-accent-green',
    Pending: 'border-accent-blue/30 bg-accent-blue-50 text-status-blue',
    Rejected: 'border-status-rose/30 bg-lotus-50 text-status-rose',
}

const STATUS_DOT: Record<string, string> = {
    Completed: 'bg-accent-green',
    Pending: 'bg-status-blue',
    Rejected: 'bg-status-rose',
}

/** A temple's own state, in the colours the register uses for it. */
const TEMPLE_STATUS_DOT: Record<string, string> = {
    'Active': 'bg-[#4ade80]',
    'Pending approval': 'bg-[#fbbf24]',
    'Changes requested': 'bg-[#fbbf24]',
    'Rejected': 'bg-[#fb7185]',
    'Suspended': 'bg-[#fb7185]',
    'Deletion requested': 'bg-[#fb7185]',
    'Deletion scheduled': 'bg-[#fb7185]',
}

/** One line of the quick-facts panel: an icon, a small label, the value. */
const Fact = ({icon: Icon, label, value, wide = false}: {
    icon: typeof Landmark
    label: string
    value: string
    wide?: boolean
}) => (
    <div className={`flex items-start gap-3 ${wide ? 'sm:col-span-2' : ''}`}>
        <span
            className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-sage-50 text-sage-700 ring-1 ring-sage-200/70">
            <Icon size={17} strokeWidth={1.9}/>
        </span>
        <div className="min-w-0">
            <dt className="text-[0.68rem] font-bold tracking-[0.14em] text-muted uppercase">{label}</dt>
            <dd className="mt-0.5 text-[0.98rem] leading-snug font-semibold wrap-break-word text-ink">{value}</dd>
        </div>
    </div>
)

/** The heading every panel on this page shares: an icon tile, the title, an optional hint. */
const PanelHeading = ({icon, title, hint, aside}: {
    icon: ReactNode
    title: string
    hint?: string
    aside?: ReactNode
}) => (
    <div className="flex items-start justify-between gap-3">
        <div className="flex items-start gap-3">
            <span
                className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-sage-50 text-sage-700 ring-1 ring-sage-200/70">
                {icon}
            </span>
            <div>
                <h2 className="font-temple text-[1.12rem] leading-tight text-ink">{title}</h2>
                {hint && <p className="mt-0.5 text-[0.84rem] text-muted">{hint}</p>}
            </div>
        </div>
        {aside}
    </div>
)

/** `Temple Road, Kadokkele` + village + district, without saying the same place twice. */
const addressOf = (record: { address?: string; village: string; district: string }): string => {
    const parts = [record.address, record.village, record.district]
        .flatMap((part) => String(part ?? '').split(','))
        .map((part) => part.trim())
        .filter(Boolean)

    return parts
        .filter((part, index) => parts.findIndex((other) => other.toLowerCase() === part.toLowerCase()) === index)
        .join(', ')
}

const initialsOf = (name: string): string =>
    name
        .replace(/^(Ven\.|Mr\.|Mrs\.|Ms\.|Dr\.)\s*/i, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() ?? '')
        .join('')

/**
 * Temple Information for the people who belong to one temple - a committee member, a religious
 * representative or a family user. They see their own temple and nothing else; a family user can
 * also ask for a temporary transfer.
 */
export const MyTemplePage = () => {
    const {t} = useTranslation()
    const {user} = useAuth()
    const {role} = usePermissions()
    const {records} = useTemples()

    /*
     * Every approved temple, from the public directory (`GET /api/temple-directory`). The transfer
     * list used to be built from the browser's demo records, so a family only ever saw the handful
     * of temples this build happens to carry - not the register the temple was actually added to.
     * `null` means "not loaded": the local records are used until the answer arrives, and if the
     * request fails (offline) they stay.
     */
    const [directory, setDirectory] = useState<ApiTempleSummary[] | null>(null)
    useEffect(() => {
        let live = true
        templesApi
            .getActiveList()
            .then((rows) => {
                if (live) setDirectory(rows)
            })
            .catch(() => {
                /* Offline: the built-in records below still give the family something to pick. */
            })
        return () => {
            live = false
        }
    }, [])

    /* The session carries the temple the server last confirmed - no browser override any more. */
    const templeName = (user?.templeName ?? '').trim()

    /*
     * Whether this account is actually attached to a temple - the API is the source of truth.
     * authService writes the user's templeId ('' when there is none) and "Temple not set" for the
     * name, which is what a Google or Facebook sign-up that skipped the profile form looks like.
     *
     * The page used to end its lookup with `records[0]`, the first seeded temple, so a brand-new
     * account was shown another temple's halls, committee and dana sessions as if they were its own.
     * A missing link now falls through to the message below instead of to somebody else's record.
     */
    const linkedName = (user?.templeName ?? '').trim()
    const hasName = linkedName !== '' && linkedName.toLowerCase() !== 'temple not set'
    /* templeId is '' only when the API reported no temple at all; a session saved by an older
     * build simply omits the key, and such a session must not be treated as unlinked. */
    const isLinked = hasName && user?.templeId !== ''

    const temple = isLinked
        ? records.find((record) => record.name === (templeName || linkedName)) ?? null
        : null

    const isFamily = role === 'family'
    /* Set by the panel below; shown above either branch so a move is never swallowed by a re-render. */
    const [lastMove, setLastMove] = useState<{ templeName: string } | null>(readLastMove)

    /*
     * Only temples that finished registration can take a family in - the directory the API answers
     * with is exactly that list, and the family's own temple is left out so "move to" cannot mean
     * "stay here". The demo records are the fallback for a browser with no API, with the same
     * Active-only rule applied.
     */
    const options: Temple[] = useMemo(() => {
        const current = (temple?.name ?? '').trim().toLowerCase()

        if (directory) {
            return directory
                .filter((row) => row.name.trim().toLowerCase() !== current)
                .map((row) => ({
                    code: row.registrationId ?? row.id,
                    name: {si: '', en: row.name},
                    village: {si: '', en: row.village ?? ''},
                    district: {si: '', en: row.district ?? ''},
                    postalCode: '',
                }))
        }

        return records
            .filter((record) => record.status === 'Active' && record.name !== temple?.name)
            .map((record) => ({
                code: record.registrationId ?? record.id.toUpperCase(),
                name: {si: '', en: record.name},
                village: {si: '', en: record.village},
                district: {si: '', en: record.district},
                postalCode: record.postalCode,
            }))
    }, [directory, records, temple?.name])

    if (!temple) {
        /*
         * Two different situations, two different sentences: the account has no temple at all (the
         * usual case for a provider sign-up that skipped the profile form, and something only a Temple
         * Admin can fix), or it is linked to a temple this browser could not load.
         */
        return (
            <AppShell>
                {lastMove && (
                    <p role="status"
                       className="mx-auto mb-3 flex max-w-160 items-start gap-2 rounded-xl border border-accent-green/30 bg-accent-green-50 px-4 py-3 text-[0.94rem] text-accent-green">
                        <Check size={16} className="mt-0.5 flex-none"/>
                        {t('temple.transferDone', {temple: lastMove.templeName})}
                    </p>
                )}
                <div className="card mx-auto max-w-160 p-8 text-center">
                    <CircleAlert className="mx-auto text-status-amber"/>
                    <h1 className="mt-2 font-temple text-[1.3rem] text-ink">
                        {t(isLinked ? 'temple.recordUnavailable' : 'temple.noTempleLinked')}
                    </h1>
                    <p className="mt-1 text-[0.98rem] text-ink-soft">
                        {t(isLinked ? 'temple.recordUnavailableHelp' : 'temple.noTempleHelp')}
                    </p>
                </div>
            </AppShell>
        )
    }

    /* The busiest hall sets the scale for the little capacity bars. */
    const seatCount = (seats: string) => Number(String(seats).replace(/[^0-9]/g, '')) || 0
    const busiestHall = Math.max(...temple.capacity.map((hall) => seatCount(hall.seats)), 1)

    return (
        <AppShell footer={<TempleFooterWave/>}>
            <div className="temple-info-scope flex w-full min-w-0 flex-col gap-3 pb-2 sm:gap-4">

                {/* ---------------------------------------------------------------- banner */}
                {/* The picture is the backdrop and the text sits in the flow, so a long temple name
                    or three chips on a phone push the banner taller instead of being clipped. */}
                <header
                    className="relative isolate overflow-hidden rounded-2xl border border-sage-900/20 shadow-[0_24px_54px_-30px_rgba(8,47,73,0.75)] sm:rounded-3xl">
                    {/*
                     * Four widths, so a phone downloads 25 kB instead of 200 kB. The picture is
                     * shifted right on a narrow screen because the dome sits right of centre there:
                     * centred, object-cover cropped it out of the banner altogether.
                     */}
                    <img src="/images/family-temple-1024.jpg"
                         srcSet="/images/family-temple-480.jpg 480w, /images/family-temple-768.jpg 768w, /images/family-temple-1024.jpg 1024w, /images/family-temple-1600.jpg 1600w"
                         sizes="100vw"
                         alt=""
                         aria-hidden="true"
                         decoding="async"
                         className="absolute inset-0 -z-10 h-full w-full object-cover object-[64%_center] sm:object-center"/>
                    {/* One scrim lifts the foot of the picture (the facts panel sits on it), the
                        other darkens the left, where the name is set. */}
                    <div aria-hidden="true"
                         className="absolute inset-0 -z-10 bg-linear-to-t from-[#04141c]/92 via-[#04141c]/45 to-[#04141c]/5"/>
                    <div aria-hidden="true"
                         className="absolute inset-0 -z-10 bg-linear-to-r from-[#04141c]/70 via-[#04141c]/15 to-transparent"/>

                    <div
                        className="flex min-h-56 flex-col items-start justify-end gap-2 p-4 pt-12 pb-16 sm:min-h-64 sm:gap-2.5 sm:p-7 sm:pt-16 sm:pb-16 lg:min-h-68">
                        <span
                            className="inline-flex items-center gap-2 rounded-full bg-white/12 px-3 py-1 text-[0.66rem] font-bold tracking-[0.2em] text-white/90 uppercase ring-1 ring-white/25 backdrop-blur-sm">
                            <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-lotus-100"/>
                            {t('temple.myTemple')}
                        </span>

                        <h1 className="max-w-[22ch] font-temple text-[1.6rem] leading-[1.1] wrap-break-word text-white [text-shadow:0_2px_18px_rgba(0,0,0,.45)] sm:text-[2.3rem] sm:leading-[1.08] lg:text-[2.6rem]">
                            {temple.name}
                        </h1>

                        <div
                            className="flex min-w-0 flex-wrap items-center gap-1.5 text-[0.78rem] text-white/90 sm:gap-2 sm:text-[0.82rem]">
                            <span
                                className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 ring-1 ring-white/20 backdrop-blur-sm">
                                <MapPin size={13} strokeWidth={2}/>
                                {temple.village}, {temple.district}
                            </span>
                            <span
                                className="mono max-w-full rounded-full bg-white/12 px-3 py-1 tracking-wide break-all ring-1 ring-white/20 backdrop-blur-sm">
                                {temple.registrationId ?? t('temple.notRegistered')}
                            </span>
                            <span
                                className="inline-flex items-center gap-1.5 rounded-full bg-white/12 px-3 py-1 ring-1 ring-white/20 backdrop-blur-sm">
                                <span aria-hidden="true"
                                      className={`h-1.5 w-1.5 rounded-full ${TEMPLE_STATUS_DOT[temple.status] ?? 'bg-white/70'}`}/>
                                {t(`temple.status.${temple.status}`)}
                            </span>
                        </div>
                    </div>
                </header>

                {/* Quick facts - a floating panel that sits over the foot of the picture. */}
                <dl className="-mt-10 mx-2.5 grid gap-x-5 gap-y-4 rounded-2xl border border-line bg-paper/97 p-4 shadow-[0_16px_34px_-24px_rgba(8,47,73,0.55)] backdrop-blur sm:-mt-12 sm:mx-6 sm:grid-cols-2 sm:gap-x-6 sm:gap-y-5 sm:p-6 lg:grid-cols-3">
                    <Fact icon={Landmark} label={t('temple.templeType')} value={temple.type}/>
                    <Fact icon={Users} label={t('dash.chiefIncumbent')} value={temple.chiefIncumbent}/>
                    <Fact icon={CalendarDays} label={t('temple.established')} value={temple.established}/>
                    <Fact icon={MapPin} label={t('temple.address')} value={addressOf(temple)} wide/>
                    <Fact icon={Phone} label={t('temple.phone')} value={temple.phone}/>
                    <Fact icon={Mail} label={t('temple.email')} value={temple.email}/>
                </dl>

                {/* Everything on this page is for reading only - the Temple Admin keeps the records. */}
                <p className="flex items-start gap-2.5 rounded-2xl border border-line bg-cream/70 px-3.5 py-2.5 text-[0.86rem] leading-relaxed text-ink-soft sm:px-4 sm:py-3 sm:text-[0.92rem]">
                    <CircleAlert size={17} className="mt-0.5 flex-none text-status-amber"/>
                    {t('temple.readOnlyNote')}
                </p>

                {/* ------------------------------------------------- dana sessions + facilities */}
                <div className="grid gap-3 sm:gap-4 lg:grid-cols-2">
                    <section className="card min-w-0 p-4 sm:p-6">
                        <PanelHeading
                            icon={<Clock size={18} strokeWidth={1.9}/>}
                            title={t('temple.danaSessions')}
                            aside={
                                <span
                                    className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-[0.76rem] font-bold text-ink-soft">
                                    {temple.danaSessions.length}
                                </span>
                            }/>

                        {temple.danaSessions.length > 0 ? (
                            <ul className="mt-4 flex list-none flex-wrap gap-2 p-0">
                                {temple.danaSessions.map((session) => (
                                    <li key={session}
                                        className="inline-flex items-center gap-1.5 rounded-full border border-sage-200 bg-sage-50 px-3 py-1.5 text-[0.9rem] font-semibold text-sage-800">
                                        <Clock size={13} strokeWidth={2}/>
                                        {session}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="mt-4 text-[0.92rem] text-muted">-</p>
                        )}

                        <h3 className="mt-6 text-[0.72rem] font-bold tracking-[0.14em] text-muted uppercase">
                            {t('temple.hallsCapacity')}
                        </h3>
                        <ul className="mt-2 flex list-none flex-col gap-3 p-0">
                            {temple.capacity.map((hall) => (
                                <li key={hall.id} className="flex flex-col gap-1.5">
                                    <div className="flex items-baseline justify-between gap-3">
                                        <span className="text-[0.96rem] text-ink">{hall.label}</span>
                                        <span
                                            className="rounded-md bg-cream px-2 py-0.5 text-[0.82rem] font-bold text-ink-soft">
                                            {hall.seats} {t('temple.seats')}
                                        </span>
                                    </div>
                                    <span aria-hidden="true"
                                          className="h-1.5 w-full overflow-hidden rounded-full bg-line-soft">
                                        <span
                                            className="block h-full rounded-full bg-linear-to-r from-sage-500 to-sage-700"
                                            style={{width: `${Math.round((seatCount(hall.seats) / busiestHall) * 100)}%`}}/>
                                    </span>
                                </li>
                            ))}
                        </ul>
                    </section>

                    <section className="card min-w-0 p-4 sm:p-6">
                        <PanelHeading
                            icon={<Landmark size={18} strokeWidth={1.9}/>}
                            title={t('temple.facilities')}
                            aside={
                                <span
                                    className="rounded-full border border-line bg-cream px-2.5 py-0.5 text-[0.76rem] font-bold text-ink-soft">
                                    {temple.facilities.length}
                                </span>
                            }/>

                        <ul className="mt-4 flex list-none flex-wrap gap-1.5 p-0">
                            {temple.facilities.map((facility) => (
                                <li key={facility}
                                    className="inline-flex max-w-full items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1 text-[0.84rem] wrap-break-word text-ink-soft sm:text-[0.88rem]">
                                    <Check size={12} strokeWidth={2.6} className="flex-none text-accent-green"/>
                                    {facility}
                                </li>
                            ))}
                        </ul>

                        <h3 className="mt-6 text-[0.72rem] font-bold tracking-[0.14em] text-muted uppercase">
                            {t('temple.committee')}
                        </h3>
                        <ul className="mt-2 flex list-none flex-col gap-2 p-0">
                            {temple.committee.slice(0, 4).map((member) => (
                                <li key={member.name}
                                    className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 rounded-xl border border-line-soft bg-white px-3 py-2">
                                    <span aria-hidden="true"
                                          className="grid h-8 w-8 flex-none place-items-center rounded-full bg-sage-50 text-[0.7rem] font-bold text-sage-700 ring-1 ring-sage-200/70">
                                        {initialsOf(member.name)}
                                    </span>
                                    <span className="min-w-0 flex-1 text-[0.94rem] font-semibold text-ink sm:truncate">
                                        {member.name}
                                    </span>
                                    {/* On a phone the role drops to its own line under the name -
                                        side by side, both had to be cut short. */}
                                    <span
                                        className="w-full pl-11 text-[0.74rem] text-muted sm:w-auto sm:max-w-[45%] sm:flex-none sm:truncate sm:pl-0 sm:text-right sm:text-[0.78rem]">{member.role}</span>
                                </li>
                            ))}
                        </ul>
                    </section>
                </div>

                {/* Temporary transfer - family users only */}
                {isFamily && lastMove && (
                    <p role="status"
                       className="flex items-start gap-2 rounded-xl border border-accent-green/30 bg-accent-green-50 px-4 py-3 text-[0.94rem] text-accent-green">
                        <Check size={16} className="mt-0.5 flex-none"/>
                        {t('temple.transferDone', {temple: lastMove.templeName})}
                    </p>
                )}

                {isFamily && (
                    <TransferPanel
                        currentTemple={temple.name}
                        options={options}
                        onMoved={(templeName) => {
                            rememberLastMove(templeName)
                            setLastMove({templeName})
                        }}/>
                )}

            </div>
        </AppShell>
    )
}

/**
 * Change the temple this family is registered with - self-service, decided by the server.
 *
 * The proposal's transfer requirements are read as follows (see backend utils/familyTransfer.ts):
 * §10.2.16's "controlled workflow" is validation-then-record, because BRULE-13, AC-17.13.6 and
 * BRULE-26 say an approval "must not be required" from the Super Administrator, the Temple Admin or
 * a Co-Administrator. So there is no pending state to wait in and no request to watch: the family
 * picks a temple, the server validates it and updates the association, and the confirmation shows
 * the temple the family is registered with now.
 *
 * It used to be a localStorage array (`data/transferStore.ts`) - a request in one browser, an
 * approval in another, nothing in the database or the audit log. The history below is the family's
 * own rows from GET /families/my-family/transfers.
 */
const TransferPanel = ({currentTemple, options, onMoved}: {
    currentTemple: string
    options: Temple[]
    /** Told the temple the family is registered with now, so the page can keep saying it. */
    onMoved: (templeName: string) => void
}) => {
    const {t} = useTranslation()
    const {user, token, applyProfile} = useAuth()
    const [target, setTarget] = useState('')
    const [reason, setReason] = useState('')
    const [sending, setSending] = useState(false)
    const [error, setError] = useState('')
    const [history, setHistory] = useState<FamilyTransfer[]>([])
    const [loadingHistory, setLoadingHistory] = useState(true)

    /* The family's own past moves, from the API - never from this browser's storage. */
    useEffect(() => {
        let live = true
        familyTransferApi
            .myTransfers()
            .then((answer) => {
                if (live) setHistory(answer.transfers)
            })
            .catch(() => {
                /* A failed history read must not stop the family from making the change. */
            })
            .finally(() => {
                if (live) setLoadingHistory(false)
            })
        return () => {
            live = false
        }
    }, [])

    const submit = async () => {
        if (!target.trim() || sending) return
        setSending(true)
        setError('')
        try {
            /*
             * The picker hands back either a temple's name (typed) or its code (chosen from the
             * register); sending both lets the server resolve whichever this is, in that order.
             */
            const answer = await familyTransferApi.transfer({
                destinationTempleCode: target.trim(),
                destinationTempleName: target.trim(),
                reason: reason.trim() || undefined,
            })
            setHistory((current) => [answer.transfer, ...current])
            onMoved(answer.family.templeName)
            setTarget('')
            setReason('')
            /*
             * The session carries the old temple name until it is read again. Refresh it, so the
             * header, the dashboard and the family's next page load all agree with the server.
             */
            const bearer = token ?? authService.token()
            if (bearer) {
                try {
                    const fresh = await authApi.me(bearer)
                    applyProfile(fresh.user)
                } catch {
                    /* The move itself succeeded; a failed refresh just leaves the header stale. */
                }
            }
        } catch (failure) {
            setError(
                failure instanceof ApiRequestError || failure instanceof Error
                    ? failure.message
                    : t('temple.transferFailed'),
            )
        } finally {
            setSending(false)
        }
    }

    return (
        <section className="card min-w-0 p-4 sm:p-6">
            <PanelHeading
                icon={<ArrowRightLeft size={18} strokeWidth={1.9}/>}
                title={t('temple.transferTitle')}
                hint={t('temple.transferIntro')}/>

            <div
                className="mt-4 grid gap-3 rounded-2xl border border-line-soft bg-cream/40 p-3 sm:mt-5 sm:grid-cols-[1.1fr_1.3fr_auto] sm:items-end sm:p-4">
                <TempleCombobox
                    id="transfer-temple"
                    label={t('temple.moveTo')}
                    icon={<Landmark size={17}/>}
                    placeholder={t('temple.moveToPlaceholder')}
                    value={target}
                    onChange={setTarget}
                    onPick={(picked) => setTarget(picked.name.en)}
                    onCommit={(chosen) => setTarget(chosen)}
                    options={options}
                    language="en"/>
                <label className="flex flex-col">
                    <span className="mb-2 block text-[1.02rem] leading-none text-ink">{t('temple.whyMoving')}</span>
                    <input
                        value={reason}
                        onChange={(event) => setReason(event.target.value)}
                        placeholder={t('temple.whyMovingPlaceholder')}
                        className="h-12 rounded-lg border border-[#6f9db8] bg-white px-3 text-[0.98rem] placeholder:text-[#8299a8] focus:border-sage-700 focus:shadow-[0_0_0_3px_rgba(2,132,199,.16)] focus:outline-none lg:h-10.5"/>
                </label>
                <button className="btn btn-primary h-12 w-full sm:w-auto lg:h-10.5" onClick={submit}
                        disabled={!target.trim() || sending} aria-busy={sending}>
                    <Send size={15}/> {sending ? t('temple.transferSending') : t('temple.sendRequest')}
                </button>
            </div>

            {error && (
                <p role="alert"
                   className="mt-3 flex items-start gap-2 rounded-xl border border-status-rose/30 bg-lotus-50 px-3.5 py-2.5 text-[0.9rem] text-status-rose">
                    <CircleAlert size={15} className="mt-0.5 flex-none"/>{error}
                </p>
            )}

            <div className="mt-5 border-t border-line-soft pt-4">
                <h3 className="text-[0.72rem] font-bold tracking-[0.14em] text-muted uppercase">
                    {t('temple.transferHistory')}
                </h3>

                {loadingHistory ? (
                    <p className="mt-2.5 flex items-center gap-2 text-[0.9rem] text-muted">
                        <Clock size={14} className="animate-pulse"/>{t('temple.transferHistoryLoading')}
                    </p>
                ) : history.length === 0 ? (
                    <p className="mt-2.5 text-[0.9rem] text-muted">{t('temple.transferNone')}</p>
                ) : (
                    <ul className="mt-2.5 flex list-none flex-col gap-2.5 p-0">
                        {history.map((transfer) => (
                            <li key={transfer.id}
                                className="rounded-xl border border-line bg-white px-4 py-3">
                                <div className="flex flex-wrap items-center justify-between gap-2">
                                    <span
                                        className="inline-flex min-w-0 flex-wrap items-center gap-2 text-[0.92rem] font-semibold wrap-break-word text-ink sm:text-[0.96rem]">
                                        {transfer.sourceTempleName ?? currentTemple}
                                        <span aria-hidden="true" className="text-muted">→</span>
                                        {transfer.destinationTemple}
                                    </span>
                                    <span
                                        className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.75rem] font-bold ${STATUS_TONE[transfer.status] ?? STATUS_TONE.Completed}`}>
                                        <span aria-hidden="true"
                                              className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[transfer.status] ?? STATUS_DOT.Completed}`}/>
                                        {transfer.status}
                                    </span>
                                </div>
                                <p className="mt-1 text-[0.86rem] wrap-break-word text-ink-soft sm:text-[0.88rem]">{transfer.reason}</p>
                                <p className="mt-1 flex flex-wrap items-center gap-x-2 text-[0.78rem] text-muted">
                                    <span className="mono break-all">{transfer.certificateNumber ?? transfer.id}</span>
                                    <span aria-hidden="true">·</span>
                                    <span>{t('temple.transferOn', {date: prettyDate(transfer.effectiveDate ?? transfer.createdAt)})}</span>
                                </p>
                            </li>
                        ))}
                    </ul>
                )}
            </div>

            {user?.identifier && (
                <p className="mt-3 text-[0.78rem] text-muted">
                    {t('temple.transferAccountNote')}
                </p>
            )}
        </section>
    )
}