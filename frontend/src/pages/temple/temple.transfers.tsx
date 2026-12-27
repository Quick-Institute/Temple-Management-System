import {useCallback, useEffect, useState} from 'react'
import {ArrowRight, Check, Clock, Eye, Inbox, X} from 'lucide-react'
import {TransferProfileModal, type TransferRequestView} from '../../components/temple/TransferProfileModal'
import {useAuth} from '../../context/AuthContext'
import {useTemples} from '../../data/templeStore.tsx'
import {canReviewTransfers, canReviewTransfersFor} from '../../data/templeAccess'
import {familyTransferApi, type IncomingTransfer} from '../../services/familyTransferApi'
import {ApiRequestError} from '../../services/authApi'
import {prettyDate} from '../../data/templeStatus'
import {useTranslation} from 'react-i18next'

/** `Ven. Vijaya` and `Kumara Family` both become two letters. */
const initialsOf = (name: string): string =>
    name
        .replace(/^(Ven\.|Mr\.|Mrs\.|Ms\.|Dr\.)\s*/i, '')
        .split(/\s+/)
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() ?? '')
        .join('')

const STATUS_TONE: Record<TransferRequestView['status'], string> = {
    Pending: 'border-accent-blue/30 bg-accent-blue-50 text-status-blue',
    Completed: 'border-accent-green/30 bg-accent-green-50 text-accent-green',
    Rejected: 'border-status-rose/30 bg-lotus-50 text-status-rose',
}

const STATUS_DOT: Record<TransferRequestView['status'], string> = {
    Pending: 'bg-status-blue',
    Completed: 'bg-accent-green',
    Rejected: 'bg-status-rose',
}

/**
 * Incoming transfers addressed to this temple.
 *
 * A family's own move is self-service (BRULE-13, AC-17.13.6) and never waits here: the server
 * validates it, updates the association and records it in one step, so this card is normally empty.
 * What it does show is an *assisted* transfer - one a Temple Admin or Co-Administrator started on a
 * family's behalf - which still needs the receiving temple to take the family in.
 *
 * Who sees it: the Temple Admin of that temple, and a Co-Administrator only when their Temple Admin
 * granted the "families" module (see `canReviewTransfersFor`). The Super Administrator never sees it.
 *
 * The list and both decisions come from the API, which scopes them to the caller's own temples. It
 * used to read a localStorage array, so one browser's queue was invisible to every other one.
 */
export const TempleTransfersCard = ({templeName}: {
    /** The temple the page is about, when the page already knows it (a temple's own record). */
    templeName?: string
} = {}) => {
    const {t} = useTranslation()
    const {user} = useAuth()
    const {records} = useTemples()
    const [note, setNote] = useState<Record<string, string>>({})
    /* Which request's profile is open - the same devotee card User Management shows. */
    const [profileId, setProfileId] = useState<string | null>(null)
    /* The request being decided, so its buttons can wait instead of firing twice. */
    const [busy, setBusy] = useState<string | null>(null)
    const [rows, setRows] = useState<TransferRequestView[]>([])
    const [error, setError] = useState('')

    const myTemple = (user?.templeName ?? '').trim()
    const forTemple = (templeName ?? myTemple).trim()

    /* The queue, scoped by the server to the temples this account administers. */
    const load = useCallback(async () => {
        if (!forTemple) return
        try {
            const answer = await familyTransferApi.incoming({templeName: forTemple})
            setRows(answer.data.map(toView))
            setError('')
        } catch (failure) {
            setError(
                failure instanceof ApiRequestError ? failure.message : t('transfer.loadFailed'),
            )
        }
    }, [forTemple, t])

    useEffect(() => {
        /* The first read of the queue: the effect exists to start it, and `load` reports its own state. */
        // eslint-disable-next-line react-hooks/set-state-in-effect -- initial data fetch
        void load()
    }, [load])

    const decide = async (request: TransferRequestView, decision: 'Approved' | 'Rejected') => {
        setBusy(request.id)
        setError('')
        try {
            if (decision === 'Approved') {
                await familyTransferApi.accept(request.id, {
                    acceptanceNotes: note[request.id] || undefined,
                })
            } else {
                await familyTransferApi.reject(request.id)
            }
            setProfileId(null)
            await load()
        } catch (failure) {
            setError(
                failure instanceof ApiRequestError ? failure.message : t('transfer.decideFailed'),
            )
        } finally {
            setBusy(null)
        }
    }

    /*
     * The gate, in one place: no Super Administrator, a Temple Admin for their own temple, and a
     * Co-Administrator only with the update-and-delete grant. A page that already knows its temple
     * passes the name so the grant is read from that record rather than guessed from the account.
     */
    const thisRecord = templeName
        ? records.find((record) => record.name === templeName)
        : undefined
    const mayReview = thisRecord
        ? canReviewTransfersFor(user, thisRecord)
        : canReviewTransfers(user, records)

    if (!mayReview) return null

    /*
     * A settled transfer is no longer waiting: the endpoint answers with pending rows only, and the
     * list is re-read after every decision, so the card always matches the server.
     */
    const incoming = rows

    return (
        <section className="card overflow-hidden p-0">
            {/* The heading band: a soft tint, so the panel reads as its own block on a busy page. */}
            <header
                className="relative flex flex-wrap items-center gap-3 border-b border-line-soft bg-linear-to-r from-accent-purple-50 via-cream/50 to-white px-5 py-4">
                <span
                    className="grid h-11 w-11 flex-none place-items-center rounded-xl bg-white text-accent-purple shadow-[0_1px_2px_rgba(15,43,61,0.08)] ring-1 ring-accent-purple/20">
                    <Inbox size={19} strokeWidth={1.9}/>
                </span>

                <div className="min-w-0 flex-1">
                    <h2 className="font-temple text-[1.18rem] leading-tight text-ink">
                        {t('transfer.heading')}
                    </h2>
                    <p className="mt-0.5 text-[0.84rem] leading-snug text-ink-soft">
                        {t('transfer.subtitle', {temple: templeName ?? myTemple ?? ''})}
                    </p>
                </div>

                <span
                    className={`inline-flex flex-none items-center gap-1.5 rounded-full border px-3 py-1 text-[0.76rem] font-bold ${
                        incoming.length
                            ? 'border-accent-blue/30 bg-white text-status-blue'
                            : 'border-line bg-white/70 text-muted'
                    }`}>
                    {incoming.length > 0 && (
                        <span aria-hidden="true" className="h-1.5 w-1.5 rounded-full bg-status-blue"/>
                    )}
                    {incoming.length
                        ? t('transfer.waiting', {count: incoming.length})
                        : t('transfer.nothingWaiting')}
                </span>
            </header>

            {error && (
                <p role="alert"
                   className="mx-4 mt-4 flex items-start gap-2 rounded-xl border border-status-rose/30 bg-lotus-50 px-3.5 py-2.5 text-[0.88rem] text-status-rose sm:mx-5">
                    <X size={15} className="mt-0.5 flex-none"/>{error}
                </p>
            )}

            {incoming.length === 0 ? (
                <div className="flex flex-col items-center gap-2 px-5 py-8 text-center">
                    <span
                        className="grid h-11 w-11 place-items-center rounded-full bg-cream text-muted ring-1 ring-line-soft">
                        <Inbox size={20} strokeWidth={1.9}/>
                    </span>
                    <p className="text-[0.94rem] text-muted">{t('transfer.empty')}</p>
                </div>
            ) : (
                <ul className="flex list-none flex-col gap-3 p-4 sm:p-5">
                    {incoming.map((request) => (
                        <RequestRow
                            key={request.id}
                            request={request}
                            note={note[request.id] ?? ''}
                            onNote={(value) => setNote((current) => ({...current, [request.id]: value}))}
                            onViewProfile={() => setProfileId(request.id)}
                            onDecide={decide}/>
                    ))}
                </ul>
            )}

            {profileId && (() => {
                const open = incoming.find((request) => request.id === profileId)
                return open ? (
                    <TransferProfileModal
                        request={open}
                        busy={busy === open.id}
                        onApprove={() => void decide(open, 'Approved')}
                        onReject={() => void decide(open, 'Rejected')}
                        onClose={() => setProfileId(null)}/>
                ) : null
            })()}
        </section>
    )
}

const RequestRow = ({
                        request,
                        note,
                        onNote,
                        onViewProfile,
                        onDecide,
                    }: {
    request: TransferRequestView
    note: string
    onNote: (value: string) => void
    onViewProfile: () => void
    onDecide: (request: TransferRequestView, decision: 'Approved' | 'Rejected') => void
}) => {
    const {t} = useTranslation()
    const pending = request.status === 'Pending'

    return (
        <li className="rounded-2xl border border-line bg-white p-4 shadow-[0_1px_2px_rgba(15,43,61,0.04)]">

            {/* Who is asking */}
            <div className="flex items-start gap-3">
                <span aria-hidden="true"
                      className="grid h-10 w-10 flex-none place-items-center rounded-full bg-accent-purple-50 text-[0.76rem] font-bold text-accent-purple ring-1 ring-accent-purple/15">
                    {initialsOf(request.familyName)}
                </span>
                <div className="min-w-0 flex-1">
                    <p className="truncate text-[1rem] leading-snug font-bold text-ink">
                        {request.familyName}
                    </p>
                    <p className="truncate text-[0.84rem] text-ink-soft">{request.memberName}</p>
                </div>
                <span
                    className={`inline-flex flex-none items-center gap-1.5 rounded-full border px-2.5 py-0.5 text-[0.74rem] font-bold ${STATUS_TONE[request.status]}`}>
                    <span aria-hidden="true" className={`h-1.5 w-1.5 rounded-full ${STATUS_DOT[request.status]}`}/>
                    {request.status}
                </span>
            </div>

            {/* The move itself: where the family is, and where it is asking to go */}
            <div className="mt-3 flex flex-wrap items-center gap-2 text-[0.88rem]">
                <span className="rounded-lg border border-line bg-cream/70 px-2.5 py-1 text-ink-soft">
                    {request.fromTemple}
                </span>
                <ArrowRight size={14} className="flex-none text-muted" aria-label="to"/>
                <span
                    className="rounded-lg border border-sage-200 bg-sage-50 px-2.5 py-1 font-semibold text-sage-800">
                    {request.toTemple}
                </span>
            </div>

            {request.reason && (
                <p className="mt-3 border-l-2 border-accent-purple/30 pl-3 text-[0.88rem] leading-relaxed text-ink-soft italic">
                    “{request.reason}”
                </p>
            )}

            {/* When it arrived, and the whole profile behind it */}
            <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2">
                <p className="flex flex-wrap items-center gap-1.5 text-[0.76rem] text-muted">
                    <Clock size={12} className="flex-none"/>
                    <span className="mono">{request.id}</span>
                    <span aria-hidden="true">·</span>
                    <span>{t('transfer.sent')} {prettyDate(request.submittedOn)}</span>
                    {request.reviewNote && (
                        <>
                            <span aria-hidden="true">·</span>
                            <span>{request.reviewNote}</span>
                        </>
                    )}
                </p>
                <button type="button" onClick={onViewProfile}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1 text-[0.78rem] font-semibold text-ink transition hover:border-sage-300 hover:bg-cream">
                    <Eye size={14}/> {t('transfer.viewProfile')}
                </button>
            </div>

            {/* The decision: one note back to the family, and two buttons */}
            {pending && (
                <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-line-soft pt-3">
                    <input
                        value={note}
                        onChange={(event) => onNote(event.target.value)}
                        placeholder={t('transfer.notePlaceholder')}
                        className="min-w-56 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-[0.86rem] text-ink placeholder:text-muted focus:border-sage-500 focus:shadow-[0_0_0_3px_rgba(2,132,199,.14)] focus:outline-none"/>
                    <button className="btn btn-primary px-3! py-1.5! text-[0.84rem]"
                            onClick={() => onDecide(request, 'Approved')}>
                        <Check size={15}/> {t('transfer.approve')}
                    </button>
                    {/* Destructive action: white button, red outline and red label. */}
                    <button
                        className="btn border-status-rose/45 bg-white px-3! py-1.5! text-[0.84rem] text-status-rose hover:border-status-rose hover:bg-lotus-50"
                        onClick={() => onDecide(request, 'Rejected')}>
                        <X size={15}/> {t('transfer.reject')}
                    </button>
                </div>
            )}
        </li>
    )
}

/*
 * The API row onto the card's own shape. The queue is keyed by family rather than by the person who
 * typed the request, so the household name is what the row shows and the first member is the contact.
 */
const toView = (row: IncomingTransfer): TransferRequestView => ({
    id: row.id,
    memberName: [row.firstName, row.lastName].filter(Boolean).join(' ') || row.name,
    memberEmail: row.email,
    familyName: row.name,
    fromTemple: row.originTempleName,
    toTemple: row.destinationTemple || row.newVillage || row.originTempleName,
    reason: row.transferReason,
    submittedOn: row.dispatchedDate,
    status: 'Pending',
})