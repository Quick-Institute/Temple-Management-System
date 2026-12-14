import {useState} from 'react'
import {ArrowRight, Check, Clock, Eye, Inbox, X} from 'lucide-react'
import {TransferProfileModal} from '../../components/temple/TransferProfileModal'
import {usePermissions} from '../../hooks/usePermissions'
import {useAuth} from '../../context/AuthContext'
import {
    approveTransfer,
    rejectTransfer,
    type TransferRequest,
    useMyTempleName,
    useTransferRequests,
} from '../../data/transferStore'
import {prettyDate} from '../../data/templeStatus'
import {useTranslation} from 'react-i18next'

/**
 * Incoming temple transfer requests, for the Temple Admin of the temple being asked.
 * Approving makes the move permanent: the family's previous temple data is replaced by this one.
 */
export const TempleTransfersCard = () => {
    const {t} = useTranslation()
    const {role, can} = usePermissions()
    const {user} = useAuth()
    const requests = useTransferRequests()
    const myTemple = useMyTempleName(user?.identifier, user?.templeName)
    const [note, setNote] = useState<Record<string, string>>({})
    /* Which request's profile is open - the same devotee card User Management shows. */
    const [profileId, setProfileId] = useState<string | null>(null)
    /* The request being decided, so its buttons can wait instead of firing twice. */
    const [busy, setBusy] = useState<string | null>(null)

    const decide = (request: TransferRequest, decision: 'Approved' | 'Rejected') => {
        setBusy(request.id)
        if (decision === 'Approved') approveTransfer(request.id, note[request.id] || undefined)
        else rejectTransfer(request.id, note[request.id] || undefined)
        setBusy(null)
        setProfileId(null)
    }

    if (!can('validateFamilyTempleChanges')) return null

    /* The Temple Admin of the temple being asked reviews it; the platform administrator sees all. */
    const forThisTemple = requests.filter((request) =>
        role === 'superAdmin' ? true : request.toTemple === myTemple,
    )
    /*
     * A settled request is no longer a request. The card shows what is waiting on a decision and
     * nothing else, so approval or rejection clears it from the Temples page immediately.
     */
    const incoming = forThisTemple.filter((request) => request.status === 'Pending')
    const waiting = incoming

    return (
        <section className="card p-0">
            <header className="flex flex-wrap items-center gap-2.5 border-b border-line-soft px-5 py-4">
                <span
                    className="grid h-9 w-9 flex-none place-items-center rounded-lg bg-accent-purple-50 text-accent-purple ring-1 ring-accent-purple/20">
                    <Inbox size={17} strokeWidth={1.9}/>
                </span>
                <div className="min-w-0 flex-1">
                    <h2 className="font-temple text-[1.15rem] text-ink">{t('transfer.heading')}</h2>
                    <p className="text-[0.82rem] text-ink-soft">
                        {t('transfer.subtitle', {temple: role === 'superAdmin' ? t('nav.temples') : myTemple ?? ''})}
                    </p>
                </div>
                <span className={`rounded-full px-2.5 py-1 text-[0.74rem] font-bold ${
                    waiting.length
                        ? 'bg-accent-blue-50 text-status-blue ring-1 ring-accent-blue/30'
                        : 'bg-cream text-muted'
                }`}>
                    {waiting.length ? t('transfer.waiting', {count: waiting.length}) : t('transfer.nothingWaiting')}
                </span>
            </header>

            {incoming.length === 0 ? (
                <p className="px-5 py-6 text-center text-[0.9rem] text-muted">
                    {t('transfer.empty')}
                </p>
            ) : (
                <ul className="flex list-none flex-col divide-y divide-line-soft p-0">
                    {incoming.map((request) => (
                        <RequestRow
                            key={request.id}
                            request={request}
                            note={note[request.id] ?? ''}
                            onNote={(value) => setNote((current) => ({...current, [request.id]: value}))}
                            onViewProfile={() => setProfileId(request.id)}/>
                    ))}
                </ul>
            )}

            {profileId && (() => {
                const open = incoming.find((request) => request.id === profileId)
                return open ? (
                    <TransferProfileModal
                        request={open}
                        busy={busy === open.id}
                        onApprove={() => decide(open, 'Approved')}
                        onReject={() => decide(open, 'Rejected')}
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
                    }: {
    request: TransferRequest
    note: string
    onNote: (value: string) => void
    onViewProfile: () => void
}) => {
    const {t} = useTranslation()
    const pending = request.status === 'Pending'

    return (
        <li className="flex flex-col gap-3 px-5 py-4">
            <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                    <p className="text-[0.98rem] font-bold text-ink">
                        {request.familyName}
                        <span className="ml-2 text-[0.84rem] font-normal text-ink-soft">
                            {request.memberName}
                        </span>
                    </p>
                    <p className="mt-1 flex flex-wrap items-center gap-1.5 text-[0.86rem] text-ink-soft">
                        <span>{request.fromTemple}</span>
                        <ArrowRight size={13} className="text-muted"/>
                        <strong className="font-semibold text-ink">{request.toTemple}</strong>
                    </p>
                </div>
                <span className={`rounded-md border px-2 py-0.5 text-[0.7rem] font-bold ${
                    pending
                        ? 'border-accent-blue/30 bg-accent-blue-50 text-status-blue'
                        : request.status === 'Approved'
                            ? 'border-accent-green/30 bg-accent-green-50 text-accent-green'
                            : 'border-status-rose/30 bg-lotus-50 text-status-rose'
                }`}>
                    {request.status}
                </span>
            </div>

            <p className="rounded-lg bg-cream px-3 py-2 text-[0.86rem] text-ink-soft italic">
                "{request.reason}"
            </p>
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
                <p className="flex items-center gap-1.5 text-[0.74rem] text-muted">
                    <Clock size={12}/> {request.id} · sent {prettyDate(request.submittedOn)}
                    {request.reviewNote ? ` · note: ${request.reviewNote}` : ''}
                </p>
                <button type="button" onClick={onViewProfile}
                        className="ml-auto inline-flex items-center gap-1.5 rounded-lg border border-line bg-white px-2.5 py-1 text-[0.78rem] font-semibold text-ink transition hover:border-sage-300 hover:bg-cream">
                    <Eye size={14}/> {t('transfer.viewProfile')}
                </button>
            </div>

            {pending && (
                <div className="flex flex-wrap items-center gap-2">
                    <input
                        value={note}
                        onChange={(event) => onNote(event.target.value)}
                        placeholder={t('transfer.notePlaceholder')}
                        className="min-w-56 flex-1 rounded-lg border border-line bg-white px-3 py-2 text-[0.86rem] text-ink focus:outline-none"/>
                    <button className="btn btn-primary px-3! py-1.5! text-[0.84rem]"
                            onClick={() => approveTransfer(request.id, note || undefined)}>
                        <Check size={15}/> {t('transfer.approve')}
                    </button>
                    {/* Destructive action: white button, red outline and red label. */}
                    <button
                        className="btn border-status-rose/45 bg-white px-3! py-1.5! text-[0.84rem] text-status-rose hover:border-status-rose hover:bg-lotus-50"
                        onClick={() => rejectTransfer(request.id, note || undefined)}>
                        <X size={15}/> {t('transfer.reject')}
                    </button>
                </div>
            )}
        </li>
    )
}