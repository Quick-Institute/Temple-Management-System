import {useState} from 'react'
import {BadgeCheck, Ban, CircleAlert, IdCard, PencilLine, RotateCcw, Send, ShieldCheck, X} from 'lucide-react'
import {useTranslation} from 'react-i18next'
import {isAwaitingReview} from '../../data/templeAccess'
import type {TempleStatus} from '../../data/templeStatus'

/*
 * The review step of the temple register.
 *
 * Quick Solutions (PVT) Ltd. reviews a temple's details, then either approves it - which issues the
 * registration ID and makes the temple Active - or asks for changes, which sends the request back to
 * the temple with a note. Both actions are "Full access" for the Super Administrator and unavailable
 * to every other role (see permissionMatrix in src/data/permissions.ts).
 */

/** The compact action used on the temple cards: approve in one click, straight from the list. */
export const ReviewApproveButton = ({
                                        busy,
                                        onApprove,
                                    }: {
    busy: boolean
    onApprove: () => void
}) => {
    const {t} = useTranslation()
    return (
        <button
            type="button"
            disabled={busy}
            onClick={onApprove}
            className="inline-flex min-h-9 items-center gap-1.5 rounded-lg bg-emerald-600 px-3 text-[0.93rem] font-semibold text-white transition hover:bg-emerald-500 disabled:cursor-wait disabled:opacity-70">
            <BadgeCheck size={15}/> {t('review.approve')}
        </button>
    )
}

/**
 * The review panel on the temple page: who the reviewer is, what approving does, and the two
 * decisions with the note that goes back to the temple. Only rendered for a reviewer.
 */
export const TempleReviewPanel = ({
                                      status,
                                      registrationId,
                                      reviewNote,
                                      busy,
                                      onApprove,
                                      onRequestChanges,
                                      onReject,
                                      onSuspend,
                                      onReinstate,
                                  }: {
    status: TempleStatus
    registrationId: string | null
    reviewNote: string | null
    /** A write is in flight - every decision waits, so the office cannot send two. */
    busy: boolean
    onApprove: () => void
    onRequestChanges: (note: string) => void
    /** FR-06: refuse the registration, with the reason the temple is shown. */
    onReject: (note: string) => void
    /** FR-06: withdraw a live temple's access, with an optional note. */
    onSuspend: (note?: string) => void
    /** FR-06: lift a suspension. */
    onReinstate: () => void
}) => {
    const {t} = useTranslation()
    /*
     * Which decision is being typed, and the note so far. Three decisions ask for a note (send back,
     * reject, suspend) and one does not (reinstate), so the open form carries its own kind.
     */
    const [form, setForm] = useState<{ kind: 'changes' | 'reject' | 'suspend'; text: string } | null>(null)
    const [noteError, setNoteError] = useState('')

    const reviewing = isAwaitingReview(status)
    const approved = status === 'Active' && Boolean(registrationId)
    const suspended = status === 'Suspended'
    /* A suspension note is optional; a rejection and a send-back need a reason the temple can act on. */
    const noteOptional = form?.kind === 'suspend'

    const send = () => {
        if (!form) return
        const text = form.text.trim()
        if (!noteOptional && text.length < 4) {
            setNoteError(t('review.noteRequired'))
            return
        }
        setNoteError('')
        if (form.kind === 'changes') onRequestChanges(text)
        else if (form.kind === 'reject') onReject(text)
        else onSuspend(text || undefined)
        setForm(null)
    }

    return (
        <section className="section-card overflow-hidden">
            <div className="section-card-head">
                <span
                    className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-accent-gold-50 text-status-amber">
                    <ShieldCheck size={20}/>
                </span>
                <div className="min-w-0">
                    <h2 className="font-temple text-[1.32rem] font-semibold text-ink">{t('review.title')}</h2>
                    <p className="text-[0.95rem] text-ink-soft">{t('review.by')}</p>
                </div>
                <span className="ml-auto shrink-0">
                    {reviewing ? (
                        <span className="badge badge-gold">{t('review.awaiting')}</span>
                    ) : approved ? (
                        <span className="badge badge-green">{t('review.registered')}</span>
                    ) : suspended ? (
                        <span className="badge badge-gold">{t('temple.status.Suspended')}</span>
                    ) : (
                        <span className="badge badge-neutral">{t(`temple.status.${status}`)}</span>
                    )}
                </span>
            </div>

            <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
                <p className="text-[0.95rem] text-ink-soft">{t('review.howItWorks')}</p>

                {registrationId && (
                    <div
                        className="flex flex-wrap items-center gap-2 rounded-xl border border-line bg-cream/60 px-3 py-2.5 text-[0.95rem] text-ink">
                        <IdCard size={16} className="flex-none text-muted"/>
                        <span className="font-semibold">{t('review.registrationId')}</span>
                        <span
                            className="mono rounded-md bg-white px-2 py-0.5 font-semibold ring-1 ring-line">{registrationId}</span>
                    </div>
                )}

                {reviewNote && (
                    <div
                        className="flex items-start gap-2 rounded-xl border border-accent-purple/30 bg-accent-purple-50 px-3 py-2.5 text-[0.95rem] text-accent-purple">
                        <CircleAlert size={17} className="mt-0.5 flex-none"/>
                        <span><strong className="font-semibold">{t('review.lastNote')}</strong> {reviewNote}</span>
                    </div>
                )}

                {reviewing && (
                    form === null ? (
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                                    onClick={onApprove}>
                                <BadgeCheck size={17}/> {t('review.approve')}
                            </button>
                            <button type="button" className="btn btn-outline btn-sm" disabled={busy}
                                    onClick={() => {
                                        setForm({kind: 'changes', text: ''})
                                        setNoteError('')
                                    }}>
                                <PencilLine size={17}/> {t('review.askChanges')}
                            </button>
                            <button type="button"
                                    className="btn btn-outline btn-sm border-status-rose/40 text-status-rose"
                                    disabled={busy}
                                    onClick={() => {
                                        setForm({kind: 'reject', text: ''})
                                        setNoteError('')
                                    }}>
                                <Ban size={17}/> {t('review.reject')}
                            </button>
                        </div>
                    ) : (
                        <div className="flex flex-col gap-2 rounded-xl border border-line bg-cream/40 px-3 py-3">
                            <label className="flex flex-col gap-1">
                                <span className="text-[0.95rem] font-semibold text-ink">
                                    {form.kind === 'reject'
                                        ? t('review.rejectNoteLabel')
                                        : form.kind === 'suspend'
                                            ? t('review.suspendNoteLabel')
                                            : t('review.noteLabel')}
                                </span>
                                <textarea
                                    className="min-h-24 w-full rounded-xl border border-line bg-white px-3 py-2 text-[0.95rem] text-ink placeholder:text-muted focus:border-sage-400 focus:outline-none"
                                    placeholder={t('review.notePlaceholder')}
                                    value={form.text}
                                    disabled={busy}
                                    onChange={(event) => setForm({...form, text: event.target.value})}
                                />
                            </label>
                            {noteError && (
                                <span role="alert" className="text-[0.95rem] font-semibold text-status-rose">
                                    {noteError}
                                </span>
                            )}
                            <div className="flex flex-wrap items-center gap-2">
                                <button type="button" className="btn btn-primary btn-sm" disabled={busy}
                                        onClick={send}>
                                    <Send size={17}/> {form.kind === 'reject'
                                    ? t('review.reject')
                                    : form.kind === 'suspend'
                                        ? t('review.suspend')
                                        : t('review.sendBack')}
                                </button>
                                <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                                        onClick={() => {
                                            setForm(null)
                                            setNoteError('')
                                        }}>
                                    <X size={17}/> {t('review.cancel')}
                                </button>
                            </div>
                        </div>
                    )
                )}

                {!reviewing && !approved && !suspended && (
                    <p className="text-[0.95rem] text-muted">{t('review.notReviewable')}</p>
                )}

                {approved && (
                    <div className="flex flex-col gap-2">
                        <p className="text-[0.95rem] text-muted">{t('review.activeNote')}</p>
                        {form === null && (
                            <button type="button"
                                    className="btn btn-outline btn-sm w-fit border-status-amber/40 text-status-amber"
                                    disabled={busy}
                                    onClick={() => {
                                        setForm({kind: 'suspend', text: ''})
                                        setNoteError('')
                                    }}>
                                <Ban size={17}/> {t('review.suspend')}
                            </button>
                        )}
                    </div>
                )}

                {suspended && form === null && (
                    <div className="flex flex-col gap-2">
                        <p className="text-[0.95rem] text-muted">{t('review.suspendedNote')}</p>
                        <button type="button" className="btn btn-primary btn-sm w-fit" disabled={busy}
                                onClick={onReinstate}>
                            <RotateCcw size={17}/> {t('review.reinstate')}
                        </button>
                    </div>
                )}

                {suspended && form !== null && (
                    <div className="flex flex-col gap-2 rounded-xl border border-line bg-cream/40 px-3 py-3">
                        <label className="flex flex-col gap-1">
                            <span
                                className="text-[0.95rem] font-semibold text-ink">{t('review.suspendNoteLabel')}</span>
                            <textarea
                                className="min-h-20 w-full rounded-xl border border-line bg-white px-3 py-2 text-[0.95rem] text-ink focus:border-sage-400 focus:outline-none"
                                value={form.text}
                                disabled={busy}
                                onChange={(event) => setForm({...form, text: event.target.value})}
                            />
                        </label>
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className="btn btn-primary btn-sm" disabled={busy} onClick={send}>
                                <Send size={17}/> {t('review.suspend')}
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                                    onClick={() => setForm(null)}>
                                <X size={17}/> {t('review.cancel')}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    )
}