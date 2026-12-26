import type { FormEvent } from 'react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { SelectField } from '../SelectField'

import {
    danaAdminApi,
} from '../../services/api'

import {
    assigneesFor,
    type BookingStatus,
    type DanaKind,
    dayLabel,
    familyChoices,
    findSlot,
    formatContact,
} from '../../data/danaAdminStore'
/*
 * The families assigned to one Dana offering.
 *
 * The admin sees three things per family and nothing more: the family name, the village and the
 * contact number, in full - the temple's own admin rings a family to verify a place. No address and no
 * identity number is ever shown. The rows are only ever the ones booked under the temple in the top
 * bar, so switching temple changes the list.
 *
 * Assigning follows the registration rule: the picker only offers the families registered under the
 * temple in the top bar, and it is searchable. For a special Dana the admin can also place a
 * *temporary* family from outside the temple - that family is kept on the booking alone and never
 * written into the temple's family list.
 */

const STATUS_STYLE: Record<BookingStatus, string> = {
    Approved: 'bg-[#e8f2ec] text-[#245640] border-[#b9d2c3]',
    Pending: 'bg-[#fff6e0] text-[#8a5c0f] border-[#ecd39c]',
    Rejected: 'bg-[#fdeeee] text-[#a3231c] border-[#f1c2c2]',
    Cancelled: 'bg-[#f3f3f0] text-[#5b5b52] border-line',
    Completed: 'bg-[#e8f2ec] text-[#245640] border-[#b9d2c3]',
}

const INPUT = 'h-11 w-full rounded-lg border border-line bg-white px-3 text-[0.98rem] text-ink outline-none focus:border-sage-600 focus:ring-2 focus:ring-sage-200'
const BUTTON_BASE = 'inline-flex items-center justify-center gap-1.5 rounded-lg border px-3.5 py-2 text-[0.92rem] font-bold transition'
const BTN_PRIMARY = `${BUTTON_BASE} border-sage-800 bg-sage-800 text-white hover:bg-sage-700`
const BTN_GHOST = `${BUTTON_BASE} border-line bg-white text-ink-soft hover:border-sage-600 hover:text-sage-900`
const BTN_SMALL = 'inline-flex items-center justify-center rounded-md border px-2.5 py-1 text-[0.85rem] font-bold transition'

type Draft = {
    familyId: string
    participants: string
    /** A one-off family from outside the temple, for a special Dana. */
    temporary: boolean
    name: string
    village: string
    contact: string
}

const emptyDraft = (): Draft => ({
    familyId: '',
    participants: '2',
    temporary: false,
    name: '',
    village: '',
    contact: '',
})

export const AssignedFamiliesPanel = ({
    slot,
    locale,
    templeRef,
    onMessage,
    onRefresh,
    onClose,
}: {
    slot: { date: string; kind: DanaKind }
    locale: 'en' | 'si'
    /** The temple whose families may be assigned (the one in the top bar). */
    templeRef: string
    onMessage: (text: string, isError: boolean) => void
    onRefresh: () => void
    onClose: () => void
}) => {
    const { t } = useTranslation()
    const [assigning, setAssigning] = useState(false)
    const [editing, setEditing] = useState<{
        id: string
        participants: string
    } | null>(null)

    /* Reading the store here keeps the table live and the picker tied to the current temple. */
    const record = findSlot(slot.date, slot.kind)
    const assignees = assigneesFor(slot.date, slot.kind, templeRef)
    const dateText = dayLabel(slot.date, locale)


    const onSaveEdit = async (event: FormEvent) => {
        event.preventDefault()
        if (!editing) return

        try {
            await danaAdminApi.updateBookingParticipants(editing.id, {
                templeId: templeRef,
                participants: Number(editing.participants),
            })

            setEditing(null)
            onMessage(t('danaAdmin.assignmentUpdated'), false)
            onRefresh()
        } catch (problem) {
            onMessage(
                problem instanceof Error
                    ? problem.message
                    : 'Unable to update booking participants.',
                true
            )
        }
    }

    const onStatus = async (bookingId: string, status: BookingStatus) => {
        try {
            await danaAdminApi.updateBookingStatus(bookingId, {
                templeId: templeRef,
                status,
            })

            onMessage(
                t('danaAdmin.statusChanged', {
                    status: t(`danaAdmin.status${status}`),
                }),
                false
            )

            onRefresh()
        } catch (problem) {
            onMessage(
                problem instanceof Error
                    ? problem.message
                    : 'Unable to update booking status.',
                true
            )
        }
    }

    return (
        <div className="rounded-xl border border-line">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div>
                    <p className="text-[1.1rem] font-bold text-sage-900">
                        {t('danaAdmin.assignedTitle', { kind: t(`danaAdmin.${slot.kind}`), date: dateText })}
                    </p>
                    <p className="text-[0.9rem] text-ink-soft">
                        {t('danaAdmin.assignedCount', {
                            booked: assignees.filter((person) =>
                                ['Pending', 'Approved', 'Completed'].includes(person.status)
                            ).length,
                            capacity: record?.capacity ?? 0,
                        })}
                    </p>
                </div>
                <div className="flex items-center gap-2">
                    <button type="button" className={BTN_PRIMARY}
                        onClick={() => setAssigning(!assigning)}>
                        {t('danaAdmin.assignNew')}
                    </button>
                    <button type="button" className={BTN_GHOST} onClick={onClose} aria-label={t('common.close')}>
                        ✕
                    </button>
                </div>
            </div>

            <p className="px-4 pt-3 text-[0.88rem] text-muted">{t('danaAdmin.limitedNote')}</p>

            {assigning && (
                <AssignFamilyForm
                    slot={slot}
                    templeRef={templeRef}
                    onDone={(message, isError) => {
                        onMessage(message, isError)
                        if (!isError) setAssigning(false)
                    }}
                    onCancel={() => setAssigning(false)}
                />
            )}

            {assignees.length === 0 ? (
                <p className="px-4 py-5 text-[1rem] text-ink-soft">{t('danaAdmin.noAssignees')}</p>
            ) : (
                <div className="mt-3 overflow-x-auto">
                    <table className="w-full min-w-176 border-collapse text-left text-[1rem]">
                        <thead>
                            <tr className="border-y border-line bg-cream/60 text-[0.82rem] tracking-wide text-muted uppercase">
                                <th className="px-4 py-2.5 font-bold">{t('danaAdmin.tableFamily')}</th>
                                <th className="px-3 py-2.5 text-center font-bold">{t('danaAdmin.tableVillage')}</th>
                                <th className="px-3 py-2.5 text-center font-bold">{t('danaAdmin.tableContact')}</th>
                                <th className="px-3 py-2.5 text-center font-bold">{t('danaAdmin.tableParticipants')}</th>
                                <th className="px-3 py-2.5 text-center font-bold">{t('danaAdmin.tableNotes')}</th>
                                <th className="px-3 py-2.5 text-center font-bold">{t('danaAdmin.tableStatus')}</th>
                                <th className="px-4 py-2.5 text-right font-bold">{t('danaAdmin.tableActions')}</th>
                            </tr>
                        </thead>
                        <tbody className="divide-y divide-line">
                            {assignees.map((person) => {
                                const isEditing = editing?.id === person.id
                                const isTerminal = ['Completed', 'Rejected', 'Cancelled'].includes(person.status)
                                const busy = isTerminal

                                return (
                                    <tr key={person.id} className={busy ? 'bg-[#fafaf8] text-muted' : 'text-ink'}>
                                        <td className="px-4 py-3 font-semibold text-sage-900">
                                            <span className="flex flex-wrap items-center gap-2">
                                                <span title={person.familyName}>{person.familyName}</span>
                                                {person.temporary && (
                                                    <span
                                                        className="rounded border border-[#ddd2bd] bg-[#fbf4e6] px-1.5 py-0.5 text-[0.72rem] font-bold tracking-wide text-[#8a5c0f] uppercase">
                                                        {t('danaAdmin.temporaryBadge')}
                                                    </span>
                                                )}
                                            </span>
                                        </td>
                                        <td className="px-3 py-3 text-center">{person.village}</td>

                                        <td className="px-3 py-3 whitespace-nowrap text-center">
                                            {(() => {
                                                const registeredPhone = person.registeredContact?.trim() || '';
                                                const bookingPhone = person.bookingContact?.trim() || '';

                                                const isFamilySelfBooking = person.bookingSource === 'family';

                                                const normalizePhone = (phone: string) =>
                                                    phone.replace(/\D/g, '').replace(/^0/, '94');

                                                const showDifferentBookingPhone =
                                                    isFamilySelfBooking &&
                                                    bookingPhone !== '' &&
                                                    registeredPhone !== '' &&
                                                    normalizePhone(bookingPhone) !== normalizePhone(registeredPhone);

                                                const primaryPhone = registeredPhone || person.contact || '';

                                                return (
                                                    <div className="flex flex-col items-center gap-1">
                                                        {primaryPhone ? (
                                                            <a
                                                                href={`tel:${primaryPhone}`}
                                                                title={t('danaAdmin.callToVerify')}
                                                                className="font-semibold text-sage-900 underline decoration-sage-300 decoration-from-font underline-offset-2 tabular-nums hover:text-sage-700"
                                                            >
                                                                {formatContact(primaryPhone)}
                                                            </a>
                                                        ) : '-'}

                                                        {showDifferentBookingPhone && (
                                                            <a
                                                                href={`tel:${bookingPhone}`}
                                                                title="Booking contact number"
                                                                className="text-sm font-semibold text-[#8a5c0f] underline decoration-[#d9c49c] underline-offset-2 tabular-nums hover:text-[#6f480b]"
                                                            >
                                                                {formatContact(bookingPhone)}
                                                            </a>
                                                        )}
                                                    </div>
                                                );
                                            })()}
                                        </td>

                                        <td className="px-3 py-3 text-center tabular-nums">
                                            {person.participants}
                                        </td>

                                        <td className="px-3 py-3 max-w-64 whitespace-normal text-center text-[0.9rem] text-ink-soft">
                                            {person.notes?.trim() || '-'}
                                        </td>
                                        <td className="px-3 py-3 text-center">
                                            <span
                                                className={`inline-block rounded border px-2 py-0.5 text-[0.85rem] font-bold ${STATUS_STYLE[person.status]}`}>
                                                {t(`danaAdmin.status${person.status}`)}
                                            </span>
                                        </td>
                                        <td className="px-4 py-3">
                                            {isTerminal ? (
                                                <div className="text-center text-sm font-semibold text-muted">
                                                    {person.status} - No actions available
                                                </div>
                                            ) : isEditing ? (
                                                <form className="flex flex-wrap items-center justify-end gap-1.5"
                                                    onSubmit={onSaveEdit}>

                                                    <input
                                                        type="number"
                                                        min={1}
                                                        max={slot.kind === 'morning' ? 8 : 10}
                                                        aria-label={t('danaAdmin.participants')}
                                                        className="h-9 w-16 rounded-md border border-line bg-white px-2 text-[0.9rem]"
                                                        value={editing.participants}
                                                        onChange={(event) => setEditing({
                                                            ...editing,
                                                            participants: event.target.value
                                                        })} />
                                                    <button type="submit"
                                                        className={`${BTN_SMALL} border-sage-800 bg-sage-800 text-white`}>
                                                        {t('common.save')}
                                                    </button>
                                                    <button type="button"
                                                        className={`${BTN_SMALL} border-line bg-white text-ink-soft`}
                                                        onClick={() => setEditing(null)}>
                                                        {t('common.cancel')}
                                                    </button>
                                                </form>
                                            ) : (
                                                <div className="flex flex-wrap items-center justify-end gap-1.5">
                                                    {person.status !== 'Approved' && (
                                                        <button type="button"
                                                            className={`${BTN_SMALL} border-[#b9d2c3] bg-[#e8f2ec] text-[#245640] hover:brightness-95`}
                                                            onClick={() => onStatus(person.id, 'Approved')}>
                                                            {t('danaAdmin.approve')}
                                                        </button>
                                                    )}
                                                    {person.status !== 'Rejected' && (
                                                        <button type="button"
                                                            className={`${BTN_SMALL} border-line bg-white text-ink-soft hover:border-sage-600`}
                                                            onClick={() => onStatus(person.id, 'Rejected')}>
                                                            {t('danaAdmin.reject')}
                                                        </button>
                                                    )}
                                                    {person.status === 'Approved' && (
                                                        <button type="button"
                                                            className={`${BTN_SMALL} border-[#b9d2c3] bg-[#e8f2ec] text-[#245640] hover:brightness-95`}
                                                            onClick={() => onStatus(person.id, 'Completed')}>
                                                            {t('danaAdmin.statusCompleted')}
                                                        </button>
                                                    )}
                                                    <button type="button"
                                                        className={`${BTN_SMALL} border-line bg-white text-ink-soft hover:border-sage-600`}
                                                        onClick={() => setEditing({
                                                            id: person.id,
                                                            participants: String(person.participants),
                                                        })}>
                                                        {t('danaAdmin.edit')}
                                                    </button>
                                                    <button type="button"
                                                        className={`${BTN_SMALL} border-[#e2b3b3] bg-white text-[#a3231c] hover:bg-[#fdeeee]`}
                                                        onClick={() => onStatus(person.id, 'Cancelled')}>
                                                        {t('danaAdmin.cancelBooking')}
                                                    </button>
                                                </div>
                                            )}
                                        </td>
                                    </tr>
                                )
                            })}
                        </tbody>
                    </table>
                </div>
            )}
        </div>
    )
}

/**
 * The "assign a family" form.
 *
 * The family field is the same searchable dropdown the registration screens use (`SelectField`), and
 * it is fed only with the families registered under `templeRef`. A checkbox switches the form to a
 * temporary family - someone from outside the temple, for a special Dana - which is typed in here and
 * never added to the temple's list.
 */
export const AssignFamilyForm = ({
    slot,
    templeRef,
    onDone,
    onCancel,
}: {
    slot: { date: string; kind: DanaKind }
    templeRef: string
    onDone: (message: string, isError: boolean) => void
    onCancel: () => void
}) => {
    const { t } = useTranslation()
    const [draft, setDraft] = useState<Draft>(emptyDraft)
    const choices = familyChoices(templeRef)

    const byId = new Map(choices.map((family) => [family.id, family]))
    const familyLabel = (familyId: string) => {
        const family = byId.get(familyId)
        return family ? `${family.name} · ${family.village} · ${formatContact(family.contact)}` : familyId
    }

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault()

        try {
            const registeredFamily = byId.get(draft.familyId)

            if (draft.temporary) {
                if (!draft.name.trim() || !draft.village.trim() || !draft.contact.trim()) {
                    throw new Error('Please enter the family name, village and contact number.')
                }
            } else if (!registeredFamily) {
                throw new Error('Please select a registered family.')
            }

            await danaAdminApi.createBooking({
                templeId: templeRef,
                familyId: draft.temporary ? null : draft.familyId,
                familyName: draft.temporary
                    ? draft.name.trim()
                    : registeredFamily!.name,
                contactNumber: draft.temporary
                    ? draft.contact.trim()
                    : registeredFamily!.contact,
                village: draft.temporary
                    ? draft.village.trim()
                    : registeredFamily!.village,
                bookingDate: slot.date,
                danaType: slot.kind,
                participants: Number(draft.participants),
                notes: null,
            })

            onDone(t('danaAdmin.assigneeAdded'), false)
        } catch (problem) {
            onDone(
                problem instanceof Error
                    ? problem.message
                    : 'Unable to assign the family.',
                true
            )
        }
    }

    return (
        <form className="mt-3 border-t border-line bg-cream/50 px-4 py-4" onSubmit={onSubmit}>
            <div className="grid gap-3 sm:grid-cols-2">
                <div className="sm:col-span-2">
                    <SelectField
                        id="dana-assign-family"
                        label={t('danaAdmin.chooseFamily')}
                        placeholder={choices.length
                            ? t('danaAdmin.chooseFamilyPlaceholder')
                            : t('danaAdmin.noTempleFamilies')}
                        options={choices.map((family) => family.id)}
                        optionLabel={familyLabel}
                        value={draft.familyId}
                        onChange={(familyId) => setDraft({ ...draft, familyId })}
                        disabled={draft.temporary || choices.length === 0}
                        searchable
                        hint={t('danaAdmin.chooseFamilyHint')}
                        texts={{
                            search: t('danaAdmin.searchFamily'),
                            searchAria: t('danaAdmin.searchFamilyAria'),
                            noMatch: t('danaAdmin.noFamilyMatch'),
                        }}
                    />
                </div>

                <label className="text-[0.92rem] font-semibold text-ink-soft sm:max-w-40">
                    {t('danaAdmin.participants')}
                    <input
                        className={`${INPUT} mt-1`}
                        type="number"
                        min={1}
                        max={slot.kind === 'morning' ? 8 : 10}
                        value={draft.participants}
                        onChange={(event) => setDraft({ ...draft, participants: event.target.value })}
                    />
                </label>
            </div>

            {/*
             * The temporary switch is its own full-width row: a checkbox floating in a grid cell sat
             * away from the fields it controls, and clicking the words did not always reach it.
             */}
            <label
                className={`mt-3 flex min-h-11 w-full cursor-pointer items-center gap-2.5 rounded-lg border px-3 py-2.5 text-[0.92rem] font-semibold transition sm:w-fit sm:min-w-96 ${draft.temporary
                    ? 'border-sage-600 bg-[#eef6f0] text-[#245640]'
                    : 'border-line bg-white text-ink-soft hover:border-sage-600'
                    }`}>
                <input type="checkbox" className="h-4 w-4 flex-none accent-[#2f6f52]" checked={draft.temporary}
                    onChange={(event) => setDraft({ ...draft, temporary: event.target.checked, familyId: '' })} />
                <span>{t('danaAdmin.temporaryToggle')}</span>
            </label>

            {draft.temporary && (
                <div className="mt-3 rounded-lg border border-dashed border-line bg-white p-3">
                    <p className="text-[0.88rem] text-muted">{t('danaAdmin.temporaryHint')}</p>
                    <div className="mt-2 grid gap-3 sm:grid-cols-3">
                        <label className="text-[0.92rem] font-semibold text-ink-soft">
                            {t('danaAdmin.familyName')}
                            <input className={`${INPUT} mt-1`} value={draft.name}
                                onChange={(event) => setDraft({ ...draft, name: event.target.value })} />
                        </label>
                        <label className="text-[0.92rem] font-semibold text-ink-soft">
                            {t('danaAdmin.village')}
                            <input className={`${INPUT} mt-1`} value={draft.village}
                                onChange={(event) => setDraft({ ...draft, village: event.target.value })} />
                        </label>
                        <label className="text-[0.92rem] font-semibold text-ink-soft">
                            {t('danaAdmin.contact')}
                            <input className={`${INPUT} mt-1`} inputMode="tel" placeholder="0771234567"
                                value={draft.contact}
                                onChange={(event) => setDraft({ ...draft, contact: event.target.value })} />
                        </label>
                    </div>
                </div>
            )}

            <div className="mt-3 flex gap-2">
                <button type="submit" className={BTN_PRIMARY}>{t('danaAdmin.assign')}</button>
                <button type="button" className={BTN_GHOST} onClick={onCancel}>{t('common.cancel')}</button>
            </div>
        </form>
    )
}