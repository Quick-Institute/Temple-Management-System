import {useMemo, useState} from 'react'
import {useTranslation} from 'react-i18next'
import {ChevronDown, CircleAlert, CircleCheck, Loader2, Plus, Save, ShieldCheck, Undo2, X} from 'lucide-react'
import {
    CO_ADMIN_LEVELS,
    CO_ADMIN_MODULES,
    type CoAdminLevel,
    type CoAdminPermissions,
    levelOf,
    moduleLabelKey,
    toPermissions,
    withLevel,
} from '../../data/coAdminPermissions'
import {ApiRequestError} from '../../services/authApi'
import {templeApi} from '../../services/templeApi'

/*
 * The permission table for one Co-Administrator.
 *
 * A real <table>, because that is what it is: one row per area of the temple's work, one choice per
 * row between "No access", "View" and "Full". The Temple Admin is the only person who sees it - the
 * server refuses the write for anybody else (PUT .../co-admins/:id/permissions).
 *
 * The table is a draft until Save is pressed: the three radios edit local state, Save sends the whole
 * object, and Reset puts the saved matrix back. Saving the whole object (rather than per-cell
 * patches) is what the server expects, and it means the person can change six rows and save once.
 *
 * Above the table there is also an "Update permission" block: pick an area, pick the level from a
 * drop-down, press Update, and the change joins the same draft. It exists because appointing somebody
 * is usually a decision about one or two areas ("she takes the Dana register"), not a pass over eight
 * rows of radios - and the list of what has been changed is visible before it is saved.
 */

type Props = {
    templeId: string
    coAdminId: string
    /** The saved matrix, as the temple record read it. */
    permissions: CoAdminPermissions | undefined
    /** True while the page is running another write, so two saves cannot overlap. */
    busy?: boolean
    /** The saved answer, so the page can put it back into its record. */
    onSaved: (permissions: CoAdminPermissions) => void
}

const messageOf = (error: unknown, fallback: string): string =>
    error instanceof ApiRequestError || error instanceof Error ? error.message : fallback

export const CoAdminPermissionTable = ({templeId, coAdminId, permissions, busy, onSaved}: Props) => {
    const {t} = useTranslation()
    /* What the server last confirmed - the table's "unchanged" position, updated after each save. */
    const [saved, setSaved] = useState<CoAdminPermissions>(() => toPermissions(permissions))
    const [draft, setDraft] = useState<CoAdminPermissions>(saved)
    const [saving, setSaving] = useState(false)
    const [error, setError] = useState('')
    const [flash, setFlash] = useState('')
    /* The "Update permission" chooser: an area, a level, and the button that applies them. */
    const [pickModule, setPickModule] = useState<(typeof CO_ADMIN_MODULES)[number]>(CO_ADMIN_MODULES[0])
    const [pickLevel, setPickLevel] = useState<CoAdminLevel>('view')

    const dirty = useMemo(
        () => CO_ADMIN_MODULES.some((module) => levelOf(draft, module) !== levelOf(saved, module)),
        [draft, saved],
    )

    const choose = (module: (typeof CO_ADMIN_MODULES)[number], level: CoAdminLevel) => {
        setDraft((current) => withLevel(current, module, level))
        setError('')
        setFlash('')
    }

    const save = async () => {
        if (saving || busy) return
        setSaving(true)
        setError('')
        setFlash('')

        try {
            const answer = await templeApi.setCoAdminPermissions(templeId, coAdminId, draft)
            const stored = toPermissions(answer.coAdmin.permissions)
            setSaved(stored)
            setDraft(stored)
            onSaved(stored)
            setFlash(t('details.permissionsSaved'))
        } catch (caught) {
            setError(messageOf(caught, t('details.permissionsFailed')))
        } finally {
            setSaving(false)
        }
    }

    const reset = () => {
        setDraft(saved)
        setError('')
        setFlash('')
    }

    const granted = CO_ADMIN_MODULES.filter((module) => levelOf(draft, module) !== 'none').length
    /* What the chooser or the radios have changed since the last save - shown so the draft is legible. */
    const changed = CO_ADMIN_MODULES.filter((module) => levelOf(draft, module) !== levelOf(saved, module))
    const pickIsNoop = levelOf(draft, pickModule) === pickLevel

    /* The chooser and the radios write to the same draft, so a chosen row is visibly ticked below. */
    const applyPick = () => choose(pickModule, pickLevel)

    return (
        <div className="mt-3 rounded-xl border border-line bg-paper">
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft px-3 py-2.5">
                <span className="inline-flex items-center gap-1.5 text-[0.95rem] font-semibold text-ink">
                    <ShieldCheck size={16} className="text-status-amber"/>
                    {t('details.permissions')}
                </span>
                <span className="text-[0.85rem] text-muted">
                    {t('details.permissionsGranted', {granted, total: CO_ADMIN_MODULES.length})}
                </span>
            </div>

            {/* ------------------------------------------------ update one permission */}
            <div className="border-b border-line-soft bg-cream/40 px-3 py-3">
                <p className="mb-2 inline-flex items-center gap-1.5 text-[0.85rem] font-bold tracking-[0.05em] text-ink-soft uppercase">
                    <Plus size={14} className="text-status-amber"/>
                    {t('details.updatePermission')}
                </p>

                <div className="flex flex-col gap-2 sm:flex-row sm:items-end">
                    <label className="min-w-0 flex-1">
                        <span className="mb-1 block text-[0.8rem] font-semibold text-ink-soft">
                            {t('details.updatePermissionArea')}
                        </span>
                        <span className="relative block">
                            <select
                                value={pickModule}
                                onChange={(event) => setPickModule(event.target.value as typeof pickModule)}
                                disabled={saving}
                                className="min-h-10 w-full appearance-none rounded-lg border border-line bg-paper pr-8 pl-3 text-[0.95rem] font-medium text-ink outline-none transition focus:border-sage-500 focus:ring-2 focus:ring-sage-500/20">
                                {CO_ADMIN_MODULES.map((module) => (
                                    <option key={module} value={module}>{t(moduleLabelKey(module))}</option>
                                ))}
                            </select>
                            <ChevronDown size={15}
                                         className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"/>
                        </span>
                    </label>

                    <label className="min-w-0 sm:w-44">
                        <span className="mb-1 block text-[0.8rem] font-semibold text-ink-soft">
                            {t('details.updatePermissionLevel')}
                        </span>
                        <span className="relative block">
                            <select
                                value={pickLevel}
                                onChange={(event) => setPickLevel(event.target.value as CoAdminLevel)}
                                disabled={saving}
                                className="min-h-10 w-full appearance-none rounded-lg border border-line bg-paper pr-8 pl-3 text-[0.95rem] font-medium text-ink outline-none transition focus:border-sage-500 focus:ring-2 focus:ring-sage-500/20">
                                {CO_ADMIN_LEVELS.map((level) => (
                                    <option key={level} value={level}>{t(`coAdmin.level.${level}`)}</option>
                                ))}
                            </select>
                            <ChevronDown size={15}
                                         className="pointer-events-none absolute top-1/2 right-2.5 -translate-y-1/2 text-muted"/>
                        </span>
                    </label>

                    <button type="button" onClick={applyPick} disabled={saving || pickIsNoop}
                            className="btn btn-outline btn-sm min-h-10 whitespace-nowrap">
                        <Plus size={15}/> {t('details.updatePermissionApply')}
                    </button>
                </div>

                <p className="mt-1.5 text-[0.8rem] text-muted">{t('details.updatePermissionHint')}</p>

                {/* The draft, spelled out: what will be sent when Save is pressed. */}
                {changed.length > 0 ? (
                    <ul className="mt-2 flex list-none flex-wrap gap-1.5 p-0">
                        {changed.map((module) => {
                            const level = levelOf(draft, module)
                            return (
                                <li key={module}>
                                    <span
                                        className="inline-flex items-center gap-1.5 rounded-full border border-accent-gold/40 bg-accent-gold-50 py-0.5 pr-1.5 pl-2.5 text-[0.82rem] font-semibold text-status-amber">
                                        {t(moduleLabelKey(module))}
                                        <span className="text-muted">→</span>
                                        {t(`coAdmin.level.${level}`)}
                                        <button type="button"
                                                onClick={() => choose(module, levelOf(saved, module))}
                                                disabled={saving}
                                                aria-label={t('details.updatePermissionUndo', {
                                                    area: t(moduleLabelKey(module)),
                                                })}
                                                className="grid h-5 w-5 place-items-center rounded-full text-status-amber/70 transition hover:bg-white hover:text-status-rose">
                                            <X size={12}/>
                                        </button>
                                    </span>
                                </li>
                            )
                        })}
                    </ul>
                ) : (
                    <p className="mt-2 text-[0.82rem] text-muted">{t('details.updatePermissionNone')}</p>
                )}
            </div>

            <div className="overflow-x-auto px-1 py-1">
                <table className="w-full border-collapse text-left">
                    <caption className="sr-only">{t('details.permissionsCaption')}</caption>
                    <thead>
                    <tr className="text-[0.78rem] font-bold tracking-[0.06em] text-muted uppercase">
                        <th scope="col" className="px-2 py-1.5">{t('details.permissionsArea')}</th>
                        {CO_ADMIN_LEVELS.map((level) => (
                            <th scope="col" key={level} className="px-2 py-1.5 text-center">
                                {t(`coAdmin.level.${level}`)}
                            </th>
                        ))}
                    </tr>
                    </thead>
                    <tbody>
                    {CO_ADMIN_MODULES.map((module) => {
                        const level = levelOf(draft, module)
                        const group = `perm-${coAdminId}-${module}`
                        return (
                            <tr key={module} className="border-t border-line-soft">
                                <th scope="row" className="px-2 py-1.5 text-[0.95rem] font-medium text-ink">
                                    {t(moduleLabelKey(module))}
                                </th>
                                {CO_ADMIN_LEVELS.map((option) => (
                                    <td key={option} className="px-2 py-1.5 text-center">
                                        <label className="inline-flex cursor-pointer items-center gap-1.5">
                                            <input
                                                type="radio"
                                                name={group}
                                                value={option}
                                                checked={level === option}
                                                disabled={saving}
                                                onChange={() => choose(module, option)}
                                                className="h-4 w-4 accent-sage-800"
                                            />
                                            <span className="sr-only">
                                                {t(moduleLabelKey(module))} - {t(`coAdmin.level.${option}`)}
                                            </span>
                                        </label>
                                    </td>
                                ))}
                            </tr>
                        )
                    })}
                    </tbody>
                </table>
            </div>

            <div className="flex flex-wrap items-center gap-2 border-t border-line-soft px-3 py-2.5">
                <button type="button" className="btn btn-primary btn-sm" onClick={save}
                        disabled={!dirty || saving || busy}>
                    {saving ? <Loader2 size={15} className="animate-spin"/> : <Save size={15}/>}
                    {saving ? t('common.saving') : t('details.permissionsSave')}
                </button>
                <button type="button" className="btn btn-outline btn-sm" onClick={reset} disabled={!dirty || saving}>
                    <Undo2 size={15}/> {t('details.permissionsReset')}
                </button>
                {error && (
                    <span role="alert" className="inline-flex items-start gap-1.5 text-[0.88rem] text-status-rose">
                        <CircleAlert size={14} className="mt-0.5 flex-none"/>{error}
                    </span>
                )}
                {flash && (
                    <span role="status" className="inline-flex items-center gap-1.5 text-[0.88rem] text-accent-green">
                        <CircleCheck size={14}/>{flash}
                    </span>
                )}
            </div>
        </div>
    )
}