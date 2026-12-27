import {useTranslation} from 'react-i18next'
import {
    ArrowRight,
    BadgeCheck,
    Building2,
    Check,
    Home,
    IdCard,
    Mail,
    MapPin,
    Phone,
    Printer,
    ShieldCheck,
    Users,
    X,
} from 'lucide-react'
import {prettyDate} from '../../data/templeStatus'
import {MEMBER_CATEGORY_LABELS, useMembers} from '../../data/members'

/**
 * One transfer as the receiving temple's card shows it - read from the API
 * (`GET /families/incoming-transfers`), not from browser storage.
 */
export type TransferRequestView = {
    id: string
    memberName: string
    memberEmail: string
    familyName: string
    fromTemple: string
    toTemple: string
    reason: string
    /** YYYY-MM-DD */
    submittedOn: string
    status: 'Pending' | 'Completed' | 'Rejected'
    reviewNote?: string
}

/**
 * The profile of the family asking to move - the same card the User Management screen opens for a
 * devotee, so a Temple Administrator reads a person the same way wherever they meet them.
 *
 * Header: picture, name, the temple they belong to and the credential. Then the three blocks from
 * that card (institution / identity / governance) filled with what the transfer request carries, and
 * the two decisions at the foot, so the request can be settled without closing the card.
 */
export const TransferProfileModal = ({
                                         request,
                                         busy,
                                         onApprove,
                                         onReject,
                                         onClose,
                                     }: {
    request: TransferRequestView
    busy?: boolean
    onApprove?: () => void
    onReject?: () => void
    onClose: () => void
}) => {
    const {t} = useTranslation()
    const members = useMembers()
    const member = members.find((item) => item.email.toLowerCase() === request.memberEmail.toLowerCase())

    const initials = request.memberName
        .replace(/^Ven\.\s*/, '')
        .split(' ')
        .filter(Boolean)
        .slice(0, 2)
        .map((word) => word[0]?.toUpperCase() ?? '')
        .join('') || 'U'

    const credential = member ? MEMBER_CATEGORY_LABELS[member.category] : t('transfer.credentialFamily')
    const designation = member?.designation ?? t('transfer.credentialHead')
    const committee = member?.committee ?? request.familyName
    const phone = member?.phone ?? t('transfer.notOnFile')

    return (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50 p-4 backdrop-blur-sm"
             role="dialog" aria-modal="true" aria-label={t('transfer.profileAria', {name: request.memberName})}
             onClick={onClose}>
            <div
                className="flex max-h-[92vh] w-full max-w-2xl animate-fade-up flex-col overflow-hidden rounded-2xl border border-gray-200 bg-white shadow-2xl"
                onClick={(event) => event.stopPropagation()}>

                {/* ------------------------------- header ------------------------------- */}
                <div
                    className="relative flex items-start justify-between overflow-hidden border-b border-sky-400/30 bg-linear-to-r from-[#0C4A6E] via-[#0284C7] to-[#0369A1] p-6 text-white">
                    <div
                        className="pointer-events-none absolute -top-4 right-0 translate-x-4 text-white opacity-10">
                        <Building2 size={130}/>
                    </div>
                    <div className="relative z-10 flex items-center gap-4">
                        <div
                            className="flex h-14 w-14 flex-none items-center justify-center rounded-full bg-white text-[18px] font-bold tracking-wide text-sage-600 shadow-md ring-2 ring-white/60 ring-offset-2 ring-offset-[#0284C7]">
                            {initials}
                        </div>
                        <div className="min-w-0">
                            <div className="mb-1.5 flex flex-wrap items-center gap-2">
                                <span
                                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-white/15 px-2.5 py-0.5 text-[10.5px] font-semibold tracking-wide text-sky-50">
                                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-300"/>
                                    {t('transfer.requestPending')}
                                </span>
                                <span
                                    className="inline-flex items-center gap-1.5 rounded-full border border-sky-300/40 bg-white/10 px-2.5 py-0.5 text-[10.5px] font-semibold tracking-wide text-sky-50">
                                    <IdCard size={12}/> {request.id}
                                </span>
                            </div>
                            <h2 className="truncate text-[1.25rem] leading-tight font-bold">{request.memberName}</h2>
                            <p className="mt-0.5 truncate text-[0.85rem] text-sky-100">
                                {request.familyName} · {designation} · {request.toTemple}
                            </p>
                        </div>
                    </div>
                    <button type="button" onClick={onClose} aria-label={t('transfer.close')}
                            className="relative z-10 grid h-8 w-8 place-items-center rounded-full bg-white/15 text-white transition hover:bg-white/25">
                        <X size={16}/>
                    </button>
                </div>

                {/* -------------------------------- body -------------------------------- */}
                <div className="flex-1 space-y-4 overflow-y-auto bg-[#F7FBFE] p-5">

                    <Block title={t('transfer.blockInstitution')} icon={<Building2 size={16}/>}>
                        <Fact label={t('transfer.currentTemple')} value={request.fromTemple}
                              hint={t('transfer.currentTempleHint')}/>
                        <Fact label={t('transfer.movingTo')} value={request.toTemple}
                              hint={t('transfer.movingToHint')}/>
                    </Block>

                    <Block title={t('transfer.blockIdentity')} icon={<ShieldCheck size={16}/>}>
                        <Fact label={t('transfer.memberName')} value={request.memberName}/>
                        <Fact label={t('transfer.household')} value={request.familyName}/>
                        <Fact label={t('transfer.email')} value={request.memberEmail} icon={<Mail size={13}/>}/>
                        <Fact label={t('transfer.phone')} value={phone} icon={<Phone size={13}/>}/>
                        <Fact label={t('transfer.credential')} value={credential}/>
                        <Fact label={t('transfer.nic')} value={t('transfer.nicOnFile')} icon={<BadgeCheck size={13}/>}
                              tone="ok"/>
                    </Block>

                    <Block title={t('transfer.blockRequest')} icon={<Users size={16}/>}>
                        <Fact label={t('transfer.committee')} value={committee}/>
                        <Fact label={t('transfer.designation')} value={designation}/>
                        <Fact label={t('transfer.sentOn')} value={prettyDate(request.submittedOn)}/>
                        <div className="col-span-1 sm:col-span-2">
                            <span className="block text-[10.5px] font-bold tracking-[0.06em] text-[#6B7280] uppercase">
                                {t('transfer.reason')}
                            </span>
                            <p className="mt-1 rounded-lg border border-[#E2EDF6] bg-white px-3 py-2 text-[0.88rem] leading-relaxed text-[#0F172A]">
                                “{request.reason}”
                            </p>
                        </div>
                        <div
                            className="col-span-1 flex items-center gap-2 rounded-lg border border-[#E2EDF6] bg-white px-3 py-2 text-[0.85rem] font-semibold text-sage-900 sm:col-span-2">
                            <Home size={14}/>
                            <span className="truncate">{request.fromTemple}</span>
                            <ArrowRight size={14} className="flex-none"/>
                            <span className="truncate">{request.toTemple}</span>
                        </div>
                    </Block>

                    <p className="flex items-start gap-2 rounded-lg border border-[#E2EDF6] bg-white px-3 py-2 text-[0.78rem] leading-relaxed text-[#64748B]">
                        <MapPin size={13} className="mt-0.5 flex-none"/>
                        {t('transfer.consentNote')}
                    </p>
                </div>

                {/* ------------------------------- footer ------------------------------- */}
                <div className="flex flex-wrap items-center gap-2 border-t border-[#E7EEF5] bg-white px-5 py-3">
                    {onReject && (
                        <button type="button" onClick={onReject} disabled={busy}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-rose-300 bg-white px-3 py-2 text-[0.85rem] font-bold text-rose-700 transition hover:bg-rose-50 disabled:opacity-50">
                            <X size={15}/> {t('transfer.reject')}
                        </button>
                    )}
                    {onApprove && (
                        <button type="button" onClick={onApprove} disabled={busy}
                                className="inline-flex items-center gap-1.5 rounded-lg border border-emerald-700 bg-emerald-700 px-3 py-2 text-[0.85rem] font-bold text-white transition hover:bg-emerald-600 disabled:opacity-50">
                            <Check size={15}/> {t('transfer.approve')}
                        </button>
                    )}
                    <button type="button" onClick={() => window.print()}
                            className="ml-auto inline-flex items-center gap-1.5 rounded-lg bg-sage-900 px-3 py-2 text-[0.85rem] font-bold text-white transition hover:bg-sage-700">
                        <Printer size={15}/> {t('transfer.print')}
                    </button>
                    <button type="button" onClick={onClose}
                            className="inline-flex items-center gap-1.5 rounded-lg border border-[#D6E3EE] bg-white px-3 py-2 text-[0.85rem] font-bold text-[#334155] transition hover:bg-slate-50">
                        {t('transfer.close')}
                    </button>
                </div>
            </div>
        </div>
    )
}

const Block = ({title, icon, children}: { title: string; icon: React.ReactNode; children: React.ReactNode }) => (
    <section className="rounded-xl border border-[#DBE7F1] bg-white p-4">
        <h3 className="flex items-center gap-2 border-b border-[#EDF3F8] pb-2 text-[11px] font-bold tracking-[0.06em] text-sage-900 uppercase">
            <span className="text-[#0C7BB3]">{icon}</span>
            {title}
        </h3>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-2">{children}</div>
    </section>
)

const Fact = ({label, value, hint, icon, tone}: {
    label: string
    value: string
    hint?: string
    icon?: React.ReactNode
    tone?: 'ok'
}) => (
    <div className="min-w-0">
        <span className="block text-[10.5px] font-bold tracking-[0.06em] text-[#6B7280] uppercase">{label}</span>
        <span className={`mt-0.5 flex items-center gap-1.5 text-[0.92rem] font-semibold wrap-break-word ${
            tone === 'ok' ? 'text-emerald-700' : 'text-[#0F172A]'
        }`}>
            {icon}
            {value}
        </span>
        {hint && <span className="mt-0.5 block text-[0.72rem] text-[#94A3B8]">{hint}</span>}
    </div>
)