/*
 * Temple Admin approvals - the Super Administrator's queue for the public registration form.
 *
 * Anybody can fill in the Temple Admin registration form, so the account it creates is not usable on
 * its own: it waits as `pending` until Quick Solutions (PVT) Ltd. approves it. This page is that gate -
 * approve (the account can sign in), reject (with the reason the person will be told), or reopen a
 * decision that has to be taken back.
 *
 * It reads GET /api/temple-admin-requests, so the screen is the queue itself and every decision is a
 * write on the account. The temple-record reviews (approving a temple, removal requests) stay where
 * they were: on the temple register.
 *
 * The page wears the same clothes as the Add User form (components/temple/FormPageKit.tsx): the blue
 * banner, the journey strip, one card per job. The queue is the list; opening a request shows the
 * approval form itself - every detail the person gave, read back in numbered sections, with the
 * decision at the bottom of it. Both the list and the form are on this one route, so a decision can
 * be taken without losing the queue behind it.
 */

import {Fragment, useCallback, useEffect, useMemo, useRef, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {
    BadgeCheck,
    ChevronLeft,
    ChevronRight,
    CircleAlert,
    CircleCheck,
    Clock3,
    Eye,
    Hourglass,
    MailCheck,
    MailWarning,
    RefreshCw,
    RotateCcw,
    Search,
    ShieldX,
    UserRound,
    UserRoundX,
    X,
} from 'lucide-react'
import {ApiRequestError} from '../../../services/authApi'
import {
    approvalApi,
    type ApprovalCounts,
    type ApprovalStatus,
    type TempleAdminRequest,
} from '../../../services/registrationApprovalApi'
import {dropSharedReads} from '../../../services/fetchShared'
import {prettyDate} from '../../../data/templeStatus'
import {usePermissions} from '../../../hooks/usePermissions'
import {AccessDenied} from '../../../routes/guards'
import {AppShell} from '../../../layouts/AppShell'
import {adminRoutes} from '../../../routes/adminRoutes'
import {
    AuditFootnote,
    FormAlert,
    FormCard,
    FormSection,
    PageHero,
    type RailStep,
    ReadOnlyFact,
    StepRail,
} from '../../../components/temple/FormPageKit'

/** The stages of the approval process, in the order they happen. */
type Tab = 'pending' | 'active' | 'rejected' | 'all'

const TABS: { key: Tab; labelKey: string }[] = [
    {key: 'pending', labelKey: 'reg.tabPending'},
    {key: 'active', labelKey: 'reg.tabApproved'},
    {key: 'rejected', labelKey: 'reg.tabRejected'},
    {key: 'all', labelKey: 'reg.tabAll'},
]

const PER_PAGE = 10
const PAGES_SHOWN = 5

const NO_COUNTS: ApprovalCounts = {all: 0, pending: 0, active: 0, rejected: 0, suspended: 0}

/** The status pill's colour story: waiting / in / out. */
const TONE: Record<ApprovalStatus, string> = {
    pending: 'border-accent-blue/30 bg-accent-blue-50 text-status-blue',
    active: 'border-accent-green/30 bg-accent-green-50 text-accent-green',
    rejected: 'border-status-rose/30 bg-rose-50 text-status-rose',
    suspended: 'border-accent-gold/40 bg-accent-gold-50 text-status-amber',
}

/** One page of the queue, kept with the question that produced it. */
type Answer = {
    requests: TempleAdminRequest[]
    counts: ApprovalCounts
    total: number
    pages: number
    error: string
}

const daysSince = (iso: string | null): number | null => {
    if (!iso) return null
    const then = new Date(iso)
    if (Number.isNaN(then.getTime())) return null
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    then.setHours(0, 0, 0, 0)
    return Math.max(Math.round((today.getTime() - then.getTime()) / 86_400_000), 0)
}

const day = (iso: string | null, language?: string): string =>
    iso ? prettyDate(iso.slice(0, 10), language) : '-'

const fullName = (row: TempleAdminRequest): string =>
    `${row.firstName} ${row.lastName}`.trim() || row.email

const post = (row: TempleAdminRequest, noneLabel: string): string =>
    row.designation === 'Other' && row.designationOther
        ? row.designationOther
        : row.designation || noneLabel

const StatusBadge = ({status}: { status: ApprovalStatus }) => {
    const {t} = useTranslation()
    return (
        <span
            className={`inline-flex items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.82rem] font-semibold whitespace-nowrap ${TONE[status]}`}>
            <span className="h-1.5 w-1.5 rounded-full bg-current"/>
            {t(`reg.status.${status}`)}
        </span>
    )
}

const Figure = ({
                    icon,
                    label,
                    value,
                    tone,
                    hint,
                }: {
    icon: React.ReactNode
    label: string
    value: number
    tone: string
    hint?: string
}) => (
    <div className="card flex items-center gap-3 px-3.5 py-3 border border-[#E2E8F0] bg-white shadow-xs">
        <span className={`grid h-10 w-10 flex-none place-items-center rounded-xl ${tone}`}>{icon}</span>
        <div className="min-w-0">
            <p className="text-[10.5px] font-bold tracking-[0.08em] text-[#64748B] uppercase">{label}</p>
            <p className="text-[1.35rem] leading-tight font-bold text-[#0F172A] tabular-nums">{value}</p>
            {hint && <p className="mt-0.5 text-[10.5px] leading-tight text-[#64748B]">{hint}</p>}
        </div>
    </div>
)

/**
 * The decision note. It opens inside the decision section of the form, so the office can still read
 * the registration above it while writing, and it refuses an empty reason (the server wants one too).
 */
const RejectPanel = ({
                         name,
                         busy,
                         onSend,
                         onCancel,
                     }: {
    name: string
    busy: boolean
    onSend: (note: string) => void
    onCancel: () => void
}) => {
    const {t} = useTranslation()
    const [note, setNote] = useState('')
    const [error, setError] = useState('')
    const box = useRef<HTMLTextAreaElement>(null)

    useEffect(() => {
        box.current?.focus()
    }, [])

    const send = () => {
        if (note.trim().length < 4) {
            setError(t('reg.noteRequired'))
            return
        }
        setError('')
        onSend(note.trim())
    }

    return (
        <div className="rounded-xl border border-rose-200 bg-rose-50/60 p-3.5">
            <p className="text-[13px] font-bold text-[#0F172A]">{t('reg.noteFor', {name})}</p>
            <label htmlFor="reg-note" className="form-label mt-2">
                {t('reg.noteLabel')} <span className="text-rose-600">*</span>
            </label>
            <textarea
                id="reg-note"
                ref={box}
                rows={3}
                value={note}
                onChange={(event) => {
                    setNote(event.target.value)
                    /* The warning is about the state of the box, so it goes the moment it is answered. */
                    if (event.target.value.trim().length >= 4) setError('')
                }}
                placeholder={t('reg.notePlaceholder')}
                className="form-input resize-y"/>
            {error && (
                <p role="alert" className="mt-1 flex items-center gap-1.5 text-[12px] font-semibold text-rose-600">
                    <CircleAlert size={13}/> {error}
                </p>
            )}
            <div className="mt-2.5 flex flex-wrap items-center gap-2">
                <button
                    type="button"
                    onClick={send}
                    disabled={busy}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl bg-[#991B1B] px-4 text-[12.5px] font-bold text-white transition hover:brightness-110 disabled:cursor-wait disabled:opacity-60">
                    {busy ? <RefreshCw size={14} className="animate-spin"/> : <UserRoundX size={14}/>}
                    {busy ? t('reg.working') : t('reg.rejectIt')}
                </button>
                <button
                    type="button"
                    onClick={onCancel}
                    disabled={busy}
                    className="inline-flex min-h-9 items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-4 text-[12.5px] font-semibold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-60">
                    <X size={14}/> {t('reg.cancel')}
                </button>
            </div>
        </div>
    )
}

/* ------------------------------------------------------------------ the form */

/**
 * The approval form for one registration: what the person wrote, read back in numbered sections,
 * then the decision. It is a detail view, not a row, because a decision about a person should be
 * taken with the whole application in front of you.
 */
const RequestForm = ({
                         row,
                         busy,
                         onBack,
                         onApprove,
                         onReject,
                         onReopen,
                     }: {
    row: TempleAdminRequest
    busy: boolean
    onBack: () => void
    onApprove: () => void
    onReject: (note: string) => void
    onReopen: () => void
}) => {
    const {t, i18n} = useTranslation()
    const [rejecting, setRejecting] = useState(false)
    const name = fullName(row)
    const waiting = daysSince(row.createdAt)
    const decided = row.status !== 'pending'

    const steps: RailStep[] = [
        {id: 'req-applicant', label: t('reg.form.stepApplicant'), icon: 'person', tone: 'sky', done: true},
        {
            id: 'req-registration',
            label: t('reg.form.stepRegistration'),
            icon: 'how_to_reg',
            tone: 'emerald',
            done: Boolean(row.emailVerified),
        },
        {id: 'req-review', label: t('reg.form.stepReview'), icon: 'fact_check', tone: 'amber', done: decided},
        {
            id: 'req-decision',
            label: t('reg.form.stepDecision'),
            icon: 'gavel',
            tone: 'indigo',
            done: row.status === 'active',
        },
    ]

    return (
        <div className="flex flex-col gap-4">
            <StepRail
                steps={steps}
                completionLabel={t('reg.railProgress')}
                sectionsLabel={t('formPage.sectionsComplete', {
                    done: steps.filter((step) => step.done).length,
                    total: steps.length,
                })}
            />

            <FormCard
                icon="how_to_reg"
                badge={t('reg.eyebrow')}
                formId={t('reg.form.formId', {id: row.id.slice(0, 8).toUpperCase()})}
                heading={t('reg.form.heading')}
                description={t('reg.form.description')}
                side={
                    <div className="flex flex-wrap items-center gap-2">
                        <StatusBadge status={row.status}/>
                        <button type="button" onClick={onBack}
                                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC]">
                            <ChevronLeft size={14}/> {t('reg.form.backToQueue')}
                        </button>
                    </div>
                }>

                {/* ------------------------------------------------------ 1. who applied */}
                <FormSection id="req-applicant" step={1} tone="sky" icon="person"
                             title={t('reg.form.applicantTitle')} seal={t('reg.form.readOnly')}>
                    <ReadOnlyFact label={t('reg.form.firstName')} value={row.firstName} icon="badge"/>
                    <ReadOnlyFact label={t('reg.form.lastName')} value={row.lastName} icon="badge"/>
                    <ReadOnlyFact label={t('reg.form.email')} value={
                                                                   <span className="flex flex-wrap items-center gap-2">
                            <span className="break-all">{row.email}</span>
                                                                      {row.emailVerified ? (
                                                                          <span
                                                                              className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-bold text-emerald-700">
                                    <MailCheck size={11}/> {t('reg.emailConfirmed')}
                                </span>
                                                                      ) : (
                                                                          <span
                                                                              className="inline-flex items-center gap-1 rounded-full bg-amber-50 px-2 py-0.5 text-[11px] font-bold text-amber-700">
                                    <MailWarning size={11}/> {t('reg.emailNotConfirmed')}
                                </span>
                                                                      )}
                        </span>
                                                              } icon="mail"/>
                    <ReadOnlyFact label={t('reg.form.phone')} value={row.phone} icon="call"/>
                    <ReadOnlyFact label={t('reg.form.post')}
                                  value={post(row, t('reg.designationNone'))} icon="workspaces"/>
                    <ReadOnlyFact label={t('reg.form.status')} value={<StatusBadge status={row.status}/>}
                                  icon="verified_user"/>
                </FormSection>

                {/* ------------------------------------------------- 2. how they registered */}
                <FormSection id="req-registration" step={2} tone="emerald" icon="how_to_reg"
                             title={t('reg.form.registrationTitle')} seal={t('reg.form.readOnly')}>
                    <ReadOnlyFact label={t('reg.form.registeredOn')}
                                  value={day(row.createdAt, i18n.language)} icon="event"/>
                    <ReadOnlyFact label={t('reg.form.waiting')}
                                  value={waiting === null
                                      ? '-'
                                      : waiting === 0
                                          ? t('reg.waitingToday')
                                          : t('reg.waitingDays', {count: waiting})}
                                  icon="hourglass"/>
                    <ReadOnlyFact label={t('reg.form.emailState')}
                                  value={row.emailVerified ? t('reg.emailConfirmed') : t('reg.emailNotConfirmed')}
                                  icon="mark_email_read"/>
                    <ReadOnlyFact label={t('reg.form.accountState')}
                                  value={t(`reg.status.${row.status}`)} icon="toggle_on"/>
                </FormSection>

                {/* ------------------------------------------------ 3. what the office said */}
                <FormSection id="req-review" step={3} tone="amber" icon="fact_check"
                             title={t('reg.form.reviewTitle')} seal={t('reg.form.readOnly')}>
                    <ReadOnlyFact label={t('reg.form.reviewedOn')}
                                  value={day(row.reviewedAt, i18n.language)} icon="rate_review"/>
                    <ReadOnlyFact label={t('reg.form.approvedOn')}
                                  value={day(row.approvedAt, i18n.language)} icon="event_available"/>
                    <ReadOnlyFact label={t('reg.form.approvedBy')}
                                  value={row.approvedByName
                                      || (decided ? t('reg.form.officeAccount') : t('reg.form.notDecided'))}
                                  icon="support_agent"/>
                    <div className="sm:col-span-2">
                        <ReadOnlyFact label={t('reg.form.officeNote')}
                                      value={row.reviewNote
                                          ? row.reviewNote
                                          : t('reg.form.noNote')} icon="sticky_note_2"/>
                    </div>
                </FormSection>

                {/* ------------------------------------------------------- 4. the decision */}
                <FormSection id="req-decision" step={4} tone="indigo" icon="gavel"
                             title={t('reg.form.decisionTitle')} seal={t('reg.form.yourCall')}>
                    <div className="sm:col-span-2 flex flex-col gap-3">
                        <p className="text-[12.5px] leading-relaxed text-[#64748B]">
                            {row.status === 'pending'
                                ? t('reg.form.decisionHintPending')
                                : t('reg.form.decisionHintDecided')}
                        </p>

                        <div className="flex flex-wrap items-center gap-2">
                            {row.status === 'pending' && (
                                <>
                                    <button type="button" onClick={onApprove} disabled={busy}
                                            className="inline-flex min-h-10 items-center gap-2 rounded-xl bg-sage-600 px-4 text-[12.5px] font-bold text-white shadow-md shadow-sky-600/25 transition-all hover:bg-sage-700 disabled:cursor-wait disabled:opacity-60">
                                        {busy ? <RefreshCw size={15} className="animate-spin"/> :
                                            <BadgeCheck size={15}/>}
                                        {t('reg.approve')}
                                    </button>
                                    <button type="button"
                                            onClick={() => setRejecting((open) => !open)}
                                            disabled={busy}
                                            className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-rose-200 bg-white px-4 text-[12.5px] font-bold text-[#991B1B] transition hover:bg-rose-50 disabled:opacity-60">
                                        <UserRoundX size={15}/> {t('reg.reject')}
                                    </button>
                                </>
                            )}
                            {(row.status === 'rejected' || row.status === 'suspended') && (
                                <button type="button" onClick={onReopen} disabled={busy}
                                        className="inline-flex min-h-10 items-center gap-2 rounded-xl border border-[#E2E8F0] bg-white px-4 text-[12.5px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:cursor-wait disabled:opacity-60">
                                    {busy ? <RefreshCw size={15} className="animate-spin"/> :
                                        <RotateCcw size={15}/>}
                                    {t('reg.reopen')}
                                </button>
                            )}
                            {row.status === 'active' && (
                                <span
                                    className="inline-flex items-center gap-1.5 rounded-xl bg-emerald-50 px-3 py-2 text-[12.5px] font-bold text-emerald-700">
                                    <CircleCheck size={15}/> {t('reg.form.alreadyActive')}
                                </span>
                            )}
                        </div>

                        {rejecting && row.status === 'pending' && (
                            <RejectPanel
                                name={name}
                                busy={busy}
                                onCancel={() => setRejecting(false)}
                                onSend={(note) => {
                                    onReject(note)
                                    setRejecting(false)
                                }}/>
                        )}
                    </div>
                </FormSection>
            </FormCard>

            <AuditFootnote note={t('reg.form.auditNote')} badge={t('users.addPage.auditTrail')}/>
        </div>
    )
}

/* ------------------------------------------------------------------- the page */

export const TempleRegistrationsPage = () => {
    const {t, i18n} = useTranslation()

    /*
     * The route is already behind the Super Administrator guard, but the screen asks again: a deep
     * link is not the same as the menu, and the answer from /permissions is what decides who reads
     * the queue. The API refuses anybody else anyway; this covers someone typing the address by hand.
     */
    const {role} = usePermissions()
    const isSuperAdmin = role === 'superAdmin'

    const [tab, setTab] = useState<Tab>('pending')
    const [search, setSearch] = useState('')
    const [appliedSearch, setAppliedSearch] = useState('')
    const [page, setPage] = useState(1)

    const [attempt, setAttempt] = useState(0)
    const [result, setResult] = useState<{ key: string; data: Answer | null } | null>(null)
    const [flash, setFlash] = useState('')
    const [rowError, setRowError] = useState('')

    /** The registration whose form is open, by id - the row itself comes from the loaded page. */
    const [openId, setOpenId] = useState<string | null>(null)

    /** One write at a time, remembering which row it belongs to. */
    const [busy, setBusy] = useState<string | null>(null)
    /** The row whose rejection note is open in the list. */
    const [rejecting, setRejecting] = useState<string | null>(null)

    const requestKey = `${tab}|${page}|${appliedSearch}|${attempt}`

    useEffect(() => {
        let live = true
        if (!isSuperAdmin) return () => {
            live = false
        }

        void approvalApi
            .list({status: tab === 'all' ? undefined : tab, search: appliedSearch || undefined, page, limit: PER_PAGE})
            .then((answer) => {
                if (!live) return
                setResult({
                    key: requestKey,
                    data: {
                        requests: answer.requests,
                        counts: answer.counts,
                        total: answer.total,
                        pages: answer.pages,
                        error: '',
                    },
                })
            })
            .catch((error: unknown) => {
                if (!live) return
                setResult({
                    key: requestKey,
                    data: {
                        requests: [],
                        counts: NO_COUNTS,
                        total: 0,
                        pages: 1,
                        error:
                            error instanceof ApiRequestError && error.status === 0
                                ? t('reg.errOffline')
                                : t('reg.errLoad'),
                    },
                })
            })

        return () => {
            live = false
        }
    }, [requestKey, tab, page, appliedSearch, attempt, t, isSuperAdmin])

    /* While the answer in hand belongs to another question, the queue is still loading. */
    const current = result?.key === requestKey ? result.data : null
    const loading = current === null
    const requests = useMemo(() => current?.requests ?? [], [current])
    const counts = current?.counts ?? NO_COUNTS
    const total = current?.total ?? 0
    const pages = current?.pages ?? 1
    const loadError = current?.error ?? ''

    /* The open form reads from the loaded page, so a decision's refresh updates it in place. */
    const opened = openId ? requests.find((row) => row.id === openId) ?? null : null
    /* If a decision moved the row out of this tab, the id stops matching - the form closes itself. */
    const staleOpen = openId !== null && !loading && opened === null && requests.length > 0

    /* The shared read cache would hand back what is already on screen; a refresh must ask again. */
    const reload = useCallback(() => {
        dropSharedReads()
        setAttempt((value) => value + 1)
    }, [])

    /** Every decision ends the same way: write, say what happened, re-read the queue. */
    const decide = async (id: string, action: () => Promise<{ message?: string }>, doneKey: string) => {
        if (busy) return
        setRowError('')
        setFlash('')
        setBusy(id)
        try {
            const answer = await action()
            setFlash(answer?.message || t(doneKey))
            setRejecting(null)
            reload()
        } catch (error) {
            setRowError(
                error instanceof ApiRequestError && error.status === 0
                    ? t('reg.errOffline')
                    : error instanceof Error && error.message
                        ? error.message
                        : t('reg.errAction'),
            )
        } finally {
            setBusy(null)
        }
    }

    const oldest = useMemo(() => {
        const dates = requests
            .filter((row) => row.status === 'pending')
            .map((row) => row.createdAt)
            .filter(Boolean)
            .sort()
        return daysSince(dates[0] ?? null)
    }, [requests])

    const first = total ? (page - 1) * PER_PAGE + 1 : 0
    const last = Math.min(page * PER_PAGE, total)

    const pageWindow = useMemo(() => {
        const half = Math.floor(PAGES_SHOWN / 2)
        const start = Math.max(1, Math.min(page - half, pages - PAGES_SHOWN + 1))
        const end = Math.min(pages, start + PAGES_SHOWN - 1)
        return Array.from({length: Math.max(end - start + 1, 1)}, (_, index) => start + index)
    }, [page, pages])

    const submitSearch = (event: React.FormEvent) => {
        event.preventDefault()
        setPage(1)
        setAppliedSearch(search.trim())
    }

    if (!isSuperAdmin) {
        return (
            <AppShell>
                <AccessDenied permission="manageRegistrationStatus"/>
            </AppShell>
        )
    }

    /* The four stages of the process, with a tick where the queue has got past them. */
    const railSteps: RailStep[] = [
        {
            id: 'reg-counters', label: t('reg.railRegistered'), icon: 'app_registration', tone: 'sky',
            done: counts.all > 0
        },
        {
            id: 'reg-counters', label: t('reg.railReview'), icon: 'fact_check', tone: 'amber',
            done: counts.all - counts.pending > 0
        },
        {
            id: 'reg-queue', label: t('reg.railDecision'), icon: 'gavel', tone: 'indigo',
            done: counts.active + counts.rejected > 0
        },
        {
            id: 'reg-queue', label: t('reg.railActive'), icon: 'verified_user', tone: 'emerald',
            done: counts.active > 0
        },
    ]

    return (
        <AppShell>
            <div className="temple-portal temple-info-scope flex w-full flex-col gap-6">

                <PageHero
                    backTo={adminRoutes.dashboard}
                    backLabel={t('reg.form.backToDashboard')}
                    badges={[
                        {label: t('reg.eyebrow')},
                        {label: t('reg.pendingBadge', {count: counts.pending}), tone: 'amber'},
                    ]}
                    lead={t('reg.eyebrow')}
                    title={t('reg.title')}
                    meta={t('reg.heroMeta', {count: counts.all})}
                    tagline={t('reg.lead')}
                    verse={{line1: t('common.heroBlessingLine1'), line2: t('common.heroBlessingLine2')}}
                />

                {opened ? (
                    <RequestForm
                        row={opened}
                        busy={busy === opened.id}
                        onBack={() => {
                            setOpenId(null)
                            setRejecting(null)
                        }}
                        onApprove={() => decide(opened.id, () => approvalApi.approve(opened.id), 'reg.doneApproved')}
                        onReject={(note) => decide(opened.id, () => approvalApi.reject(opened.id, note), 'reg.doneRejected')}
                        onReopen={() => decide(opened.id, () => approvalApi.reopen(opened.id), 'reg.doneReopened')}
                    />
                ) : (
                    <>
                        {staleOpen && (
                            <FormAlert tone="info" icon="info" title={t('reg.form.movedNotice')}>
                                <button type="button" onClick={() => setOpenId(null)}
                                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-sage-600 px-3 py-1.5 text-[12.5px] font-bold text-white transition hover:bg-sage-700">
                                    {t('reg.form.backToQueue')}
                                </button>
                            </FormAlert>
                        )}

                        <StepRail
                            steps={railSteps}
                            completionLabel={t('reg.railProgress')}
                            sectionsLabel={t('reg.railSummary', {
                                pending: counts.pending,
                                decided: counts.active + counts.rejected,
                            })}
                        />

                        {flash && (
                            <FormAlert tone="success" icon="check_circle" onClose={() => setFlash('')}
                                       closeLabel={t('reg.dismiss')}>
                                {flash}
                            </FormAlert>
                        )}

                        {(loadError || rowError) && (
                            <FormAlert tone="error" icon="error" title={loadError || rowError}>
                                <button type="button" onClick={reload}
                                        className="mt-2 inline-flex items-center gap-1.5 rounded-lg bg-[#991B1B] px-3 py-1.5 text-[12.5px] font-bold text-white transition hover:brightness-110">
                                    <RefreshCw size={14}/> {t('reg.retry')}
                                </button>
                            </FormAlert>
                        )}

                        {/* ------------------------------------------------ 1. the desk, at a glance */}
                        <section id="reg-counters" className="scroll-mt-24">
                            <div className="grid gap-2.5 sm:grid-cols-2 xl:grid-cols-4">
                                <Figure icon={<Hourglass size={18}/>} label={t('reg.figurePending')}
                                        value={counts.pending}
                                        tone="bg-accent-blue-50 text-accent-blue"
                                        hint={oldest === null
                                            ? undefined
                                            : t('reg.oldestWaiting', {count: oldest})}/>
                                <Figure icon={<BadgeCheck size={18}/>} label={t('reg.figureApproved')}
                                        value={counts.active}
                                        tone="bg-accent-green-50 text-accent-green"
                                        hint={t('reg.approvedHint')}/>
                                <Figure icon={<ShieldX size={18}/>} label={t('reg.figureRejected')}
                                        value={counts.rejected}
                                        tone="bg-rose-50 text-status-rose"
                                        hint={t('reg.rejectedHint')}/>
                                <Figure icon={<UserRoundX size={18}/>} label={t('reg.figureSuspended')}
                                        value={counts.suspended}
                                        tone="bg-accent-gold-50 text-status-amber"/>
                            </div>
                        </section>

                        {/* -------------------------------------------------------- 2. the queue */}
                        <div id="reg-queue" className="scroll-mt-24">
                            <FormCard
                                icon="inbox"
                                badge={t('reg.queueBadge')}
                                heading={t('reg.queueHeading')}
                                description={t('reg.queueDescription')}
                                side={
                                    <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                                        <span
                                            className="px-2.5 py-1 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-sky-300 whitespace-nowrap">
                                            {t('reg.queueCount', {total})}
                                        </span>
                                        <button type="button" onClick={reload} disabled={loading}
                                                className="inline-flex items-center gap-1.5 rounded-xl border border-[#E2E8F0] bg-white px-3 py-1.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-60">
                                            <RefreshCw size={13} className={loading ? 'animate-spin' : ''}/>
                                            {t('reg.refresh')}
                                        </button>
                                    </div>
                                }>

                                {/* ---------- tabs + search */}
                                <div
                                    className="flex flex-col gap-3 pb-1 sm:flex-row sm:items-center sm:justify-between">
                                    <div className="flex flex-wrap items-center gap-1" role="tablist"
                                         aria-label={t('reg.tabsAria')}>
                                        {TABS.map((item) => {
                                            const selected = item.key === tab
                                            const badge = counts[item.key]
                                            return (
                                                <button
                                                    key={item.key}
                                                    type="button"
                                                    role="tab"
                                                    aria-selected={selected}
                                                    onClick={() => {
                                                        setTab(item.key)
                                                        setPage(1)
                                                        setRejecting(null)
                                                        setOpenId(null)
                                                    }}
                                                    className={`inline-flex min-h-9 items-center gap-1.5 rounded-lg px-2.5 text-[12.5px] font-bold whitespace-nowrap transition ${
                                                        selected
                                                            ? 'bg-sage-600 text-white shadow-sm shadow-sky-600/25'
                                                            : 'text-[#334155] hover:bg-sky-50 hover:text-sky-800'
                                                    }`}>
                                                    {t(item.labelKey)}
                                                    <span className={`rounded-full px-1.5 text-[11px] tabular-nums ${
                                                        selected ? 'bg-white/25 text-white' : 'bg-[#F1F5F9] text-[#64748B]'
                                                    }`}>{badge}</span>
                                                </button>
                                            )
                                        })}
                                    </div>

                                    <form onSubmit={submitSearch} className="flex items-center gap-2">
                                        <div className="relative">
                                            <Search size={15}
                                                    className="pointer-events-none absolute top-1/2 left-2.5 -translate-y-1/2 text-[#64748B]"/>
                                            <input
                                                type="search"
                                                value={search}
                                                onChange={(event) => setSearch(event.target.value)}
                                                placeholder={t('reg.searchPlaceholder')}
                                                aria-label={t('reg.searchAria')}
                                                className="min-h-9 w-full rounded-lg border-[1.5px] border-[#E2E8F0] bg-white pr-2.5 pl-8 text-[13px] text-[#0F172A] outline-none focus:border-sky-500 focus:ring-2 focus:ring-sky-500/20 sm:w-56"/>
                                        </div>
                                        <button type="submit"
                                                className="inline-flex min-h-9 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-[#F8FAFC] px-3 text-[12.5px] font-bold text-[#334155] transition hover:bg-[#F1F5F9]">
                                            {t('reg.search')}
                                        </button>
                                    </form>
                                </div>

                                {loading && requests.length === 0 ? (
                                    <div className="flex flex-col gap-2" aria-busy="true">
                                        <div className="h-12 animate-pulse rounded-lg bg-[#F1F5F9]"/>
                                        <div className="h-12 animate-pulse rounded-lg bg-[#F1F5F9]"/>
                                        <div className="h-12 animate-pulse rounded-lg bg-[#F1F5F9]"/>
                                    </div>
                                ) : requests.length === 0 ? (
                                    <div className="flex flex-col items-center gap-2 py-10 text-center">
                                        <span
                                            className="grid h-12 w-12 place-items-center rounded-full bg-[#F1F5F9] text-[#64748B]">
                                            <BadgeCheck size={22}/>
                                        </span>
                                        <p className="text-[14px] font-bold text-[#0F172A]">{t('reg.emptyTitle')}</p>
                                        <p className="max-w-[52ch] text-[12.5px] text-[#64748B]">{t('reg.emptyBody')}</p>
                                    </div>
                                ) : (
                                    <div className="table-wrap">
                                        <table className="tbl min-w-4xl">
                                            <thead>
                                            <tr>
                                                <th scope="col">{t('reg.colApplicant')}</th>
                                                <th scope="col">{t('reg.colDesignation')}</th>
                                                <th scope="col">{t('reg.colRegistered')}</th>
                                                <th scope="col"
                                                    className="sticky right-0 z-10 border-l border-[#E2E8F0] bg-[#F8FAFC] text-right">
                                                    {t('reg.colDecision')}
                                                </th>
                                            </tr>
                                            </thead>
                                            <tbody>
                                            {requests.map((row) => {
                                                const name = fullName(row)
                                                const waiting = daysSince(row.createdAt)
                                                const isBusy = busy === row.id

                                                return (
                                                    <Fragment key={row.id}>
                                                        <tr className={`group${isBusy ? ' opacity-70' : ''}`}>
                                                            {/* --- who registered */}
                                                            <td>
                                                                <div className="flex items-start gap-2.5">
                                                                    <span
                                                                        className="mt-0.5 grid h-8 w-8 flex-none place-items-center rounded-full bg-accent-blue-50 text-accent-blue">
                                                                        <UserRound size={15}/>
                                                                    </span>
                                                                    <div className="min-w-0">
                                                                        <button type="button"
                                                                                onClick={() => setOpenId(row.id)}
                                                                                className="text-left text-[12.5px] font-bold whitespace-nowrap text-[#0F172A] underline-offset-2 transition hover:text-sage-600 hover:underline">
                                                                            {name}
                                                                        </button>
                                                                        <p className="text-[11.5px] break-all text-[#64748B]">{row.email}</p>
                                                                        <p className="text-[11.5px] whitespace-nowrap text-[#64748B]">{row.phone}</p>
                                                                    </div>
                                                                </div>
                                                            </td>

                                                            {/* --- status and their post */}
                                                            <td>
                                                                <StatusBadge status={row.status}/>
                                                                <p className="mt-1 text-[12.5px] font-semibold text-[#0F172A]">
                                                                    {post(row, t('reg.designationNone'))}
                                                                </p>
                                                                {row.reviewNote && (
                                                                    <p className="mt-1 max-w-[42ch] text-[11.5px] leading-snug text-[#991B1B]">
                                                                        <span
                                                                            className="font-bold">{t('reg.notePrefix')}</span> {row.reviewNote}
                                                                    </p>
                                                                )}
                                                            </td>

                                                            {/* --- when, and whether the email is confirmed */}
                                                            <td>
                                                                <p className="text-[12.5px] whitespace-nowrap text-[#0F172A]">{day(row.createdAt, i18n.language)}</p>
                                                                {waiting !== null && row.status === 'pending' && (
                                                                    <p className="mt-0.5 flex items-center gap-1 text-[11.5px] whitespace-nowrap text-[#64748B]">
                                                                        <Clock3 size={12}/>{' '}
                                                                        {waiting === 0 ? t('reg.waitingToday') : t('reg.waitingDays', {count: waiting})}
                                                                    </p>
                                                                )}
                                                                <p className={`mt-1 flex items-center gap-1 text-[11.5px] whitespace-nowrap ${
                                                                    row.emailVerified ? 'text-accent-green' : 'text-status-amber'
                                                                }`}>
                                                                    {row.emailVerified ? <MailCheck size={12}/> :
                                                                        <MailWarning size={12}/>}
                                                                    {row.emailVerified ? t('reg.emailConfirmed') : t('reg.emailNotConfirmed')}
                                                                </p>
                                                                {row.approvedAt && (
                                                                    <p className="mt-1 text-[11.5px] whitespace-nowrap text-[#64748B]">
                                                                        {t('reg.approvedOn', {date: day(row.approvedAt, i18n.language)})}
                                                                    </p>
                                                                )}
                                                            </td>

                                                            {/* --- the decision (pinned, so it stays in view while the table scrolls) */}
                                                            <td className="sticky right-0 z-10 border-l border-[#E2E8F0] bg-white transition-colors group-hover:bg-[#F8FAFC]">
                                                                <div
                                                                    className="flex flex-nowrap items-center justify-end gap-1.5 whitespace-nowrap">
                                                                    <button
                                                                        type="button"
                                                                        onClick={() => setOpenId(row.id)}
                                                                        className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F1F5F9]">
                                                                        <Eye size={13}/> {t('reg.openForm')}
                                                                    </button>
                                                                    {row.status === 'pending' && (
                                                                        <>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => decide(row.id, () => approvalApi.approve(row.id), 'reg.doneApproved')}
                                                                                disabled={busy !== null}
                                                                                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg bg-sage-600 px-2.5 text-[12px] font-bold text-white transition hover:bg-sage-700 disabled:cursor-wait disabled:opacity-60">
                                                                                {isBusy ? <RefreshCw size={13}
                                                                                                     className="animate-spin"/> :
                                                                                    <BadgeCheck
                                                                                        size={13}/>} {t('reg.approve')}
                                                                            </button>
                                                                            <button
                                                                                type="button"
                                                                                onClick={() => setRejecting(rejecting === row.id ? null : row.id)}
                                                                                disabled={busy !== null}
                                                                                className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-rose-200 bg-rose-50 px-2.5 text-[12px] font-bold text-[#991B1B] transition hover:brightness-95 disabled:opacity-60">
                                                                                <UserRoundX
                                                                                    size={13}/> {t('reg.reject')}
                                                                            </button>
                                                                        </>
                                                                    )}
                                                                    {(row.status === 'rejected' || row.status === 'suspended') && (
                                                                        <button
                                                                            type="button"
                                                                            onClick={() => decide(row.id, () => approvalApi.reopen(row.id), 'reg.doneReopened')}
                                                                            disabled={busy !== null}
                                                                            className="inline-flex min-h-8 items-center gap-1.5 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F1F5F9] disabled:opacity-60">
                                                                            <RotateCcw size={13}/> {t('reg.reopen')}
                                                                        </button>
                                                                    )}
                                                                </div>
                                                            </td>
                                                        </tr>

                                                        {rejecting === row.id && (
                                                            <tr>
                                                                <td colSpan={4} className="bg-[#F8FAFC]">
                                                                    <RejectPanel
                                                                        name={name}
                                                                        busy={isBusy}
                                                                        onCancel={() => setRejecting(null)}
                                                                        onSend={(note) => decide(row.id, () => approvalApi.reject(row.id, note), 'reg.doneRejected')}/>
                                                                </td>
                                                            </tr>
                                                        )}
                                                    </Fragment>
                                                )
                                            })}
                                            </tbody>
                                        </table>
                                    </div>
                                )}

                                {/* ----------------------------------------------------- pagination */}
                                {!loading && requests.length > 0 && pages > 1 && (
                                    <div
                                        className="flex flex-wrap items-center justify-between gap-3 border-t border-[#E2E8F0] pt-3">
                                        <p className="text-[12px] text-[#64748B]">
                                            {t('reg.showing', {from: first, to: last, total})}
                                        </p>
                                        <div className="flex items-center gap-1">
                                            <button
                                                type="button"
                                                onClick={() => setPage((value) => Math.max(value - 1, 1))}
                                                disabled={page === 1}
                                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-50">
                                                <ChevronLeft size={14}/> {t('reg.back')}
                                            </button>
                                            {pageWindow.map((number) => (
                                                <button
                                                    key={number}
                                                    type="button"
                                                    onClick={() => setPage(number)}
                                                    aria-current={number === page ? 'page' : undefined}
                                                    className={`min-h-8 min-w-8 rounded-lg border px-2 text-[12px] font-bold tabular-nums transition ${
                                                        number === page
                                                            ? 'border-sage-600 bg-sage-600 text-white'
                                                            : 'border-[#E2E8F0] bg-white text-[#334155] hover:bg-[#F8FAFC]'
                                                    }`}>
                                                    {number}
                                                </button>
                                            ))}
                                            <button
                                                type="button"
                                                onClick={() => setPage((value) => Math.min(value + 1, pages))}
                                                disabled={page === pages}
                                                className="inline-flex min-h-8 items-center gap-1 rounded-lg border border-[#E2E8F0] bg-white px-2.5 text-[12px] font-bold text-[#334155] transition hover:bg-[#F8FAFC] disabled:opacity-50">
                                                {t('reg.next')} <ChevronRight size={14}/>
                                            </button>
                                        </div>
                                    </div>
                                )}
                            </FormCard>
                        </div>

                        <AuditFootnote note={t('reg.footnote')} badge={t('users.addPage.auditTrail')}/>
                    </>
                )}
            </div>
        </AppShell>
    )
}

export default TempleRegistrationsPage