import {type ReactNode, useEffect, useMemo, useState} from 'react'
import {Link} from 'react-router-dom'
import {
    ArrowRight,
    BadgeCheck,
    Building2,
    CalendarClock,
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    Eye,
    Hourglass,
    IdCard,
    Landmark,
    MapPin,
    Pencil,
    PlusCircle,
    RefreshCw,
    Search,
    ShieldCheck,
    Trash2,
    Undo2,
    Users2,
    X,
} from 'lucide-react'
import {AppShell} from '../../layouts/AppShell'
import {FormAlert, FormCard, PageHero, type RailStep, StepRail,} from '../../components/temple/FormPageKit'
import {useTranslation} from 'react-i18next'
import {refreshMyTemples} from '../../hooks/useActiveTemple'
import {usePermissions} from '../../hooks/usePermissions'
import {canReviewTemples, isAwaitingReview} from '../../data/templeAccess'
import {
    canDrop,
    daysUntilErase,
    isEditable,
    normaliseTempleStatus,
    prettyDate,
    statusTone,
    type TempleStatus
} from '../../data/templeStatus'
import {adminRoutes} from '../../routes/adminRoutes'
import {TempleTransfersCard} from './temple.transfers'
import {ReviewApproveButton} from '../../components/temple/TempleReviewAccess'
import {TempleAddHelp} from '../../components/temple/TempleAddHelp'
import TempleFooterWave from '../../components/TempleFooterWave'
import {ApiRequestError} from '../../services/authApi'
import {templeApi, type TempleCounts, type TempleListResult, type TempleSummary} from '../../services/templeApi'
import {dropSharedReads} from '../../services/fetchShared'

type Filter = 'all' | TempleStatus

const FILTERS: { key: Filter; labelKey: string }[] = [
    {key: 'all', labelKey: 'list.filterAll'},
    {key: 'Active', labelKey: 'list.filterActive'},
    {key: 'Pending approval', labelKey: 'list.filterPending'},
    {key: 'Changes requested', labelKey: 'list.filterChanges'},
    {key: 'Rejected', labelKey: 'list.filterRejected'},
    {key: 'Suspended', labelKey: 'list.filterSuspended'},
    {key: 'Deletion requested', labelKey: 'list.filterDeletion'},
    {key: 'Deletion scheduled', labelKey: 'list.filterScheduled'},
]

/**
 * Four to a page for a temple's own admin - big rows are easier to read than a long scroll. The
 * platform register is a wider view, so the Super Administrator gets three full rows of three.
 * The server does the slicing either way.
 */
const PER_PAGE = 4
const PER_PAGE_PLATFORM = 9
/** Page buttons drawn at once; the rest collapse into the arrows, so 50+ records stay tidy. */
const PAGES_SHOWN = 5

/** One row as GET /api/temple-records returns it - the card is drawn from exactly these fields. */
type TempleRow = TempleSummary

/** Before the first answer arrives, so the chips and counters have something to read. */
const NO_COUNTS: TempleCounts = {
    all: 0,
    'Active': 0,
    'Pending approval': 0,
    'Changes requested': 0,
    'Rejected': 0,
    'Suspended': 0,
    'Deletion requested': 0,
    'Deletion scheduled': 0,
}

/*
 * One colour story per status, used for the row's left ribbon, its emblem tile and the pill.
 * Keeping them in one map means a new status can never look half-styled.
 *
 * `glow` names a rule in index.css (`lift-*`) rather than carrying a long shadow value here.
 */
const ROW_TONE: Record<TempleStatus, { ribbon: string; tile: string; ring: string; glow: string }> = {
    'Active': {
        ribbon: 'from-emerald-400 via-emerald-500 to-teal-500',
        tile: 'bg-emerald-50 text-emerald-600 ring-1 ring-emerald-500/20',
        ring: 'group-hover:border-emerald-300',
        glow: 'lift-emerald',
    },
    'Pending approval': {
        ribbon: 'from-sky-300 via-blue-400 to-blue-500',
        tile: 'bg-accent-blue-50 text-accent-blue ring-1 ring-accent-blue/20',
        ring: 'group-hover:border-blue-300',
        glow: 'lift-blue',
    },
    'Changes requested': {
        ribbon: 'from-purple-300 via-purple-400 to-purple-500',
        tile: 'bg-accent-purple-50 text-accent-purple ring-1 ring-accent-purple/20',
        ring: 'group-hover:border-purple-300',
        glow: 'lift-violet',
    },
    'Rejected': {
        ribbon: 'from-rose-400 via-rose-500 to-red-600',
        tile: 'bg-rose-50 text-rose-700 ring-1 ring-rose-500/20',
        ring: 'group-hover:border-rose-400',
        glow: 'lift-rose',
    },
    'Suspended': {
        ribbon: 'from-amber-300 via-amber-400 to-orange-500',
        tile: 'bg-accent-gold-50 text-status-amber ring-1 ring-status-amber/20',
        ring: 'group-hover:border-amber-300',
        glow: 'lift-blue',
    },
    'Deletion requested': {
        ribbon: 'from-rose-300 via-rose-400 to-pink-500',
        tile: 'bg-rose-50 text-rose-600 ring-1 ring-rose-500/20',
        ring: 'group-hover:border-rose-300',
        glow: 'lift-rose',
    },
    'Deletion scheduled': {
        ribbon: 'from-slate-400 via-rose-500 to-rose-700',
        tile: 'bg-rose-100 text-rose-700 ring-1 ring-rose-600/20',
        ring: 'group-hover:border-rose-400',
        glow: 'lift-rose',
    },
}

const StatusBadge = ({status}: { status: TempleStatus }) => {
    const {t} = useTranslation()
    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.85rem] font-semibold ${statusTone[normaliseTempleStatus(status)]}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current"/>
            {t(`temple.status.${normaliseTempleStatus(status)}`, {defaultValue: normaliseTempleStatus(status)})}
        </span>
    )
}

/**
 * One figure in the row under the banner: a tinted glyph, the label, then the count. Same tile the
 * registrations register uses, so the two admin screens read as one family.
 */
const Figure = ({icon, label, value, tone, hint}: {
    icon: ReactNode
    label: string
    value: number
    tone: string
    hint?: string
}) => (
    <div className="card flex items-center gap-3 border border-[#E2E8F0] px-3.5 py-3">
        <span className={`grid h-10 w-10 flex-none place-items-center rounded-xl ${tone}`}>
            {icon}
        </span>
        <div className="min-w-0">
            <div className="truncate text-[10.5px] font-bold tracking-wider text-[#64748B] uppercase">{label}</div>
            <div className="text-[1.35rem] leading-tight font-bold tabular-nums text-[#0F172A]">{value}</div>
            {hint && <div className="text-[10.5px] text-[#94A3B8]">{hint}</div>}
        </div>
    </div>
)

/**
 * One temple, drawn as a row in the register: emblem and name on the left, the three facts a reader
 * scans for (registration ID, Dana seats, submission date) in the middle, and the actions on the
 * right. A card grid pushed each temple into half the width and made the list feel like a gallery;
 * a register reads top to bottom, which is what this page is for.
 */
const TempleRegisterRow = ({
                               record,
                               canManage,
                               canReview,
                               busy,
                               confirmDrop,
                               onDropRequest,
                               onDropCancel,
                               onDropConfirm,
                               onRequestDeletion,
                               onCancelDeletion,
                               onApprove,
                               onRestore,
                           }: {
    record: TempleRow
    canManage: boolean
    /** Quick Solutions (PVT) Ltd. may approve or send back a request straight from the list. */
    canReview: boolean
    /** A write is in flight for this row - its buttons wait. */
    busy: boolean
    confirmDrop: string | null
    onDropRequest: (id: string) => void
    onDropCancel: () => void
    onDropConfirm: (id: string) => void
    onRequestDeletion: (id: string) => void
    onCancelDeletion: (id: string) => void
    onApprove: (id: string) => void
    /** The company may restore a temple whose deletion was confirmed, inside the three-day window. */
    onRestore: (id: string) => void
}) => {
    /*
     * The server answers "may this caller edit / review this temple" per row (§14.3, §14.4). The
     * page-level role answer is only the fallback for a record that came without one.
     */
    const mayManageRow = record.access ? record.access.canEdit : canManage
    const mayReviewRow = record.access ? record.access.canManageStatus : canReview

    const {t, i18n} = useTranslation()
    /* The API sums the capacity rows for us, so the row does not need the rows themselves. */
    const seats = record.seats
    const place = [record.village, record.district].filter(Boolean).join(', ')
    const details = `${adminRoutes.templeInformation}/${record.id}`
    /* Belt and braces: an unknown status renders as Active instead of throwing. */
    const tone = ROW_TONE[normaliseTempleStatus(record.status)]

    const actionClass = 'inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-line bg-white px-3 text-[0.93rem] font-semibold text-ink-soft transition hover:border-sage-300 hover:text-ink disabled:cursor-wait disabled:opacity-70'

    return (
        <article
            className={`group relative overflow-hidden rounded-2xl border border-line bg-paper transition hover:border-sage-300 ${tone.glow}`}>

            {/* The status ribbon moved from the full top edge to a slim bar on the left: a row should
                read as a line of the register, not as a card with a lid. */}
            <span className={`absolute inset-y-0 left-0 w-1 bg-linear-to-b ${tone.ribbon}`} aria-hidden="true"/>

            <div className="flex flex-col gap-3 py-3.5 pr-4 pl-5 sm:pl-6 xl:flex-row xl:items-center xl:gap-5">

                {/* ---------------------------------------------------------- name and place */}
                <div className="flex min-w-0 flex-1 items-start gap-3.5">
                    <span className={`grid h-12 w-12 flex-none place-items-center rounded-xl ${tone.tile}`}>
                        <Landmark size={22} strokeWidth={1.8}/>
                    </span>
                    <div className="min-w-0">
                        <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                            <Link to={details}
                                  className="font-temple text-[1.24rem] leading-tight font-semibold text-ink hover:underline">
                                {record.name}
                            </Link>
                            <StatusBadge status={record.status}/>
                        </div>
                        <p className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[0.95rem] text-ink-soft">
                            <span className="inline-flex items-center gap-1.5">
                                <MapPin size={14} className="flex-none text-muted"/>
                                {place || t('list.placeUnknown')}
                            </span>
                            <span className="text-line">|</span>
                            <span className="inline-flex items-center gap-1.5">
                                <Building2 size={14} className="flex-none text-muted"/>
                                {record.type ?? t('list.typeUnknown')}
                            </span>
                        </p>
                    </div>
                </div>

                {/* ------------------------------------------------------------------ the facts */}
                <dl className="grid shrink-0 grid-cols-2 gap-2.5 border-t border-line-soft pt-3 sm:grid-cols-3 xl:w-[24rem] xl:grid-cols-[1.35fr_0.65fr_1fr] xl:border-0 xl:pt-0">
                    <div className="col-span-2 min-w-0 sm:col-span-1">
                        <dt className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.08em] text-muted uppercase xl:whitespace-nowrap">
                            <IdCard size={12}/> {t('list.registrationId')}
                        </dt>
                        <dd className="mt-1">
                            {record.registrationId ? (
                                <span
                                    className="mono inline-block rounded-md bg-cream px-1.5 py-0.5 text-[0.92rem] font-semibold text-ink ring-1 ring-line">
                                    {record.registrationId}
                                </span>
                            ) : (
                                <span
                                    className="inline-flex items-center gap-1 rounded-md bg-accent-blue-50 px-1.5 py-0.5 text-[0.8rem] font-semibold text-status-blue">
                                    <ShieldCheck size={11}/> {t('details.regGiven')}
                                </span>
                            )}
                        </dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.08em] text-muted uppercase xl:whitespace-nowrap">
                            <Users2 size={12}/> {t('list.seats')}
                        </dt>
                        <dd className="mt-1 text-[1rem] font-semibold text-ink">{seats}</dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.08em] text-muted uppercase xl:whitespace-nowrap">
                            <CalendarClock size={12}/> {t('list.submitted')}
                        </dt>
                        <dd className="mt-1 text-[1rem] font-semibold text-ink">
                            {prettyDate(record.submittedOn)}
                        </dd>
                    </div>
                </dl>

                {/* ---------------------------------------------------------------- the actions */}
                <div
                    className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3 xl:w-auto xl:flex-none xl:justify-end xl:border-0 xl:pt-0">
                    <Link to={details}
                          className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-sage-800 px-3 text-[0.93rem] font-semibold text-white transition hover:bg-sage-700">
                        <Eye size={15}/> {t('list.view')}
                    </Link>

                    {canReview && isAwaitingReview(record.status) && (
                        <ReviewApproveButton busy={busy} onApprove={() => onApprove(record.id)}/>
                    )}

                    {canReview && record.status === 'Deletion requested' && (
                        <Link to={details}
                              className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-status-rose px-3 text-[0.93rem] font-semibold text-white transition hover:brightness-95">
                            <Trash2 size={14}/> {t('list.reviewDeletion')}
                        </Link>
                    )}

                    {/* Inside the window the company and the temple's own administrators can both undo. */}
                    {(mayReviewRow || mayManageRow) && record.status === 'Deletion scheduled' && (
                        <button type="button" disabled={busy}
                                title={t('deletion.restoreHint')}
                                className={actionClass}
                                onClick={() => onRestore(record.id)}>
                            <Undo2 size={14}/> {t('deletion.restore')}
                        </button>
                    )}

                    {isEditable(record.status) && mayManageRow && (
                        <Link to={`${adminRoutes.templeAdd}?mode=edit&id=${record.id}`}
                              title={t('details.editTemple')}
                              className={actionClass}>
                            <Pencil size={14}/> {t('details.edit')}
                        </Link>
                    )}

                    {canDrop(record.status) && (
                        confirmDrop === record.id ? (
                            <span className="flex flex-wrap items-center gap-2">
                                <button type="button" disabled={busy}
                                        className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-status-rose px-3 text-[0.93rem] font-semibold text-white transition hover:brightness-95 disabled:cursor-wait disabled:opacity-70"
                                        onClick={() => onDropConfirm(record.id)}>
                                    {t('list.confirmRemove')}
                                </button>
                                <button type="button" disabled={busy}
                                        className={actionClass}
                                        onClick={onDropCancel}>
                                    {t('list.keepIt')}
                                </button>
                            </span>
                        ) : (
                            <button type="button" disabled={busy}
                                    title={t('list.remove')} aria-label={t('list.remove')}
                                    className="inline-flex min-h-9 items-center justify-center rounded-lg border border-line bg-white px-2.5 text-ink-soft transition hover:border-status-rose/40 hover:text-status-rose disabled:cursor-wait disabled:opacity-70"
                                    onClick={() => onDropRequest(record.id)}>
                                <Trash2 size={15}/>
                            </button>
                        )
                    )}

                    {record.status === 'Active' && (
                        <button type="button" disabled={busy}
                                title={t('list.askDelete')} aria-label={t('list.askDelete')}
                                className="inline-flex min-h-9 items-center justify-center rounded-lg border border-line bg-white px-2.5 text-ink-soft transition hover:border-status-rose/40 hover:text-status-rose disabled:cursor-wait disabled:opacity-70"
                                onClick={() => onRequestDeletion(record.id)}>
                            <Trash2 size={15}/>
                        </button>
                    )}
                    {record.status === 'Deletion requested' && (
                        <button type="button" disabled={busy}
                                className={actionClass}
                                onClick={() => onCancelDeletion(record.id)}>
                            <Undo2 size={14}/> {t('list.keepIt')}
                        </button>
                    )}
                </div>
            </div>

            {record.reviewNote && (
                <div
                    className="flex items-start gap-2 border-t border-line-soft bg-accent-purple-50/60 py-2.5 pl-5 pr-4 text-[0.92rem] text-accent-purple sm:pl-6">
                    <CircleAlert size={15} className="mt-0.5 flex-none"/>
                    <span><strong
                        className="font-semibold">Quick Solutions (PVT) Ltd.</strong> {record.reviewNote}</span>
                </div>
            )}
            {record.status === 'Deletion scheduled' && (
                <div
                    className="flex items-center gap-2 border-t border-line-soft bg-rose-50/80 py-2.5 pl-5 pr-4 text-[0.92rem] text-rose-700 sm:pl-6">
                    <Trash2 size={15} className="flex-none"/>
                    {t('list.eraseOn', {
                        date: prettyDate(record.deleteAfter, i18n.language),
                        count: daysUntilErase(record.deleteAfter) ?? 0,
                    })}
                </div>
            )}
            {record.status === 'Deletion requested' && (
                <div
                    className="flex items-center gap-2 border-t border-line-soft bg-rose-50/80 py-2.5 pl-5 pr-4 text-[0.92rem] text-rose-700 sm:pl-6">
                    <Trash2 size={15} className="flex-none"/>
                    {t('list.askedDeleteOn', {date: prettyDate(record.deletionRequestedOn, i18n.language)})}
                </div>
            )}
        </article>
    )
}

export const TempleListPage = () => {
    const {t} = useTranslation()
    const {canEdit, levelLabel, role} = usePermissions()
    /* "Limited" roles may read the register but not add temples (proposal 14.3). */
    const canManage = canEdit('manageTempleInformation')
    /* Register and approve temples is a Super Administrator function (Full access). */
    const canReview = canReviewTemples(role)

    /*
     * Where the rows come from:
     *   - the platform administrator (Super Administrator) reads the whole register;
     *   - a Temple Admin reads only the temples they administer - GET /api/temple-records/mine,
     *     which filters on the owner list server-side;
     *   - every other role reads the register itself, read-only, as before.
     * The server does the filtering, searching and paging, so the page never holds more than one page
     * of rows.
     */
    const scope: 'all' | 'mine' = role === 'templeAdmin' ? 'mine' : 'all'
    /* The platform register is the wider view: every temple on the system, nine to a page. */
    const perPage = role === 'superAdmin' ? PER_PAGE_PLATFORM : PER_PAGE

    const [filter, setFilter] = useState<Filter>('all')
    const [query, setQuery] = useState('')
    /* What was typed, one pause later: the API is asked once per search, not once per keystroke. */
    const [search, setSearch] = useState('')
    const [page, setPage] = useState(1)
    const [confirmDrop, setConfirmDrop] = useState<string | null>(null)
    /* Flash messages are stored as translation keys so they follow the language switch. */
    const [flash, setFlash] = useState<string | null>(null)

    /*
     * The request key names the exact question being asked - who, which status, which search, which
     * page. The answer is stored with the key it belongs to, so "is a newer request still out?" is a
     * comparison rather than another piece of state, and no effect ever sets state synchronously.
     */
    const [attempt, setAttempt] = useState(0)
    const requestKey = `${scope}|${filter}|${search}|${page}|${attempt}`
    /* A write in flight (its row's buttons wait), and a write the server refused. */
    const [busyId, setBusyId] = useState<string | null>(null)
    const [actionError, setActionError] = useState('')
    const [result, setResult] = useState<{ key: string; data: TempleListResult | null; error: string } | null>(null)

    useEffect(() => {
        const timer = window.setTimeout(() => {
            setSearch(query.trim())
            setPage(1)
        }, 350)
        return () => window.clearTimeout(timer)
    }, [query])

    useEffect(() => {
        let live = true
        void (async () => {
            /*
             * A Temple Admin also asks for the temples whose deletion was confirmed: for three days
             * those can still be restored, and this is the screen the restore sits on.
             */
            const request = {
                status: filter,
                search,
                page,
                limit: perPage,
                includeScheduled: scope === 'mine',
            }
            try {
                const answer = scope === 'mine'
                    ? await templeApi.mine(request)
                    : await templeApi.list(request)
                if (!live) return
                setResult({key: requestKey, data: answer, error: ''})
                /* A filter that shortens the list must not leave you on an empty page. */
                if (answer.total > 0 && answer.page > answer.pages) setPage(answer.pages)
            } catch (failure) {
                if (!live) return
                const message = failure instanceof ApiRequestError && failure.status === 0
                    ? t('list.errOffline')
                    : failure instanceof ApiRequestError && failure.status === 401
                        ? t('list.errSignIn')
                        : t('list.errLoad')
                setResult({key: requestKey, data: null, error: message})
            }
        })()
        /* Leaving the page (or asking a different question) throws away the late answer. */
        return () => {
            live = false
        }
    }, [filter, page, perPage, requestKey, scope, search, t])

    /**
     * Reading again is a new attempt, which is what the effect above listens for.
     *
     * The shared read cache has to be dropped first. It remembers identical GETs for a few seconds to
     * stop the shell and the page asking the API the same question twice, and a person pressing
     * Refresh inside that window would have been handed the answer they already had - a button that
     * visibly did nothing.
     */
    const reload = () => {
        dropSharedReads()
        setAttempt((current) => current + 1)
    }

    /* One write at a time: the row's buttons wait, then the list is read again from the server. */
    const write = async (id: string, action: (id: string) => Promise<unknown>, flashKey: string) => {
        setBusyId(id)
        setActionError('')
        setFlash(null)
        try {
            await action(id)
            setFlash(flashKey)
            /* Approving, dropping or restoring a temple changes what the switcher holds. */
            refreshMyTemples()
            reload()
        } catch (failure) {
            setActionError(failure instanceof ApiRequestError ? failure.message : t('list.errAction'))
        } finally {
            setBusyId(null)
            setConfirmDrop(null)
        }
    }

    const data = result?.data ?? null
    const loading = result?.key !== requestKey
    const error = result && result.key === requestKey ? result.error : ''
    const rows = data?.temples ?? []
    const counts = data?.counts ?? NO_COUNTS
    const total = data?.total ?? 0
    const isFiltered = filter !== 'all' || search !== ''
    const pageCount = Math.max(data?.pages ?? 1, 1)
    const currentPage = data?.page ?? 1
    const first = total ? (currentPage - 1) * perPage + 1 : 0
    const last = Math.min(currentPage * perPage, total)

    /* A window of page numbers, so a 50-temple register does not draw 13 buttons. */
    const pageWindow = useMemo(() => {
        const half = Math.floor(PAGES_SHOWN / 2)
        const start = Math.max(1, Math.min(currentPage - half, pageCount - PAGES_SHOWN + 1))
        const end = Math.min(pageCount, start + PAGES_SHOWN - 1)
        return Array.from({length: Math.max(end - start + 1, 1)}, (_, index) => start + index)
    }, [currentPage, pageCount])

    const awaiting = counts['Pending approval'] + counts['Changes requested']
    /*
     * The register's journey strip. Each tile jumps to the part of the page it names: the counters at
     * the top, the register itself, and the note explaining how a temple gets approved.
     */
    const railSteps: RailStep[] = [
        {
            id: 'temple-counters', label: t('list.railRegistered'), icon: 'app_registration', tone: 'sky',
            done: counts.all > 0,
        },
        {
            id: 'temple-counters', label: t('list.railReview'), icon: 'fact_check', tone: 'amber',
            done: counts.all > 0 && awaiting === 0,
        },
        {
            id: 'temple-register', label: t('list.railRegister'), icon: 'account_balance', tone: 'indigo',
            done: rows.length > 0,
        },
        {
            id: 'temple-guide', label: t('list.railGuide'), icon: 'verified_user', tone: 'emerald',
            done: true,
        },
    ]

    return (
        <AppShell footer={<TempleFooterWave/>}>
            <div className="temple-portal temple-info-scope flex w-full flex-col gap-6">

                <PageHero
                    backTo={adminRoutes.dashboard}
                    backLabel={t('nav.dashboard')}
                    badges={[
                        {label: t('nav.templeInformation')},
                        ...(awaiting
                            ? [{label: t('list.waitingBadge', {count: awaiting}), tone: 'amber' as const}]
                            : []),
                    ]}
                    lead={t('nav.templeInformation')}
                    title={t('temple.allTemplesHead')}
                    meta={t('list.heroMeta', {count: counts.all})}
                    tagline={role === 'superAdmin' ? t('temple.listIntroPlatform') : t('temple.listIntro')}
                    verse={{line1: t('common.heroBlessingLine1'), line2: t('common.heroBlessingLine2')}}
                />

                {/* Family transfer requests waiting on this temple's decision */}
                <TempleTransfersCard/>

                {flash && (
                    <FormAlert tone="success" icon="check_circle" onClose={() => setFlash(null)}
                               closeLabel={t('list.dismiss')}>
                        {t(flash)}
                    </FormAlert>
                )}

                {/* The read failed - say so plainly and offer the same page again. */}
                {error && (
                    <FormAlert tone="error" icon="error" title={error}>
                        <button type="button" onClick={reload}
                                className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-[12.5px] font-bold text-white transition hover:brightness-110">
                            <RefreshCw size={14}/> {t('list.retry')}
                        </button>
                    </FormAlert>
                )}

                {/* A write the server refused (403, 409, or the temple moved on) - the list stays. */}
                {actionError && (
                    <FormAlert tone="error" icon="error" title={actionError}
                               onClose={() => setActionError('')} closeLabel={t('list.dismiss')}/>
                )}

                <StepRail
                    steps={railSteps}
                    completionLabel={t('list.railProgress')}
                    sectionsLabel={t('list.railSummary', {approved: counts.Active, waiting: awaiting})}
                />

                {/* ------------------------------------------------ 1. the register, at a glance */}
                <section id="temple-counters" className="scroll-mt-24">
                    <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                        <Figure icon={<Landmark size={18}/>} label={t('list.filterAll')} value={counts.all}
                                tone="bg-accent-gold-50 text-status-amber"/>
                        <Figure icon={<BadgeCheck size={18}/>} label={t('list.filterActive')}
                                value={counts.Active}
                                tone="bg-accent-green-50 text-accent-green"/>
                        <Figure icon={<Hourglass size={18}/>} label={t('list.filterPending')}
                                value={counts['Pending approval']}
                                tone="bg-accent-blue-50 text-accent-blue"/>
                        <Figure icon={<CircleAlert size={18}/>} label={t('list.filterChanges')}
                                value={counts['Changes requested']}
                                tone="bg-accent-purple-50 text-accent-purple"/>
                    </div>
                </section>

                {/* --------------------------------------------------------- 2. the register */}
                <div id="temple-register" className="scroll-mt-24">
                    <FormCard
                        icon="account_balance"
                        badge={t('list.queueBadge')}
                        heading={t('list.queueHeading')}
                        description={t('list.queueDescription')}
                        side={
                            <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                                <span
                                    className="rounded-full border border-sky-300 bg-white px-2.5 py-1 text-[10.5px] font-bold tracking-wider whitespace-nowrap text-sky-800 uppercase">
                                    {t('list.queueCount', {total})}
                                </span>
                                {!canManage && (
                                    <span className="temple-list-readonly">
                                        <Eye
                                            size={15}/> {t('list.readOnlyAccess', {level: levelLabel('manageTempleInformation')})}
                                    </span>
                                )}
                                <button type="button" onClick={reload} disabled={loading}
                                        className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-60">
                                    <RefreshCw size={13} className={loading ? 'animate-spin' : ''}/>
                                    {t('list.refresh')}
                                </button>
                                {canManage && (
                                    <Link to={adminRoutes.templeAdd}
                                          className="inline-flex items-center gap-1.5 rounded-xl bg-sage-600 px-3 py-1.5 text-[12px] font-bold text-white transition hover:bg-sage-700">
                                        <PlusCircle size={14}/> {t('temple.addNew')}
                                    </Link>
                                )}
                                <TempleAddHelp/>
                            </div>
                        }>

                        {/* ---------- state tabs + search */}
                        <div
                            className="flex flex-col gap-3 pb-1 sm:flex-row sm:items-center sm:justify-between">
                            {/* One swipeable line on a phone - eight chips wrapped to five rows and
                                pushed the register itself off the screen - and wrapped from sm up. */}
                            <div
                                className="-mx-1 flex items-center gap-1 overflow-x-auto px-1 pb-1 [scrollbar-width:none] sm:flex-wrap sm:overflow-visible sm:pb-0"
                                role="tablist" aria-label={t('common.status')}>
                                {FILTERS.map((item) => {
                                    const count = counts[item.key as keyof typeof counts]
                                    const active = filter === item.key
                                    return (
                                        <button key={item.key} type="button" role="tab"
                                                aria-selected={active}
                                                onClick={() => {
                                                    setFilter(item.key)
                                                    setPage(1)
                                                }}
                                                className={`inline-flex min-h-9 flex-none items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-bold whitespace-nowrap transition ${
                                                    active
                                                        ? 'bg-sage-600 text-white shadow-sm shadow-sky-600/25'
                                                        : 'text-[#334155] hover:bg-sky-50 hover:text-sky-800'
                                                }`}>
                                            {t(item.labelKey)}
                                            <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                                                active ? 'bg-white/25 text-white' : 'bg-[#F1F5F9] text-[#64748B]'
                                            }`}>{count}</span>
                                        </button>
                                    )
                                })}
                            </div>

                            <div className="relative shrink-0 sm:w-64">
                                <Search size={15}
                                        className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#64748B]"/>
                                <input
                                    type="search"
                                    value={query}
                                    onChange={(event) => {
                                        setQuery(event.target.value)
                                        setPage(1)
                                    }}
                                    placeholder={t('temple.searchTemples')}
                                    aria-label={t('list.searchAria')}
                                    className="min-h-9 w-full rounded-lg border-[1.5px] border-[#E2E8F0] bg-white pr-8 pl-8 text-[13px] text-[#0F172A] outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20"/>
                                {query && (
                                    <button type="button" onClick={() => {
                                        setQuery('')
                                        setPage(1)
                                    }} aria-label={t('list.clearSearch')}
                                            className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-full p-1 text-[#64748B] transition hover:bg-[#F1F5F9] hover:text-sky-800">
                                        <X size={13}/>
                                    </button>
                                )}
                            </div>
                        </div>

                        {awaiting > 0 && (
                            <p className="flex items-start gap-2 rounded-lg border border-[#7DD3FC] bg-[#E0F2FE] px-3 py-2 text-[12.5px] font-semibold text-[#075985]">
                                <CircleAlert size={15} className="mt-0.5 flex-none"/>
                                <span>{t('list.awaitingBanner', {count: awaiting})}</span>
                            </p>
                        )}

                        {/* ------------------------------------------------------- the rows */}
                        {loading && !data ? (
                            <div aria-busy="true" aria-live="polite" className="flex flex-col gap-3">
                                <p className="sr-only">{t('list.loading')}</p>
                                {[0, 1, 2].map((key) => (
                                    <div key={key}
                                         className="animate-pulse rounded-2xl border border-line bg-paper py-4 pr-4 pl-5">
                                        <div className="flex flex-col gap-3 xl:flex-row xl:items-center xl:gap-5">
                                            <div className="flex flex-1 items-start gap-3.5">
                                                <span className="h-12 w-12 flex-none rounded-xl bg-cream"/>
                                                <div className="flex-1 space-y-2">
                                                    <span className="block h-4 w-2/3 rounded bg-cream"/>
                                                    <span className="block h-3 w-1/2 rounded bg-cream/80"/>
                                                </div>
                                            </div>
                                            <div
                                                className="grid grid-cols-2 gap-2.5 sm:grid-cols-3 xl:w-[24rem] xl:grid-cols-[1.35fr_0.65fr_1fr]">
                                                <span className="h-9 rounded-lg bg-cream/70"/>
                                                <span className="h-9 rounded-lg bg-cream/70"/>
                                                <span className="h-9 rounded-lg bg-cream/70"/>
                                            </div>
                                            <div className="flex gap-2 xl:justify-end">
                                                <span className="h-9 w-20 rounded-lg bg-cream/70"/>
                                                <span className="h-9 w-20 rounded-lg bg-cream/70"/>
                                            </div>
                                        </div>
                                    </div>
                                ))}
                            </div>
                        ) : rows.length > 0 ? (
                            <ul className={`m-0 flex list-none flex-col gap-3 p-0 transition ${loading ? 'opacity-60' : ''}`}
                                aria-busy={loading || undefined}>
                                {rows.map((record) => (
                                    <li key={record.id}>
                                        <TempleRegisterRow
                                            record={record}
                                            canManage={canManage}
                                            busy={busyId === record.id}
                                            canReview={canReview}
                                            confirmDrop={confirmDrop}
                                            onDropRequest={setConfirmDrop}
                                            onDropCancel={() => setConfirmDrop(null)}
                                            onDropConfirm={(id) => void write(id, templeApi.drop, 'list.flashDropped')}
                                            onRequestDeletion={(id) => void write(id, templeApi.requestDeletion, 'list.flashDeletion')}
                                            onCancelDeletion={(id) => void write(id, templeApi.cancelDeletion, 'list.flashCancelled')}
                                            onApprove={(id) => void write(id, templeApi.approve, 'list.flashApproved')}
                                            onRestore={(id) => void write(id, templeApi.restoreDeletion, 'list.flashRestored')}/>
                                    </li>
                                ))}
                            </ul>
                        ) : error ? null : (
                            <div className="flex flex-col items-center gap-2 py-10 text-center">
                                <span
                                    className="grid h-12 w-12 place-items-center rounded-full bg-[#F1F5F9] text-[#64748B]">
                                    <BadgeCheck size={22}/>
                                </span>
                                <p className="text-[14px] font-bold text-[#0F172A]">
                                    {isFiltered ? t('list.emptyFilteredTitle') : t('list.emptyTitle')}
                                </p>
                                <p className="max-w-[52ch] text-[12.5px] text-[#64748B]">
                                    {isFiltered ? t('list.emptyFilteredBody') : t('list.emptyBody')}
                                </p>
                                {!isFiltered && canManage && (
                                    <Link to={adminRoutes.templeAdd} className="btn btn-primary mt-2">
                                        <PlusCircle size={17}/> {t('temple.addNew')}
                                    </Link>
                                )}
                            </div>
                        )}

                        {/* ----------------------------------------------------- pagination */}
                        {rows.length > 0 && (
                            <div
                                className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
                                <p className="text-[12px] text-[#64748B]">
                                    {t('list.showing', {from: first, to: last, total})}
                                </p>
                                <div className="flex items-center gap-1">
                                    <button type="button"
                                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-50"
                                            disabled={currentPage === 1}
                                            onClick={() => setPage(currentPage - 1)}>
                                        <ChevronLeft size={14}/> {t('list.back')}
                                    </button>
                                    {pageWindow.map((number) => (
                                        <button key={number} type="button"
                                                aria-current={number === currentPage ? 'page' : undefined}
                                                onClick={() => setPage(number)}
                                                className={`min-h-8 min-w-8 rounded-lg border px-2 text-[12px] font-bold tabular-nums transition ${
                                                    number === currentPage
                                                        ? 'border-sage-600 bg-sage-600 text-white'
                                                        : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                                                }`}>
                                            {number}
                                        </button>
                                    ))}
                                    <button type="button"
                                            className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-50"
                                            disabled={currentPage === pageCount}
                                            onClick={() => setPage(currentPage + 1)}>
                                        {t('list.next')} <ChevronRight size={14}/>
                                    </button>
                                </div>
                            </div>
                        )}
                    </FormCard>
                </div>

                {/* -------------------------------------------- 3. how approval works */}
                <section id="temple-guide" className="card scroll-mt-24 overflow-hidden">
                    <div className="flex items-center gap-2 border-b border-line-soft bg-[#F0F9FF] px-5 py-3">
                        <ShieldCheck size={17} className="flex-none text-status-amber"/>
                        <h2 className="font-temple text-[1.15rem] text-ink">{t('temple.form.howApproval')}</h2>
                    </div>
                    <ol className="m-0 grid list-none gap-2.5 px-4 py-4 sm:grid-cols-3 sm:px-5">
                        {[
                            {step: '1', titleKey: 'list.step1t', bodyKey: 'list.step1b', tone: 'bg-accent-gold'},
                            {step: '2', titleKey: 'list.step2t', bodyKey: 'list.step2b', tone: 'bg-accent-purple'},
                            {step: '3', titleKey: 'list.step3t', bodyKey: 'list.step3b', tone: 'bg-accent-green'},
                        ].map((item) => (
                            <li key={item.step} className="rounded-xl border border-line-soft bg-cream/50 px-3.5 py-3">
                                <span
                                    className={`grid h-7 w-7 place-items-center rounded-full text-[0.82rem] font-bold text-white ${item.tone}`}>
                                    {item.step}
                                </span>
                                <div className="mt-2 text-[1.02rem] font-semibold text-ink">{t(item.titleKey)}</div>
                                <p className="mt-0.5 text-[0.93rem] leading-snug text-muted">{t(item.bodyKey)}</p>
                            </li>
                        ))}
                    </ol>
                </section>

                <div className="flex flex-wrap items-center gap-2 pb-2 text-[0.95rem] text-muted">
                    <Users2 size={16} className="text-muted"/>
                    {t('list.accountsNote')}{' '}
                    {canEdit('manageUserRoles')
                        ? <Link to={adminRoutes.users}
                                className="font-semibold text-ink hover:underline">{t('nav.userManagement')}</Link>
                        : <span className="font-semibold text-ink-soft">{t('list.userMgmtRestricted')}</span>}.
                    {canManage && (
                        <Link to={adminRoutes.templeAdd}
                              className="ml-auto inline-flex items-center gap-1 font-semibold text-ink hover:underline">
                            {t('list.addTemple')} <ArrowRight size={15}/>
                        </Link>
                    )}
                </div>

            </div>
        </AppShell>
    )
}