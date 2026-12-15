import {useState} from 'react'
import {CalendarClock, ShieldAlert, Trash2, Undo2} from 'lucide-react'
import {useTranslation} from 'react-i18next'
import {daysUntilErase, prettyDate, type TempleStatus} from '../../data/templeStatus'

/*
 * The office's deletion decision.
 *
 * A temple asks to be deleted; the Super Administrator is the only one who can agree. Saying yes
 * does not erase anything on the spot: the temple is disconnected from its users immediately, and
 * the record itself is erased three days later (the retention sweep in the API does it). Those three
 * days are the window in which the decision can still be taken back, which is what the second half
 * of this panel is for.
 */

type Props = {
    status: TempleStatus
    deletionRequestedOn: string | null
    deleteAfter: string | null
    /** A write is in flight - both decisions wait. */
    busy: boolean
    onConfirm: () => void
    onRestore: () => void
}

export const TempleDeletionDecision = ({
                                           status,
                                           deletionRequestedOn,
                                           deleteAfter,
                                           busy,
                                           onConfirm,
                                           onRestore
                                       }: Props) => {
    const {t, i18n} = useTranslation()
    /* Three states: closed, asking ("are you sure?"), done elsewhere. */
    const [asking, setAsking] = useState(false)

    if (status !== 'Deletion requested' && status !== 'Deletion scheduled') return null

    const date = (iso: string | null) => prettyDate(iso, i18n.language)
    const days = daysUntilErase(deleteAfter)

    /* Confirmed: count down to the erase, with the undo inside the window. */
    if (status === 'Deletion scheduled') {
        return (
            <section className="section-card overflow-hidden border-status-rose/30">
                <div className="section-card-head">
                    <span
                        className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-lotus-50 text-status-rose">
                        <CalendarClock size={20}/>
                    </span>
                    <div className="min-w-0">
                        <h2 className="font-temple text-[1.32rem] font-semibold text-ink">
                            {t('deletion.scheduledTitle')}
                        </h2>
                        <p className="text-[0.98rem] text-ink-soft">{t('deletion.scheduledBy')}</p>
                    </div>
                    <span className="ml-auto shrink-0">
                        <span className="badge border-status-rose/30 bg-lotus-50 text-status-rose">
                            {days === null ? '' : t('deletion.daysLeft', {count: days})}
                        </span>
                    </span>
                </div>

                <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
                    <p className="text-[1.04rem] text-ink-soft">
                        {t('deletion.scheduledBody', {date: date(deleteAfter)})}
                    </p>
                    <p className="text-[1.02rem] text-muted">{t('deletion.scheduledWindow')}</p>
                    <div className="flex flex-wrap items-center gap-2">
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy}
                                onClick={onRestore}>
                            <Undo2 size={17}/> {t('deletion.restore')}
                        </button>
                    </div>
                </div>
            </section>
        )
    }

    /* Requested: explain the consequence, then ask once before agreeing. */
    return (
        <section className="section-card overflow-hidden border-status-rose/30">
            <div className="section-card-head">
                <span className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-lotus-50 text-status-rose">
                    <ShieldAlert size={20}/>
                </span>
                <div className="min-w-0">
                    <h2 className="font-temple text-[1.32rem] font-semibold text-ink">
                        {t('deletion.requestedTitle')}
                    </h2>
                    <p className="text-[0.98rem] text-ink-soft">
                        {t('deletion.requestedOn', {date: date(deletionRequestedOn)})}
                    </p>
                </div>
            </div>

            <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
                <p className="text-[1.04rem] text-ink-soft">{t('deletion.howItWorks')}</p>

                {!asking ? (
                    <div className="flex flex-wrap items-center gap-2">
                        <button type="button" className="btn btn-outline btn-sm" disabled={busy}
                                onClick={() => setAsking(true)}>
                            <Trash2 size={17}/> {t('deletion.confirm')}
                        </button>
                    </div>
                ) : (
                    <div
                        role="alertdialog"
                        aria-label={t('deletion.confirmTitle')}
                        className="flex flex-col gap-2 rounded-xl border border-status-rose/40 bg-lotus-50/60 px-3 py-3">
                        <strong className="text-[1.05rem] font-semibold text-status-rose">
                            {t('deletion.confirmTitle')}
                        </strong>
                        <p className="text-[1rem] text-ink-soft">{t('deletion.confirmBody')}</p>
                        <div className="flex flex-wrap items-center gap-2">
                            <button type="button" className="btn btn-primary btn-sm bg-status-rose" disabled={busy}
                                    onClick={() => {
                                        setAsking(false)
                                        onConfirm()
                                    }}>
                                <Trash2 size={17}/> {t('deletion.yesDelete')}
                            </button>
                            <button type="button" className="btn btn-ghost btn-sm" disabled={busy}
                                    onClick={() => setAsking(false)}>
                                {t('deletion.keep')}
                            </button>
                        </div>
                    </div>
                )}
            </div>
        </section>
    )
}