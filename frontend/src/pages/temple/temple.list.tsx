import {useEffect, useMemo, useState} from 'react'
import {Link} from 'react-router-dom'
import {
    ArrowLeft,
    ArrowRight,
    BadgeCheck,
    Building2,
    CalendarClock,
    Check,
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    Eye,
    IdCard,
    Landmark,
    MapPin,
    Pencil,
    PlusCircle,
    RefreshCw,
    Search,
    ShieldCheck,
    Sparkles,
    Trash2,
    Undo2,
    Users2,
    X,
} from 'lucide-react'
import {AppShell} from '../../layouts/AppShell'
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

/** A small, quiet figure shown in the header band. */
const Stat = ({icon: Icon, label, value, tone}: {
    icon: typeof Landmark
    label: string
    value: number
    tone: string
}) => (
    /* min-w-0 lets the grid item shrink; without it a long Sinhala label forces the column
       wider than the fixed-width row and the last card hangs off the banner. The label also
       wraps rather than overflowing if a translation is longer than the space allows. */
    <div
        className="temple-list-stat">
        <span className={`grid h-8 w-8 flex-none place-items-center rounded-xl ${tone}`}>
            <Icon size={16} strokeWidth={1.9}/>
        </span>
        <div className="min-w-0">
            <div className="font-temple text-[1.6rem] leading-none font-semibold text-sage-900">{value}</div>
            <div
                className="mt-0.5 text-[0.82rem] leading-tight font-medium wrap-break-word text-sky-900/70">{label}</div>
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

            <div className="flex flex-col gap-3.5 py-4 pl-5 pr-4 sm:pl-6 lg:flex-row lg:items-center lg:gap-5">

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
                <dl className="grid shrink-0 grid-cols-3 gap-2 border-t border-line-soft pt-3 lg:w-108 lg:border-0 lg:pt-0">
                    <div className="min-w-0">
                        <dt className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.08em] text-muted uppercase">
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
                        <dt className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.08em] text-muted uppercase">
                            <Users2 size={12}/> {t('list.seats')}
                        </dt>
                        <dd className="mt-1 text-[1rem] font-semibold text-ink">{seats}</dd>
                    </div>
                    <div className="min-w-0">
                        <dt className="flex items-center gap-1.5 text-[0.72rem] font-bold tracking-[0.08em] text-muted uppercase">
                            <CalendarClock size={12}/> {t('list.submitted')}
                        </dt>
                        <dd className="mt-1 text-[1rem] font-semibold text-ink">
                            {prettyDate(record.submittedOn)}
                        </dd>
                    </div>
                </dl>

                {/* ---------------------------------------------------------------- the actions */}
                <div
                    className="flex flex-wrap items-center gap-2 border-t border-line-soft pt-3 lg:w-84 lg:justify-end lg:border-0 lg:pt-0">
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

    /** Reading again is a new attempt, which is what the effect above listens for. */
    const reload = () => setAttempt((current) => current + 1)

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

    return (
        <AppShell footer={<TempleFooterWave/>}>
            <div className="temple-info-scope mx-auto flex max-w-380 flex-col gap-4">

                {/* ---------------------------------------------------------------- header */}
                <header
                    className="temple-list-band">

                    {/* The artwork is clipped by its own layer, not by the header: clipping the
                        header rounded the photo but also cut off the help tooltip that hangs
                        below the "?" button. */}
                    <div aria-hidden="true"
                         className="pointer-events-none absolute inset-0 overflow-hidden rounded-2xl select-none">
                        {/* Stupa panorama, faded into the sky so the counters stay readable on top of it. */}
                        <div
                            className="pointer-events-none absolute inset-y-0 right-0 hidden w-[38%] overflow-hidden select-none lg:block">
                            <img src="/kataragama_stupa.jpg" alt=""
                                 className="h-full w-full object-cover object-right"
                                 style={{
                                     maskImage: 'linear-gradient(to left, black 35%, rgba(0,0,0,0.55) 62%, transparent 92%)',
                                     WebkitMaskImage: 'linear-gradient(to left, black 35%, rgba(0,0,0,0.55) 62%, transparent 92%)',
                                 }}/>
                        </div>

                        {/* Bodhi leaf watermark, same mark as the Family Registry banner. */}
                        <div
                            className="pointer-events-none absolute left-[42%] top-1/2 hidden -translate-y-1/2 text-sky-500 opacity-20 select-none xl:block">
                            <svg className="h-44 w-44" viewBox="0 0 100 100" fill="currentColor">
                                <path
                                    d="M50 8 C62 26 84 45 80 70 C76 88 56 94 50 84 C44 94 24 88 20 70 C16 45 38 26 50 8 Z"
                                    opacity="0.6"/>
                                <path
                                    d="M50 15 L50 80 M50 35 C60 40 70 50 72 60 M50 45 C40 50 30 60 28 60 M50 55 C60 60 68 70 66 75 M50 65 C40 70 32 75 34 78"
                                    stroke="currentColor" strokeWidth="1.5" fill="none" opacity="0.4"/>
                            </svg>
                        </div>
                    </div>

                    <div className="relative flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
                        <div className="min-w-0">
                            <span
                                className="temple-list-eyebrow">
                                <Landmark size={13}/> {t('nav.templeInformation')}
                            </span>
                            <h1 className="mt-3 font-temple text-[2rem] leading-tight font-semibold text-sage-900 sm:text-[2.3rem]">
                                {t('temple.allTemplesHead')}
                            </h1>
                            <p className="mt-1.5 max-w-[58ch] text-[1.05rem] leading-relaxed text-sky-900/80">
                                {role === 'superAdmin' ? t('temple.listIntroPlatform') : t('temple.listIntro')}
                            </p>

                            <div className="mt-4 flex flex-wrap items-center gap-2.5">
                                {canManage ? (
                                    <Link to={adminRoutes.templeAdd}
                                          className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sage-800 px-4 text-[1rem] font-bold text-white shadow-sm transition hover:-translate-y-px hover:bg-sage-700">
                                        <PlusCircle size={17}/> {t('temple.addNew')}
                                    </Link>
                                ) : (
                                    <span
                                        className="temple-list-readonly">
                                        <Eye
                                            size={15}/> {t('list.readOnlyAccess', {level: levelLabel('manageTempleInformation')})}
                                    </span>
                                )}
                                <TempleAddHelp/>
                                <Link to={adminRoutes.dashboard}
                                      className="inline-flex min-h-10 items-center gap-2 rounded-xl px-3 text-[1.02rem] font-semibold text-sky-900/80 transition hover:text-sage-900">
                                    <ArrowLeft size={15}/> {t('nav.dashboard')}
                                </Link>
                            </div>
                        </div>

                        <div className="grid w-full flex-none grid-cols-1 gap-2.5 sm:grid-cols-3 lg:w-md">
                            <Stat icon={Landmark} label={t('temple.temples')} value={counts.all}
                                  tone="bg-accent-gold-50 text-status-amber"/>
                            <Stat icon={BadgeCheck} label={t('list.filterActive')} value={counts.Active}
                                  tone="bg-accent-green-50 text-accent-green"/>
                            <Stat icon={Sparkles} label={t('list.awaitingShort')} value={awaiting}
                                  tone="bg-accent-blue-50 text-accent-blue"/>
                        </div>
                    </div>
                </header>

                {/* Family transfer requests waiting on this temple's decision */}
                <TempleTransfersCard/>

                {flash && (
                    <div role="status"
                         className="flex items-start gap-2.5 rounded-xl border border-emerald-500/30 bg-emerald-50 px-4 py-2.5 text-[1rem] text-emerald-700">
                        <Check size={17} className="mt-0.5 flex-none"/>
                        <span className="flex-1">{t(flash)}</span>
                        <button onClick={() => setFlash(null)} aria-label={t('list.dismiss')}
                                className="rounded p-0.5 text-emerald-700/70 hover:bg-emerald-100 hover:text-emerald-800">
                            <X size={14}/>
                        </button>
                    </div>
                )}

                {/* The read failed - say so plainly and offer the same page again. */}
                {error && (
                    <div role="alert"
                         className="flex flex-wrap items-center gap-2.5 rounded-xl border border-status-rose/30 bg-rose-50 px-4 py-3 text-[1rem] text-rose-800">
                        <CircleAlert size={17} className="mt-0.5 flex-none"/>
                        <span className="flex-1">{error}</span>
                        <button type="button" onClick={reload}
                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-status-rose px-3 text-[0.93rem] font-semibold text-white transition hover:brightness-95">
                            <RefreshCw size={14}/> {t('list.retry')}
                        </button>
                    </div>
                )}

                {/* A write the server refused (403, 409, or the temple moved on) - the list stays. */}
                {actionError && (
                    <div role="alert"
                         className="flex items-start gap-2.5 rounded-xl border border-status-rose/30 bg-rose-50 px-4 py-2.5 text-[1rem] text-rose-800">
                        <CircleAlert size={17} className="mt-0.5 flex-none"/>
                        <span className="flex-1">{actionError}</span>
                        <button onClick={() => setActionError('')} aria-label={t('list.dismiss')}
                                className="rounded p-0.5 text-rose-800/70 hover:bg-rose-100">
                            <X size={14}/>
                        </button>
                    </div>
                )}

                {/* ------------------------------------------------------- toolbar */}
                <div
                    className="rounded-2xl border border-line bg-paper px-4 py-3.5 shadow-[0_2px_10px_-8px_rgba(8,47,73,.4)]">
                    <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
                        <div className="order-2 flex flex-1 flex-wrap gap-1.5 lg:order-1" role="tablist"
                             aria-label={t('common.status')}>
                            {FILTERS.map((item) => {
                                const count = counts[item.key as keyof typeof counts]
                                const active = filter === item.key
                                return (
                                    <button key={item.key} type="button" role="tab" aria-selected={active}
                                            onClick={() => {
                                                setFilter(item.key)
                                                setPage(1)
                                            }}
                                            className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg border px-3 text-[0.95rem] font-semibold transition ${
                                                active
                                                    ? 'border-sage-800 bg-sage-800 text-white shadow-sm'
                                                    : 'border-transparent bg-cream/70 text-ink-soft hover:border-line hover:bg-cream hover:text-ink'
                                            }`}>
                                        {t(item.labelKey)}
                                        <span className={`rounded-md px-1.5 py-0.5 text-[0.72rem] ${
                                            active ? 'bg-white/20 text-white' : 'bg-white text-muted ring-1 ring-line'
                                        }`}>{count}</span>
                                    </button>
                                )
                            })}
                        </div>

                        <div
                            className="order-1 flex min-w-0 shrink-0 items-center gap-2 rounded-xl border border-line bg-cream px-3 py-2 transition lg:order-2 lg:w-78">
                            <Search size={16} className="flex-none text-muted"/>
                            <input
                                className="w-full min-w-0 border-0 bg-transparent text-[1rem] text-ink outline-none"
                                placeholder={t('temple.searchTemples')}
                                value={query}
                                onChange={(event) => {
                                    setQuery(event.target.value)
                                    setPage(1)
                                }} aria-label={t('list.searchAria')}/>
                            {query && (
                                <button onClick={() => {
                                    setQuery('')
                                    setPage(1)
                                }} aria-label={t('list.clearSearch')}
                                        className="flex-none rounded-full p-1 text-muted hover:bg-white hover:text-ink">
                                    <X size={13}/>
                                </button>
                            )}
                        </div>
                    </div>

                    {awaiting > 0 && (
                        <p className="mt-3 flex items-start gap-2 rounded-lg bg-accent-blue-50 px-3 py-2 text-[0.93rem] text-status-blue">
                            <CircleAlert size={15} className="mt-0.5 flex-none"/>
                            <span>
                                {t('list.awaitingBanner', {count: awaiting})}
                            </span>
                        </p>
                    )}
                </div>

                {/* Column labels: the three facts every row carries, named once at the top. */}
                {rows.length > 0 && (
                    <div aria-hidden="true"
                         className="hidden items-center gap-5 px-6 pb-0.5 text-[0.72rem] font-bold tracking-widest text-muted uppercase lg:flex">
                        <span className="min-w-0 flex-1">{t('list.colTemple')}</span>
                        <span className="grid w-80 shrink-0 grid-cols-[1.25fr_0.6fr_1fr] gap-2">
                            <span>{t('list.registrationId')}</span>
                            <span>{t('list.seats')}</span>
                            <span>{t('list.submitted')}</span>
                        </span>
                        <span className="w-70 shrink-0 text-right">{t('list.colActions')}</span>
                    </div>
                )}

                {/* --------------------------------------------------------- register */}

                {loading && !data ? (
                    <div aria-busy="true" aria-live="polite" className="flex flex-col gap-3">
                        <p className="sr-only">{t('list.loading')}</p>
                        {[0, 1, 2].map((key) => (
                            <div key={key}
                                 className="animate-pulse rounded-2xl border border-line bg-paper py-4 pl-5 pr-4">
                                <div className="flex flex-col gap-3.5 lg:flex-row lg:items-center lg:gap-5">
                                    <div className="flex flex-1 items-start gap-3.5">
                                        <span className="h-12 w-12 flex-none rounded-xl bg-cream"/>
                                        <div className="flex-1 space-y-2">
                                            <span className="block h-4 w-2/3 rounded bg-cream"/>
                                            <span className="block h-3 w-1/2 rounded bg-cream/80"/>
                                        </div>
                                    </div>
                                    <div className="grid grid-cols-3 gap-2 lg:w-80">
                                        <span className="h-9 rounded-lg bg-cream/70"/>
                                        <span className="h-9 rounded-lg bg-cream/70"/>
                                        <span className="h-9 rounded-lg bg-cream/70"/>
                                    </div>
                                    <div className="flex gap-2 lg:w-70 lg:justify-end">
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
                    <div className="rounded-2xl border border-dashed border-line bg-paper px-6 py-14 text-center">
                        <BadgeCheck size={30} className="mx-auto text-muted/50"/>
                        <p className="mt-3 text-[1.1rem] font-semibold text-ink">
                            {isFiltered ? t('list.emptyFilteredTitle') : t('list.emptyTitle')}
                        </p>
                        <p className="mt-1 text-[1.02rem] text-muted">
                            {isFiltered ? t('list.emptyFilteredBody') : t('list.emptyBody')}
                        </p>
                        {!isFiltered && canManage && (
                            <Link to={adminRoutes.templeAdd} className="btn btn-primary mt-4">
                                <PlusCircle size={17}/> {t('temple.addNew')}
                            </Link>
                        )}
                    </div>
                )}

                {/* ----------------------------------------------------- pagination */}
                {rows.length > 0 && (
                    <nav
                        className="flex flex-col items-center gap-3 rounded-2xl border border-line bg-paper px-4 py-2.5 sm:flex-row sm:justify-between"
                        aria-label={t('list.pagesAria')}>
                        <p className="text-[0.9rem] text-ink-soft">
                            {t('list.showing', {from: first, to: last, total})}
                        </p>
                        <div className="flex items-center gap-1.5">
                            <button type="button"
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-[0.93rem] font-semibold text-ink-soft transition hover:border-sage-300 disabled:opacity-40"
                                    disabled={currentPage === 1}
                                    onClick={() => setPage(currentPage - 1)}>
                                <ChevronLeft size={15}/> {t('list.back')}
                            </button>
                            {pageWindow.map((number) => (
                                <button key={number} type="button"
                                        aria-current={number === currentPage ? 'page' : undefined}
                                        onClick={() => setPage(number)}
                                        className={`grid h-9 min-w-9 place-items-center rounded-lg border text-[0.95rem] font-semibold transition ${
                                            number === currentPage
                                                ? 'border-sage-800 bg-sage-800 text-white'
                                                : 'border-line bg-white text-ink-soft hover:border-sage-300 hover:bg-sage-50'
                                        }`}>
                                    {number}
                                </button>
                            ))}
                            <button type="button"
                                    className="inline-flex min-h-9 items-center gap-1 rounded-lg border border-line bg-white px-2.5 text-[0.93rem] font-semibold text-ink-soft transition hover:border-sage-300 disabled:opacity-40"
                                    disabled={currentPage === pageCount}
                                    onClick={() => setPage(currentPage + 1)}>
                                {t('list.next')} <ChevronRight size={15}/>
                            </button>
                        </div>
                    </nav>
                )}

                {/* -------------------------------------------- how approval works */}
                <section className="rounded-2xl border border-line bg-paper">
                    <div className="flex items-center gap-2 border-b border-line-soft px-5 py-3">
                        <ShieldCheck size={17} className="flex-none text-status-amber"/>
                        <h2 className="font-temple text-[1.15rem] text-ink">{t('temple.form.howApproval')}</h2>
                    </div>
                    <ol className="m-0 grid list-none gap-2.5 px-4 py-4 sm:grid-cols-3 sm:px-5">
                        {[
                            {
                                step: '1',
                                titleKey: 'list.step1t',
                                bodyKey: 'list.step1b',
                                tone: 'bg-accent-gold'
                            },
                            {
                                step: '2',
                                titleKey: 'list.step2t',
                                bodyKey: 'list.step2b',
                                tone: 'bg-accent-purple'
                            },
                            {
                                step: '3',
                                titleKey: 'list.step3t',
                                bodyKey: 'list.step3b',
                                tone: 'bg-accent-green'
                            },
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