import {useEffect, useState} from 'react'
import {Link, Navigate, useLocation, useNavigate, useParams} from 'react-router-dom'
import {
    ArrowLeft,
    Banknote,
    CalendarCheck,
    CalendarClock,
    CircleAlert,
    CircleCheck,
    FileText,
    Landmark,
    Loader2,
    Lock,
    Mail,
    MapPin,
    Pause,
    Pencil,
    Phone,
    Play,
    PlusCircle,
    Printer,
    Ruler,
    ShieldCheck,
    Trash2,
    Undo2,
    UserCog,
    UserPlus,
    Users2,
    X,
} from 'lucide-react'
import {AppShell} from '../../layouts/AppShell.tsx'
import TempleFooterWave from '../../components/TempleFooterWave.tsx'
import {useTranslation} from 'react-i18next'
import type {CoAdministrator, TempleRecord} from '../../data/templeStatus.ts'
import {canDrop, coAdminRoleShort, daysUntilErase, prettyDate} from '../../data/templeStatus.ts'
import {DISTRICTS} from '../../data/temples.ts'
import {adminRoutes} from '../../routes/adminRoutes.ts'
import {useAuth} from '../../context/AuthContext.tsx'
import {refreshMyTemples} from '../../hooks/useActiveTemple.ts'
import {usePermissions} from '../../hooks/usePermissions.ts'
import {
    canAppointCoAdminFor,
    canCreateTemple,
    canDeleteTempleRecord,
    canEditTempleRecord,
    canManageTempleStatus,
    canRestoreTempleRecord,
} from '../../data/templeAccess.ts'
import {PageHero} from '../../components/temple/FormPageKit.tsx'
import {TempleReviewPanel} from '../../components/temple/TempleReviewAccess.tsx'
import {TempleDeletionDecision} from '../../components/temple/TempleDeletionDecision.tsx'
import {CoAdminPermissionTable} from '../../components/temple/CoAdminPermissionTable.tsx'
import {CO_ADMIN_MODULES, grantedCount} from '../../data/coAdminPermissions.ts'
import {TempleTransfersCard} from './temple.transfers'
import {ApiRequestError} from '../../services/authApi.ts'
import {templeApi} from '../../services/templeApi.ts'
import {toTempleRecord} from '../../services/templeRecord.ts'

/** A message from the API that reads the way the screen needs it to. */
const messageOf = (error: unknown): string =>
    error instanceof ApiRequestError || error instanceof Error ? error.message : 'Something went wrong.'

/*
 * Text sizes on this page - six steps, and nothing in between:
 *
 *   text-[11px]      the uppercase label above a value (Row, the stat cards, a committee role)
 *   text-[0.9rem]    small print: a date, an appointment footnote, a form error
 *   text-[0.95rem]   body: row values, contact lines, banners, empty states, form inputs
 *   text-[1rem]      a name or a list value (semibold), and the Co-Administrator form's title
 *   text-[1.05rem]   a group title (Block)
 *   text-[1.32rem]   the headline (font-temple); the stat values stay at 1.28rem
 *
 * The page used to carry ten sizes between 0.9rem and 1.18rem - 0.92, 0.98, 1.02, 1.04, 1.08,
 * 1.14 and 1.18 among them - so two values a line apart looked like two kinds of text. Six steps
 * read as one record, top to bottom.
 */

/** One label above one value - the only row style on this page. */
const Row = ({label, wide, children}: {
    label: string
    /** A long value (an address, a note) takes the whole width of the two-column grid. */
    wide?: boolean
    children: React.ReactNode
}) => (
    <div className={`border-b border-[#E7EEF5] py-2.5 last:border-b-0 ${wide ? 'sm:col-span-2' : ''}`}>
        <div className="text-[11px] font-bold tracking-wider text-sage-900 uppercase">{label}</div>
        <div className={`mt-0.5 text-[0.95rem] leading-relaxed font-medium wrap-break-word ${
            children === '-' || children === '' ? 'text-muted' : 'text-[#0F172A]'
        }`}>{children}</div>
    </div>
)

/**
 * One group of facts inside the record: a heading, then its rows. Everything lives in ONE section -
 * the page is read top to bottom, so nothing is hidden behind a tab.
 */
const Block = ({icon, title, action, first, grid, children}: {
    icon: React.ReactNode
    title: string
    action?: React.ReactNode
    /** The first group has no hairline above it. */
    first?: boolean
    /** Short facts sit two abreast, so the record stays one screen tall on a wide display. */
    grid?: boolean
    children: React.ReactNode
}) => (
    <div className={`${first ? '' : 'border-t border-[#E7EEF5]'} py-3.5`}>
        <div className="flex items-center gap-2.5">
            <span className="grid h-8 w-8 flex-none place-items-center rounded-lg bg-[#E6F3FB] text-[#0c7bb3]">
                {icon}
            </span>
            <h2 className="text-[1.05rem] font-bold text-[#0F172A]">{title}</h2>
            {action && <span className="ml-auto">{action}</span>}
        </div>
        <div className={grid ? 'mt-1 grid gap-x-8 sm:grid-cols-2' : 'mt-1'}>{children}</div>
    </div>
)

export const TempleDetailsPage = () => {
    const {id} = useParams<{ id: string }>()
    const {t, i18n} = useTranslation()
    const {user} = useAuth()
    const {role} = usePermissions()
    const navigate = useNavigate()

    /* The page reads the record from the API, so it shows what the server actually holds. */
    const [temple, setTemple] = useState<TempleRecord | null>(null)
    const [loadedId, setLoadedId] = useState<string | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    /* Bumped after every write (and by the retry button) so the record is read again. */
    const [reloadKey, setReloadKey] = useState(0)
    /* Which action is running, so its button can wait instead of firing twice. */
    const [busy, setBusy] = useState<string | null>(null)
    const [actionError, setActionError] = useState<string | null>(null)
    /* Which Co-Administrator is open in the form: a new one (null draft) or one being edited. */
    const [coAdminForm, setCoAdminForm] = useState<{ admin: CoAdministrator | null } | null>(null)
    /* Which Co-Administrator's permission table is open - one at a time keeps the card readable. */
    const [permissionFor, setPermissionFor] = useState<string | null>(null)
    /* Which Co-Administrator is waiting for the "Remove this appointment?" confirmation. */
    const [removing, setRemoving] = useState<string | null>(null)
    const location = useLocation()
    const flashState = location.state as { flash?: string; warning?: string } | null
    const flash = flashState?.flash
    const flashWarning = flashState?.warning

    const loading = Boolean(id) && loadedId !== id && loadError === null

    useEffect(() => {
        if (!id) return

        let live = true
        templeApi
            .get(id)
            .then((result) => {
                if (!live) return
                setTemple(toTempleRecord(result.temple, result.access))
                setLoadError(null)
                setLoadedId(id)
            })
            .catch((error: unknown) => {
                if (!live) return
                setLoadError(messageOf(error))
            })

        return () => {
            live = false
        }
    }, [id, reloadKey])

    const reload = () => setReloadKey((current) => current + 1)

    /** One write, then a fresh read - so the page never shows a status the server has moved on from. */
    const run = async (key: string, action: () => Promise<unknown>) => {
        if (busy) return
        setBusy(key)
        setActionError(null)
        try {
            await action()
            /* A restore or an approval changes the temple's status - and who may switch to it. */
            refreshMyTemples()
            reload()
        } catch (error) {
            setActionError(messageOf(error))
        } finally {
            setBusy(null)
        }
    }

    /* A record that was dropped, or an id that never existed, goes back to the list. */
    if (!id) return <Navigate to={adminRoutes.templeInformation} replace/>

    if (loadError) {
        return (
            <AppShell footer={<TempleFooterWave/>}>
                <div className="temple-info-scope flex w-full flex-col gap-5">
                    <Link to={adminRoutes.templeInformation}
                          className="inline-flex w-fit items-center gap-2 text-[0.95rem] font-semibold text-ink-soft hover:text-ink">
                        <ArrowLeft size={18}/> {t('details.backToAll')}
                    </Link>
                    <div role="alert" className="section-card flex flex-col items-start gap-3 px-5 py-6">
                        <span className="flex items-start gap-2 text-[0.95rem] text-status-rose">
                            <CircleAlert size={19} className="mt-0.5 flex-none"/>
                            <span>
                                <strong className="block font-semibold">{t('details.loadFailed')}</strong>
                                <span className="text-ink-soft">{loadError}</span>
                            </span>
                        </span>
                        <span className="flex flex-wrap gap-2">
                            <button type="button" className="btn btn-primary btn-sm"
                                    onClick={() => {
                                        setLoadError(null)
                                        reload()
                                    }}>{t('list.retry')}</button>
                            <Link to={adminRoutes.templeInformation}
                                  className="btn btn-outline btn-sm">{t('details.backToAll')}</Link>
                        </span>
                    </div>
                </div>
            </AppShell>
        )
    }

    if (loading || !temple) {
        return (
            <AppShell footer={<TempleFooterWave/>}>
                <div className="temple-info-scope flex w-full flex-col gap-5">
                    <div className="section-card flex items-center gap-3 px-5 py-6 text-[0.95rem] text-ink-soft">
                        <span aria-hidden="true"
                              className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-sage-500"/>
                        {t('details.loading')}
                    </div>
                </div>
            </AppShell>
        )
    }

    const templeId = temple.id

    /* Scoped actions: a Co-Administrator may update / delete only their assigned temple, and
       never appoint Co-Administrators or create a new temple. */
    const mayEdit = canEditTempleRecord(user, temple)
    const mayDelete = canDeleteTempleRecord(user, temple)
    const mayAppoint = canAppointCoAdminFor(user, temple)
    const mayCreate = canCreateTemple(role)
    /*
     * Register and approve temples: Full access for Quick Solutions (PVT) Ltd., nobody else (§14.3).
     * The server's own answer wins when the record came from the API, so the panel matches the API.
     */
    const mayReview = canManageTempleStatus(user, temple)
    /* Inside the three-day window the temple's own administrators can take the decision back. */
    const mayRestore = canRestoreTempleRecord(user, temple)
    const daysLeft = daysUntilErase(temple.deleteAfter)

    const seats = temple.capacity.reduce((total, row) => total + (Number(row.seats) || 0), 0)

    /* Records keep their English option values; only what the reader sees is translated. */
    const opt = (group: string, value: string) => t(`temple.opt.${group}.${value}`, {defaultValue: value})
    const district = (value: string) =>
        i18n.language === 'si' ? (DISTRICTS.find((d) => d.en === value)?.si ?? value) : value
    const date = (iso: string | null) => prettyDate(iso, i18n.language)

    return (
        <AppShell footer={<TempleFooterWave/>}>
            <div className="temple-info-scope flex w-full flex-col gap-5">

                {/* Header - the same hero the Add Temple form opens with, so a record and its form
                    read as one screen. */}
                <PageHero
                    backTo={adminRoutes.templeInformation}
                    backLabel={t('details.backToAll')}
                    badges={[
                        {label: t(`temple.status.${temple.status}`), tone: 'sky'},
                        {label: t('common.templeAdmin'), tone: 'emerald'},
                    ]}
                    lead={`${temple.village}, ${district(temple.district)}`}
                    title={temple.name}
                    meta={temple.registrationId ?? t('list.onApproval')}
                    tagline={t('common.heroTagline')}
                    verse={{line1: t('common.heroBlessingLine1'), line2: t('common.heroBlessingLine2')}}
                />

                <div className="flex flex-wrap gap-2">
                    {mayEdit && (
                        <Link to={`${adminRoutes.templeAdd}?mode=edit&id=${temple.id}`}
                              className="btn btn-primary btn-sm">
                            <Pencil size={16}/> {t('details.editTemple')}
                        </Link>
                    )}
                    <button type="button" className="btn btn-outline btn-sm" onClick={() => window.print()}>
                        <Printer size={16}/> {t('common.print')}
                    </button>
                </div>

                {role === 'coAdmin' && (
                    <div
                        className="flex items-start gap-3 rounded-xl border border-line bg-cream/70 px-4 py-3 text-[0.95rem] text-ink-soft">
                        <ShieldCheck size={19} className="mt-0.5 flex-none text-accent-purple"/>
                        <span>
                            {t('details.coAdminBanner')}
                        </span>
                    </div>
                )}

                {flash && (
                    <div role="status"
                         className="flex items-start gap-3 rounded-xl border border-accent-green/30 bg-accent-green-50 px-4 py-3 text-[0.95rem] text-accent-green">
                        <CircleCheck size={20} className="mt-0.5 flex-none"/>
                        <span>{flash === 'created' ? t('details.flashCreated') : t('details.flashSaved')}</span>
                    </div>
                )}

                {flashWarning && (
                    <div role="alert"
                         className="flex items-start gap-3 rounded-xl border border-status-amber/30 bg-accent-gold-50 px-4 py-3 text-[0.95rem] text-status-amber">
                        <CircleAlert size={20} className="mt-0.5 flex-none"/>
                        <span>{t('details.coAdminWarning', {message: flashWarning})}</span>
                    </div>
                )}

                {actionError && (
                    <div role="alert"
                         className="flex items-start gap-3 rounded-xl border border-status-rose/30 bg-lotus-50 px-4 py-3 text-[0.95rem] text-status-rose">
                        <CircleAlert size={20} className="mt-0.5 flex-none"/>
                        <span>{actionError}</span>
                    </div>
                )}

                {mayReview && (
                    <TempleDeletionDecision
                        status={temple.status}
                        deletionRequestedOn={temple.deletionRequestedOn}
                        deleteAfter={temple.deleteAfter}
                        busy={busy !== null}
                        onConfirm={() => run('delete', () => templeApi.confirmDeletion(templeId))}
                        onRestore={() => run('restore', () => templeApi.restoreDeletion(templeId))}/>
                )}

                {mayReview && (
                    <TempleReviewPanel
                        status={temple.status}
                        registrationId={temple.registrationId}
                        reviewNote={temple.reviewNote}
                        busy={busy !== null}
                        onApprove={() => run('approve', () => templeApi.approve(templeId))}
                        onRequestChanges={(note) => void run('changes', () => templeApi.requestChanges(templeId, note))}
                        onReject={(note) => void run('reject', () => templeApi.reject(templeId, note))}
                        onSuspend={(note) => void run('suspend', () => templeApi.suspend(templeId, note))}
                        onReinstate={() => run('reinstate', () => templeApi.reinstate(templeId))}/>
                )}

                {!mayReview && temple.status === 'Pending approval' && (
                    <div
                        className="flex items-start gap-3 rounded-xl border border-accent-blue/30 bg-accent-blue-50 px-4 py-3 text-[0.95rem] text-status-blue">
                        <CircleAlert size={20} className="mt-0.5 flex-none"/>
                        <span>{t('details.pendingNotice')}</span>
                    </div>
                )}

                {!mayReview && temple.status === 'Changes requested' && (
                    <div
                        className="flex items-start gap-3 rounded-xl border border-accent-purple/30 bg-accent-purple-50 px-4 py-3 text-[0.95rem] text-accent-purple">
                        <CircleAlert size={20} className="mt-0.5 flex-none"/>
                        <span><strong className="font-semibold">{t('details.changesAsked')}</strong>{' '}
                            {temple.reviewNote ?? t('details.changesDefault')} {t('details.changesTail')}</span>
                    </div>
                )}

                {/*
                  * The temple's own view of a confirmed deletion. The office sees the same facts in
                  * TempleDeletionDecision above; this is the copy that carries the restore button for
                  * the people who ran the temple, because inside the three days it is their call to make.
                  */}
                {temple.status === 'Deletion scheduled' && !mayReview && (
                    <section className="section-card overflow-hidden border-status-rose/30">
                        <div className="section-card-head">
                            <span
                                className="grid h-10 w-10 flex-none place-items-center rounded-xl bg-lotus-50 text-status-rose">
                                <CalendarClock size={20}/>
                            </span>
                            <div className="min-w-0">
                                <h2 className="font-temple text-[1.32rem] font-semibold text-ink">
                                    {t('deletion.ownerScheduledTitle')}
                                </h2>
                                <p className="text-[0.95rem] text-ink-soft">
                                    {t('deletion.scheduledBy')} · {date(temple.deletionScheduledOn)}
                                </p>
                            </div>
                            <span className="ml-auto shrink-0">
                                <span className="badge border-status-rose/30 bg-lotus-50 text-status-rose">
                                    {daysLeft === null ? '' : t('deletion.daysLeft', {count: daysLeft})}
                                </span>
                            </span>
                        </div>

                        <div className="flex flex-col gap-3 px-4 py-4 sm:px-5">
                            <p className="text-[0.95rem] text-ink-soft">
                                {t('deletion.ownerScheduledBody', {erase: date(temple.deleteAfter)})}
                            </p>
                            <p className="text-[0.95rem] text-muted">{t('deletion.permanent')}</p>
                            {mayRestore && (
                                <div className="flex flex-wrap items-center gap-2.5">
                                    <button type="button" className="btn btn-primary btn-sm"
                                            disabled={busy !== null}
                                            onClick={() => run('restore', () => templeApi.restoreDeletion(templeId))}>
                                        <Undo2 size={17}/> {t('deletion.restore')}
                                    </button>
                                    <span className="text-[0.95rem] text-muted">{t('deletion.ownerRestoreHint')}</span>
                                </div>
                            )}
                        </div>
                    </section>
                )}

                {temple.status === 'Deletion requested' && !mayReview && (
                    <div
                        className="flex flex-wrap items-center gap-3 rounded-xl border border-status-rose/30 bg-lotus-50 px-4 py-3 text-[0.95rem] text-status-rose">
                        <Trash2 size={20} className="flex-none"/>
                        <span>{t('list.askedDeleteOn', {date: date(temple.deletionRequestedOn)})}</span>
                        {mayDelete && (
                            <button type="button" className="btn btn-outline btn-sm ml-auto"
                                    disabled={busy !== null}
                                    onClick={() => run('cancel', () => templeApi.cancelDeletion(templeId))}>
                                <Undo2 size={17}/> {t('details.keepTemple')}
                            </button>
                        )}
                    </div>
                )}

                {/* Three big facts */}
                <div className="grid gap-3 sm:grid-cols-3">
                    {[
                        {
                            label: t('list.registrationId'), value: temple.registrationId ?? t('list.onApproval'),
                            icon: <ShieldCheck size={22}/>, tone: 'bg-accent-gold-50 text-status-amber'
                        },
                        {
                            label: t('details.seatsForDana'), value: String(seats), icon: <Users2 size={22}/>,
                            tone: 'bg-accent-green-50 text-accent-green'
                        },
                        {
                            label: t('details.coAdminsCount'),
                            value: String(temple.coAdmins.length),
                            icon: <UserCog size={22}/>,
                            tone: 'bg-accent-purple-50 text-accent-purple'
                        },
                    ].map((item) => (
                        <div key={item.label}
                             className="flex items-center gap-3.5 rounded-2xl border border-[#DBE7F1] bg-white px-4 py-4 shadow-[0_1px_2px_rgba(15,43,61,0.05)]">
                            <span className={`grid h-12 w-12 flex-none place-items-center rounded-xl ${item.tone}`}>
                                {item.icon}
                            </span>
                            <div className="min-w-0">
                                <div className="text-[1.28rem] leading-tight font-bold wrap-break-word text-[#0F172A]">
                                    {item.value}
                                </div>
                                <div
                                    className="mt-0.5 text-[11px] font-bold tracking-wider text-sage-900 uppercase">
                                    {item.label}
                                </div>
                            </div>
                        </div>
                    ))}
                </div>

                {/*
                  * A Co-Administrator lands on their own temple's record (/temple sends them here),
                  * so the transfer requests addressed to this temple are decided on this page - and
                  * only for an account the Temple Admin gave update and delete rights to. The card
                  * itself refuses everybody else, Super Administrator included.
                  */}
                {role === 'coAdmin' && <TempleTransfersCard templeName={temple.name}/>}

                {/*
                  * One continuous record. These facts used to sit behind five tabs (Summary, Where it
                  * is, People, Facilities & Dana, Documents), which hid most of the temple from the
                  * reader and made the page look like separate screens. They are now one section,
                  * read top to bottom, grouped by a heading - nothing is hidden behind a click.
                  */}
                <section
                    className="rounded-2xl border border-[#DBE7F1] bg-white shadow-[0_1px_2px_rgba(15,43,61,0.05)]">
                    <div className="px-4 sm:px-6">

                        {/* ---------------------------------------------------- temple information */}
                        <Block icon={<FileText size={18}/>} title={t('dash.templeInfo')} grid first>
                            <Row label={t('temple.form.fName')}>{temple.name}</Row>
                            <Row label={t('temple.form.fType')}>
                                {opt('type', temple.type)}
                                {temple.type === 'Other' && temple.typeOther ? ` - ${temple.typeOther}` : ''}
                            </Row>
                            <Row label={t('temple.form.fEstablished')}>{temple.established || '-'}</Row>
                            <Row label={t('temple.form.fChief')}>{temple.chiefIncumbent || '-'}</Row>
                            <Row label={t('temple.form.fLand')}>{temple.landExtent || '-'}</Row>
                            {temple.description && (
                                <Row label={t('details.description')} wide>
                                    <span className="font-normal text-ink-soft">{temple.description}</span>
                                </Row>
                            )}
                        </Block>

                        {/* ------------------------------------------------------------- where it is */}
                        <Block icon={<MapPin size={18}/>} title={t('details.whereItIs')} grid>
                            <Row label={t('temple.form.fAddress')} wide>{temple.address || '-'}</Row>
                            <Row label={t('temple.form.fVillage')}>{temple.village}</Row>
                            <Row label={t('temple.form.fGN')}>{temple.gnDivision || '-'}</Row>
                            <Row label={t('temple.form.fDS')}>{temple.dsDivision || '-'}</Row>
                            <Row label={t('temple.form.fDistrict')}>{district(temple.district)}</Row>
                            <Row label={t('temple.form.fProvince')}>{opt('province', temple.province)}</Row>
                            <Row label={t('temple.form.fPostal')}>{temple.postalCode || '-'}</Row>
                        </Block>

                        {/* ------------------------------------------------------------------ contact */}
                        <Block icon={<Phone size={18}/>} title={t('details.reach')} grid>
                            <Row label={t('temple.form.fPhone')}>{temple.phone || '-'}</Row>
                            <Row label={t('temple.form.fPhoneAlt')}>{temple.phoneAlt || '-'}</Row>
                            <Row label={t('temple.form.fEmail')}>
                                <span className="font-normal break-all">{temple.email || '-'}</span>
                            </Row>
                            <Row label={t('temple.form.fWebsite')}>{temple.website || '-'}</Row>
                        </Block>

                        {/* ------------------------------------------------------------- registration */}
                        <Block icon={<ShieldCheck size={18}/>} title={t('details.registration')} grid>
                            <Row label={t('list.registrationId')}>
                                {temple.registrationId
                                    ? <span className="mono font-semibold">{temple.registrationId}</span>
                                    : t('details.regGiven')}
                            </Row>
                            <Row label={t('common.status')}>{t(`temple.status.${temple.status}`)}</Row>
                            <Row label={t('details.sentForApproval')}>{date(temple.submittedOn)}</Row>
                            <Row label={t('details.approved')}>{date(temple.approvedOn)}</Row>
                            <Row label={t('details.note')} wide>
                                <span className="font-normal text-muted">{t('details.regNote')}</span>
                            </Row>
                        </Block>

                        {/* -------------------------------------------------------- co-administrators */}
                        <Block icon={<UserCog size={18}/>} title={t('details.coAdmins')}
                               action={mayAppoint ? (
                                   <button type="button" className="btn btn-outline btn-sm"
                                           onClick={() => setCoAdminForm({admin: null})}>
                                       <UserPlus size={16}/> {t('details.appoint')}
                                   </button>
                               ) : undefined}>
                            {mayAppoint && coAdminForm && (
                                <CoAdminForm templeId={templeId}
                                             admin={coAdminForm.admin}
                                             onDone={() => {
                                                 setCoAdminForm(null)
                                                 reload()
                                             }}/>
                            )}
                            {temple.coAdmins.length > 0 ? (
                                <div className="grid gap-3 pt-1 sm:grid-cols-2">
                                    {temple.coAdmins.map((admin) => (
                                        <div key={admin.id}
                                             className="rounded-xl border border-line bg-cream/40 px-4 py-3">
                                            <div className="flex flex-wrap items-center gap-2">
                                                <span
                                                    className="badge badge-gold">{opt('roleShort', coAdminRoleShort(admin.role))}</span>
                                                <span className={`badge ${
                                                    admin.status === 'Active' ? 'badge-green'
                                                        : admin.status === 'Suspended' ? 'border-status-rose/30 bg-lotus-50 text-status-rose'
                                                            : 'badge-neutral'
                                                }`}>
                                                    {opt('status', admin.status)}
                                                </span>
                                            </div>
                                            <div className="mt-2 text-[1rem] font-semibold text-ink">
                                                {admin.name || t('details.nameNotSet')}
                                            </div>
                                            <div className="mt-1.5 flex flex-col gap-1 text-[0.95rem] text-ink-soft">
                                                <span className="inline-flex items-center gap-2">
                                                    <Phone size={15} className="text-muted"/>{admin.phone || '-'}
                                                </span>
                                                <span className="inline-flex items-center gap-2 break-all">
                                                    <Mail size={15} className="text-muted"/>{admin.email || '-'}
                                                </span>
                                                <span className="text-[0.9rem] text-muted">
                                                    {t('details.appointedOn', {
                                                        date: date(admin.appointedOn),
                                                        reference: admin.reference || t('details.noReference'),
                                                    })}
                                                </span>
                                            </div>
                                            {mayAppoint && (
                                                <div className="mt-3 flex flex-wrap gap-2">
                                                    <button type="button" className="btn btn-outline btn-sm"
                                                            onClick={() => setCoAdminForm({admin})}>
                                                        <Pencil size={16}/> {t('details.edit')}
                                                    </button>
                                                    {admin.status === 'Suspended' ? (
                                                        <button type="button" className="btn btn-outline btn-sm"
                                                                disabled={busy !== null}
                                                                onClick={() => run(`co-${admin.id}`,
                                                                    () => templeApi.updateCoAdmin(templeId, admin.id, {status: 'Active'}))}>
                                                            <Play size={16}/> {t('details.resume')}
                                                        </button>
                                                    ) : (
                                                        <button type="button" className="btn btn-outline btn-sm"
                                                                disabled={busy !== null}
                                                                onClick={() => run(`co-${admin.id}`,
                                                                    () => templeApi.updateCoAdmin(templeId, admin.id, {status: 'Suspended'}))}>
                                                            <Pause size={16}/> {t('details.suspend')}
                                                        </button>
                                                    )}
                                                    {/* The permission table: what this person may reach. */}
                                                    <button type="button" className="btn btn-outline btn-sm"
                                                            aria-expanded={permissionFor === admin.id}
                                                            onClick={() => setPermissionFor((current) => current === admin.id ? null : admin.id)}>
                                                        <ShieldCheck size={16}/> {t('details.permissions')}
                                                        <span className="badge badge-muted ml-1">
                                                            {grantedCount(admin.permissions)}/{CO_ADMIN_MODULES.length}
                                                        </span>
                                                    </button>
                                                    {/* Withdrawing the appointment - asked twice, because it cannot be undone. */}
                                                    {removing === admin.id ? (
                                                        <span className="flex flex-wrap items-center gap-1.5">
                                                            <span className="text-[0.9rem] text-ink-soft">
                                                                {t('details.removeCoAdminAsk')}
                                                            </span>
                                                            <button type="button"
                                                                    className="btn btn-sm border-status-rose/40 bg-lotus-50 text-status-rose"
                                                                    disabled={busy !== null}
                                                                    onClick={() => run(`co-remove-${admin.id}`, async () => {
                                                                        await templeApi.removeCoAdmin(templeId, admin.id)
                                                                        setRemoving(null)
                                                                        setPermissionFor(null)
                                                                    })}>
                                                                {busy === `co-remove-${admin.id}`
                                                                    ? <Loader2 size={15} className="animate-spin"/>
                                                                    : <Trash2 size={15}/>}
                                                                {t('details.removeCoAdmin')}
                                                            </button>
                                                            <button type="button" className="btn btn-outline btn-sm"
                                                                    onClick={() => setRemoving(null)}>
                                                                <X size={15}/> {t('common.cancel')}
                                                            </button>
                                                        </span>
                                                    ) : (
                                                        <button type="button" className="btn btn-outline btn-sm"
                                                                onClick={() => setRemoving(admin.id)}>
                                                            <Trash2 size={16}/> {t('details.removeCoAdmin')}
                                                        </button>
                                                    )}
                                                </div>
                                            )}

                                            {mayAppoint && permissionFor === admin.id && (
                                                <CoAdminPermissionTable
                                                    templeId={templeId}
                                                    coAdminId={admin.id}
                                                    permissions={admin.permissions}
                                                    busy={busy !== null}
                                                    onSaved={(saved) => setTemple((current) => current && ({
                                                        ...current,
                                                        coAdmins: current.coAdmins.map((person) => person.id === admin.id
                                                            ? {...person, permissions: saved}
                                                            : person),
                                                    }))}/>
                                            )}
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <div className="flex flex-col items-start gap-3 py-4">
                                    <p className="text-[0.95rem] text-ink-soft">
                                        {t('details.noCoAdmins')}
                                    </p>
                                    {mayAppoint && (
                                        <button type="button" className="btn btn-primary btn-sm"
                                                onClick={() => setCoAdminForm({admin: null})}>
                                            <UserPlus size={17}/> {t('details.appointOne')}
                                        </button>
                                    )}
                                </div>
                            )}
                            {!mayAppoint && (
                                <p className="flex items-start gap-2 pt-2 text-[0.95rem] text-muted">
                                    <Lock size={16} className="mt-0.5 flex-none text-muted"/>
                                    {t('details.coAdminNoAccess')}
                                </p>
                            )}
                            <p className="flex items-start gap-2 pt-2 text-[0.95rem] text-muted">
                                <ShieldCheck size={16} className="mt-0.5 flex-none text-status-amber"/>
                                {t('details.coAdminNote')}
                            </p>
                        </Block>

                        {/* ----------------------------------------------------------- dayaka sabhawa */}
                        <Block icon={<Users2 size={18}/>} title={t('details.dayakaSabha')}>
                            {temple.committee.length > 0 ? (
                                <div className="divide-y divide-line-soft">
                                    {temple.committee.map((member) => (
                                        <div key={`${member.role}-${member.name}`}
                                             className="flex flex-wrap items-baseline justify-between gap-2 py-3">
                                            <div>
                                                <div
                                                    className="text-[11px] font-bold tracking-wider text-sage-900 uppercase">
                                                    {opt('committee', member.role)}
                                                </div>
                                                <div className="text-[1rem] font-semibold text-ink">{member.name}</div>
                                            </div>
                                            <span className="mono text-[0.95rem] text-ink-soft">{member.phone}</span>
                                        </div>
                                    ))}
                                </div>
                            ) : (
                                <p className="py-3 text-[0.95rem] text-muted">{t('details.committeeEmpty')}</p>
                            )}
                        </Block>

                        {/* -------------------------------------------------------- seating and dana */}
                        <Block icon={<Ruler size={18}/>} title={t('details.seating')}>
                            <div className="divide-y divide-line-soft">
                                {temple.capacity.length > 0 ? temple.capacity.map((row) => (
                                    <div key={row.id} className="flex items-center justify-between gap-3 py-3">
                                        <span
                                            className="text-[1rem] font-semibold text-ink">{row.label || t('details.unnamedSpace')}</span>
                                        <span
                                            className="text-[1rem] font-semibold text-ink">{t('details.seatsValue', {count: row.seats || '-'})}</span>
                                    </div>
                                )) : <p className="py-3 text-[0.95rem] text-muted">{t('details.noSeating')}</p>}
                            </div>
                            <Row label={t('details.totalSeats')}>{seats}</Row>
                        </Block>

                        <Block icon={<CircleCheck size={18}/>} title={t('details.facilities')}>
                            <div className="flex flex-wrap gap-2 pt-1">
                                {temple.facilities.length > 0
                                    ? temple.facilities.map((facility) => (
                                        <span key={facility} className="chip">
                                            <CircleCheck size={15}
                                                         className="text-accent-green"/>{opt('facility', facility)}
                                        </span>
                                    ))
                                    : <p className="text-[0.95rem] text-muted">{t('details.noFacilities')}</p>}
                            </div>
                        </Block>

                        <Block icon={<CalendarCheck size={18}/>} title={t('details.danaSessions')}>
                            <div className="flex flex-wrap gap-2 pt-1">
                                {temple.danaSessions.length > 0
                                    ? temple.danaSessions.map((session) => (
                                        <span key={session} className="chip">{opt('dana', session)}</span>
                                    ))
                                    : <p className="text-[0.95rem] text-muted">{t('details.noDana')}</p>}
                            </div>
                        </Block>

                        {/* ------------------------------------------------------------------ banking */}
                        <Block icon={<Banknote size={18}/>} title={t('details.bankAccount')} grid>
                            <Row label={t('temple.form.fBank')}>{temple.banking.bank || '-'}</Row>
                            <Row label={t('temple.form.fBranch')}>{temple.banking.branch || '-'}</Row>
                            <Row label={t('temple.form.fAccName')}>{temple.banking.accountName || '-'}</Row>
                            <Row label={t('temple.form.fAccNo')}>
                                {temple.banking.accountNumber
                                    ? <span className="mono">•••• {temple.banking.accountNumber.slice(-4)}</span>
                                    : '-'}
                            </Row>
                        </Block>

                        {/* ---------------------------------------------------------------- documents */}
                        <Block icon={<FileText size={18}/>} title={t('details.photosDocs')}>
                            {temple.documents.length > 0 ? (
                                <ul className="m-0 list-none divide-y divide-line-soft p-0">
                                    {temple.documents.map((doc) => (
                                        <li key={doc.name} className="flex items-center gap-3 py-3">
                                            <span
                                                className="grid h-10 w-10 flex-none place-items-center rounded-lg bg-cream text-[0.72rem] font-bold text-ink-soft">
                                                {doc.kind}
                                            </span>
                                            <div className="min-w-0">
                                                <div className="text-[1rem] font-medium text-ink">{doc.name}</div>
                                                <div
                                                    className="text-[0.9rem] text-muted">{t('details.docUpdated', {date: doc.updated})}</div>
                                            </div>
                                        </li>
                                    ))}
                                </ul>
                            ) : (
                                <p className="py-3 text-[0.95rem] text-muted">{t('details.noDocs')}</p>
                            )}
                        </Block>

                        {/* ------------------------------------------------------------ other actions */}
                        <Block icon={<ShieldCheck size={18}/>} title={t('details.otherActions')}>
                            <div className="flex flex-col items-start gap-3 pt-1">
                                {mayDelete && canDrop(temple.status) && (
                                    <button type="button" className="btn btn-outline" disabled={busy !== null}
                                            onClick={async () => {
                                                await run('drop', () => templeApi.drop(templeId))
                                                navigate(adminRoutes.templeInformation)
                                            }}>
                                        <Trash2 size={18}/> {t('details.removeRequest')}
                                    </button>
                                )}
                                {mayDelete && temple.status === 'Active' && (
                                    <button type="button" className="btn btn-outline" disabled={busy !== null}
                                            onClick={() => run('deletion', () => templeApi.requestDeletion(templeId))}>
                                        <Trash2 size={18}/> {t('details.askDeleteTemple')}
                                    </button>
                                )}
                                {mayDelete && temple.status === 'Deletion requested' && (
                                    <button type="button" className="btn btn-outline" disabled={busy !== null}
                                            onClick={() => run('cancel', () => templeApi.cancelDeletion(templeId))}>
                                        <Undo2 size={18}/> {t('details.keepTemple')}
                                    </button>
                                )}
                                {mayCreate && (
                                    <Link to={adminRoutes.templeAdd} className="btn btn-ghost">
                                        <PlusCircle size={18}/> {t('details.addAnother')}
                                    </Link>
                                )}
                                <p className="text-[0.95rem] text-muted">{t('details.deleteNote')}</p>
                            </div>
                        </Block>
                    </div>
                </section>

                <div className="flex flex-wrap items-center gap-3 text-[0.95rem] text-muted">
                    <Landmark size={17} className="text-muted"/>
                    {t('nav.templeInformation')}
                    <Link to={adminRoutes.templeInformation} className="subtle-link ml-auto text-[0.95rem]">
                        <ArrowLeft size={17}/> {t('details.backToAll')}
                    </Link>
                </div>

            </div>
        </AppShell>
    )
}

/* ------------------------------------------------------------------
   Appointing, and changing, a Co-Administrator - right on the temple
   page. One person may hold only one temple, so the email is checked
   against every temple before the record is saved.
   ------------------------------------------------------------------ */

const CO_ADMIN_ROLES = [
    'Authorized Religious Representative',
    'Designated Technical Administrator',
    'Assistant Administrator',
    'Treasurer',
    'Secretary',
]

const Field = ({label, children}: { label: string; children: React.ReactNode }) => (
    <label className="flex flex-col gap-1">
        <span className="text-[0.95rem] font-semibold text-ink">{label}</span>
        {children}
    </label>
)

const inputClass = 'rounded-xl border border-line bg-white px-3 py-2.5 text-[0.95rem] text-ink placeholder:text-muted focus:border-sage-400 focus:outline-none'

const CoAdminForm = ({templeId, admin, onDone}: {
    templeId: string
    admin: CoAdministrator | null
    onDone: () => void
}) => {
    const {t} = useTranslation()
    const [role, setRole] = useState(admin?.role ?? CO_ADMIN_ROLES[0])
    const [name, setName] = useState(admin?.name ?? '')
    const [email, setEmail] = useState(admin?.email ?? '')
    const [phone, setPhone] = useState(admin?.phone ?? '')
    const [reference, setReference] = useState(admin?.reference ?? '')
    const [status, setStatus] = useState<CoAdministrator['status']>(admin?.status ?? 'Active')
    const [error, setError] = useState('')
    const [saving, setSaving] = useState(false)

    const save = async () => {
        if (saving) return
        setSaving(true)
        setError('')
        const draft = {
            role,
            name: name.trim(),
            email: email.trim(),
            phone: phone.trim() || null,
            reference: reference.trim() || null,
            status,
        }
        try {
            if (admin) await templeApi.updateCoAdmin(templeId, admin.id, draft)
            else await templeApi.addCoAdmin(templeId, draft)
            onDone()
        } catch (saveError) {
            /* The server refuses a second appointment of the same person, and says why. */
            setError(messageOf(saveError))
        } finally {
            setSaving(false)
        }
    }

    return (
        <div className="my-4 rounded-xl border border-sage-200 bg-cream/60 p-4">
            <h3 className="font-temple text-[1.05rem] text-ink">
                {admin ? `${t('details.edit')} ${admin.name}` : t('details.newCoAdmin')}
            </h3>
            <p className="mt-0.5 text-[0.95rem] text-ink-soft">
                {t('details.coAdminFormNote')}
            </p>

            <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field label={t('temple.form.fDesignation')}>
                    <select value={role} onChange={(event) => setRole(event.target.value)} className={inputClass}>
                        {CO_ADMIN_ROLES.map((option) => (
                            <option key={option}
                                    value={option}>{t(`temple.opt.role.${option}`, {defaultValue: option})}</option>
                        ))}
                    </select>
                </Field>
                <Field label={t('details.fullName')}>
                    <input value={name} onChange={(event) => setName(event.target.value)}
                           placeholder={t('details.phFullName')} className={inputClass}/>
                </Field>
                <Field label={t('temple.form.fEmail')}>
                    <input value={email} onChange={(event) => setEmail(event.target.value)}
                           placeholder="person@example.com" className={inputClass}/>
                </Field>
                <Field label={t('temple.form.fPhone')}>
                    <input value={phone} onChange={(event) => setPhone(event.target.value)}
                           placeholder="07X XXX XXXX" className={inputClass}/>
                </Field>
                <Field label={t('details.reference')}>
                    <input value={reference} onChange={(event) => setReference(event.target.value)}
                           placeholder={t('details.optional')} className={inputClass}/>
                </Field>
                <Field label={t('common.status')}>
                    <select value={status}
                            onChange={(event) => setStatus(event.target.value as CoAdministrator['status'])}
                            className={inputClass}>
                        <option value="Active">{t('temple.opt.status.Active')}</option>
                        <option value="Invited">{t('temple.opt.status.Invited')}</option>
                        <option value="Suspended">{t('temple.opt.status.Suspended')}</option>
                    </select>
                </Field>
            </div>

            {error && (
                <p className="mt-3 flex items-start gap-2 rounded-xl border border-status-rose/30 bg-lotus-50 px-3 py-2 text-[0.9rem] text-status-rose">
                    <CircleAlert size={16} className="mt-0.5 flex-none"/>{error}
                </p>
            )}

            <div className="mt-3 flex flex-wrap gap-2">
                <button type="button" className="btn btn-primary btn-sm" onClick={save}
                        disabled={saving} aria-busy={saving}>
                    <ShieldCheck size={16}/>{' '}
                    {saving ? t('temple.form.saving') : admin ? t('details.saveChanges') : t('details.appoint')}
                </button>
                <button type="button" className="btn btn-ghost btn-sm" onClick={onDone}>{t('common.cancel')}</button>
            </div>
        </div>
    )
}