import {type FormEvent, type ReactNode, useEffect, useMemo, useState} from 'react'
import {Link, Navigate, useNavigate, useSearchParams} from 'react-router-dom'
import {CircleAlert, CircleCheck, Plus, Trash2, UserPlus} from 'lucide-react'
import {AppShell} from '../../layouts/AppShell.tsx'
import {
    AuditFootnote,
    FormActions,
    FormAlert,
    FormCard,
    FormSection,
    PageHero,
    type RailStep,
    StepRail,
    type Tone,
} from '../../components/temple/FormPageKit.tsx'
import TempleFooterWave from '../../components/TempleFooterWave.tsx'
import {SelectField} from '../../components/SelectField.tsx'
import {
    CO_ADMIN_ROLES,
    DANA_SESSION_SUGGESTIONS,
    DISTRICTS_EN,
    FACILITY_SUGGESTIONS,
    provinceForDistrict,
    PROVINCES,
    TEMPLE_TYPES,
} from '../../data/templeOptions.ts'
import type {CapacityField, CoAdministrator, TempleRecord} from '../../data/templeStatus.ts'
import {coAdminRoleShort} from '../../data/templeStatus.ts'
import {DISTRICTS} from '../../data/temples.ts'
import {adminRoutes} from '../../routes/adminRoutes.ts'
import {useAuth} from '../../context/AuthContext.tsx'
import {useTranslation} from 'react-i18next'
import {refreshMyTemples} from '../../hooks/useActiveTemple.ts'
import {usePermissions} from '../../hooks/usePermissions.ts'
import {canCreateTemple, canEditTempleRecord} from '../../data/templeAccess.ts'
import {isAllowed} from '../../data/permissions.ts'
import {ApiRequestError} from '../../services/authApi.ts'
import {templeApi, type TempleWritePayload} from '../../services/templeApi.ts'
import {toTempleRecord} from '../../services/templeRecord.ts'

/* --------------------------------- form ------------------------------------ */

type FormState = {
    name: string
    type: string
    /** Filled in only when `type` is "Other" - stored as the record's type. */
    otherType: string
    established: string
    chiefIncumbent: string
    description: string
    address: string
    village: string
    gnDivision: string
    dsDivision: string
    district: string
    province: string
    postalCode: string
    phone: string
    phoneAlt: string
    email: string
    website: string
    landExtent: string
    facilities: string[]
    capacity: CapacityField[]
    danaSessions: string[]
    bank: string
    branch: string
    accountName: string
    accountNumber: string
    coAdmins: CoAdministrator[]
}

const EMPTY: FormState = {
    name: '', type: '', otherType: '', established: '', chiefIncumbent: '', description: '',
    address: '', village: '', gnDivision: '', dsDivision: '', district: '', province: 'Western',
    postalCode: '', phone: '', phoneAlt: '', email: '', website: '', landExtent: '',
    facilities: ['Buddha Mandiraya', 'Dana Salawa'],
    capacity: [{id: 'cap-1', label: 'Dana hall', seats: ''}],
    danaSessions: ['Morning Dana'],
    bank: '', branch: '', accountName: '', accountNumber: '',
    coAdmins: [],
}

const fromRecord = (record: TempleRecord): FormState => ({
    name: record.name,
    /* A record saved before `typeOther` existed may still hold the custom text in `type`. */
    type: TEMPLE_TYPES.includes(record.type) ? record.type : 'Other',
    otherType: TEMPLE_TYPES.includes(record.type) ? (record.typeOther ?? '') : record.type,
    established: record.established,
    chiefIncumbent: record.chiefIncumbent,
    description: record.description,
    address: record.address,
    village: record.village,
    gnDivision: record.gnDivision,
    dsDivision: record.dsDivision,
    district: record.district,
    province: record.province,
    postalCode: record.postalCode,
    phone: record.phone,
    phoneAlt: record.phoneAlt,
    email: record.email,
    website: record.website,
    landExtent: record.landExtent,
    facilities: record.facilities,
    capacity: record.capacity,
    danaSessions: record.danaSessions,
    ...record.banking,
    coAdmins: record.coAdmins,
})

/** Jump list in the right rail; mirrors the section ids below. */
const FORM_SECTIONS = [
    {id: 'sec-basic', labelKey: 'temple.form.secBasic'},
    {id: 'sec-location', labelKey: 'temple.form.secLocation'},
    {id: 'sec-contact', labelKey: 'temple.form.secContact'},
    {id: 'sec-coadmin', labelKey: 'temple.form.secCoadmin'},
    {id: 'sec-facilities', labelKey: 'temple.form.secFacilities'},
    {id: 'sec-dana', labelKey: 'temple.form.secDana'},
    {id: 'sec-media', labelKey: 'temple.form.secMedia'},
]

type Errors = Partial<Record<keyof FormState, string>>

/* The registration ID is issued on approval, so it is not collected here. */
const REQUIRED: (keyof FormState)[] = ['name', 'type', 'village', 'district', 'phone', 'chiefIncumbent']

const validate = (form: FormState, t: (key: string) => string): Errors => {
    const errors: Errors = {}
    REQUIRED.forEach((field) => {
        const value = form[field]
        if (typeof value === 'string' && value.trim() === '') errors[field] = t('temple.form.vRequired')
    })
    if (form.type === 'Other' && form.otherType.trim() === '') {
        errors.otherType = t('temple.form.vOtherType')
    }
    if (form.email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(form.email)) errors.email = t('temple.form.vEmail')
    if (form.phone && !/^\+?[0-9\s-]{9,}$/.test(form.phone)) errors.phone = t('temple.form.vPhone')
    if (form.established && !/^(18|19|20)\d{2}$/.test(form.established)) errors.established = t('temple.form.vYear')
    if (form.capacity.some((row) => row.seats && !/^\d+$/.test(row.seats))) {
        errors.capacity = t('temple.form.vSeats')
    }
    if (form.coAdmins.some((row) => row.name.trim() === '' || row.email.trim() === '')) {
        errors.coAdmins = t('temple.form.vCoAdmin')
    }
    return errors
}

/** The server's field names are the form's field names, so an error lands on the right input. */
const FIELD_NAMES: (keyof FormState)[] = [
    'name', 'type', 'otherType', 'established', 'chiefIncumbent', 'description', 'address',
    'village', 'gnDivision', 'dsDivision', 'district', 'province', 'postalCode', 'phone',
    'phoneAlt', 'email', 'website', 'landExtent', 'facilities', 'capacity', 'danaSessions',
    'bank', 'branch', 'accountName', 'accountNumber', 'coAdmins',
]

const messageOf = (error: unknown): string =>
    error instanceof ApiRequestError || error instanceof Error ? error.message : 'Something went wrong.'

/** Empty text is sent as null; a capacity row without a label is dropped, not stored. */
const writePayload = (form: FormState): TempleWritePayload => {
    const emptyToNull = (value: string) => (value.trim() === '' ? null : value.trim())
    return {
        name: form.name.trim(),
        type: form.type,
        typeOther: form.type === 'Other' ? form.otherType.trim() : null,
        established: emptyToNull(form.established),
        chiefIncumbent: form.chiefIncumbent.trim(),
        description: emptyToNull(form.description),
        address: emptyToNull(form.address),
        village: form.village.trim(),
        gnDivision: emptyToNull(form.gnDivision),
        dsDivision: emptyToNull(form.dsDivision),
        district: form.district,
        province: emptyToNull(form.province),
        postalCode: emptyToNull(form.postalCode),
        phone: form.phone.trim(),
        phoneAlt: emptyToNull(form.phoneAlt),
        email: emptyToNull(form.email),
        website: emptyToNull(form.website),
        landExtent: emptyToNull(form.landExtent),
        facilities: form.facilities,
        danaSessions: form.danaSessions,
        capacity: form.capacity
            .filter((row) => row.label.trim() !== '')
            .map((row) => ({label: row.label.trim(), seats: row.seats.trim()})),
        banking: {
            bank: form.bank.trim(),
            branch: form.branch.trim(),
            accountName: form.accountName.trim(),
            accountNumber: form.accountNumber.trim(),
        },
    }
}

/** True when the person was changed in the form, so only real edits are sent. */
const coAdminChanged = (before: CoAdministrator, after: CoAdministrator) =>
    before.role !== after.role || before.name !== after.name || before.email !== after.email ||
    before.phone !== after.phone || before.reference !== after.reference ||
    before.status !== after.status

/** The kit's icon set, for components that take a node instead of a name. */
const MaterialGlyph = ({name}: { name: string }) => (
    <span className="material-symbols-outlined text-[17px] text-sky-600">{name}</span>
)

/* ------------------------------- UI atoms ---------------------------------- */

const Field = ({label, required, error, hint, children, htmlFor}: {
    label: string
    required?: boolean
    error?: string
    hint?: string
    children: ReactNode
    htmlFor?: string
}) => (
    <div className="min-w-0">
        <label className="field-label" htmlFor={htmlFor}>
            {label} {required && <span className="text-status-rose">*</span>}
        </label>
        {children}
        {error ? <p className="field-error">{error}</p> : hint ? <p className="field-hint">{hint}</p> : null}
    </div>
)

/* --------------------------------- page ------------------------------------ */

export const AddTemplePage = () => {
    const navigate = useNavigate()
    const [params] = useSearchParams()
    const {user} = useAuth()
    const {role} = usePermissions()
    const {t, i18n} = useTranslation()

    const editId = params.get('id')
    const editing = params.get('mode') === 'edit' && Boolean(editId)

    /* Edit mode opens the record the API returns - the same one the detail page shows - so the
       form never fills from stale demo data. `loadedId` records which id the form was filled from. */
    const [record, setRecord] = useState<TempleRecord | null>(null)
    const [loadedId, setLoadedId] = useState<string | null>(null)
    const [loadError, setLoadError] = useState<string | null>(null)
    const [saving, setSaving] = useState(false)
    const [saveError, setSaveError] = useState<string | null>(null)
    /* Bumped by the "Try again" button so the load effect runs once more. */
    const [retryKey, setRetryKey] = useState(0)
    const loadingRecord = editing && loadedId !== editId && loadError === null

    /* A Co-Administrator may update their assigned temple but never create one, and never
       appoint Co-Administrators. The route guard already enforces this; these flags also shape
       the form so the relevant sections simply do not appear for them. */
    const mayCreate = canCreateTemple(role)
    const mayAppointCoAdmins = isAllowed(role, 'appointCoAdmin')

    const [form, setForm] = useState<FormState>(EMPTY)
    const [errors, setErrors] = useState<Errors>({})
    const [photo, setPhoto] = useState<string | null>(null)
    const [newFacility, setNewFacility] = useState('')
    /* The role chosen in the "Appoint a Co-Administrator" dropdown. */
    const [appointRole, setAppointRole] = useState('')
    const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
        setForm((current) => ({...current, [key]: value}))
        setErrors((current) => ({...current, [key]: undefined}))
    }

    /* A district sits in exactly one province, so picking it fills the province in. The province
       box stays editable, for a record whose paperwork says otherwise. */
    const setDistrict = (value: string) => {
        setForm((current) => ({
            ...current,
            district: value,
            province: provinceForDistrict(value) || current.province,
        }))
        setErrors((current) => ({...current, district: undefined}))
    }

    const toggle = (key: 'facilities' | 'danaSessions', value: string) => {
        setForm((current) => ({
            ...current,
            [key]: current[key].includes(value)
                ? current[key].filter((item) => item !== value)
                : [...current[key], value],
        }))
    }

    const addFacility = () => {
        const value = newFacility.trim()
        if (!value) return
        setForm((current) => ({
            ...current,
            facilities: current.facilities.includes(value) ? current.facilities : [...current.facilities, value],
        }))
        setNewFacility('')
    }

    const setCapacity = (id: string, patch: Partial<CapacityField>) => {
        setForm((current) => ({
            ...current,
            capacity: current.capacity.map((row) => (row.id === id ? {...row, ...patch} : row)),
        }))
        setErrors((current) => ({...current, capacity: undefined}))
    }

    const addCapacity = () => {
        setForm((current) => ({
            ...current,
            capacity: [...current.capacity, {id: `cap-${Date.now()}`, label: '', seats: ''}],
        }))
    }

    const removeCapacity = (id: string) => {
        setForm((current) => ({...current, capacity: current.capacity.filter((row) => row.id !== id)}))
    }

    /* A temple may appoint any number of Co-Administrators and repeat a designation (an assistant
       representative, a second technical contact), so the list is never capped or filtered down. */
    const designationOptions = CO_ADMIN_ROLES

    /* Option values are stored in English (they are what the record keeps), so only the label the
       user reads is translated. `defaultValue` keeps any typed value visible as it was entered. */
    const opt = (group: string, value: string) => t(`temple.opt.${group}.${value}`, {defaultValue: value})
    const districtLabel = (value: string) =>
        i18n.language === 'si' ? (DISTRICTS.find((d) => d.en === value)?.si ?? value) : value
    const selectTexts = {
        search: t('temple.select.search'),
        searchCreate: t('temple.select.searchCreate'),
        searchAria: t('temple.select.searchAria'),
        use: t('temple.select.use'),
        newBadge: t('temple.select.new'),
        noMatch: t('temple.select.noMatch'),
    }

    const addCoAdmin = (role: CoAdministrator['role']) => {
        setForm((current) => ({
            ...current,
            coAdmins: [...current.coAdmins, {
                id: `co-${Date.now()}`,
                role,
                name: '',
                email: '',
                phone: '',
                reference: '',
                appointedOn: new Date().toISOString().slice(0, 10),
                status: 'Invited',
            }],
        }))
    }

    const setCoAdmin = (id: string, patch: Partial<CoAdministrator>) => {
        setForm((current) => ({
            ...current,
            coAdmins: current.coAdmins.map((admin) => (admin.id === id ? {...admin, ...patch} : admin)),
        }))
    }

    const removeCoAdmin = (id: string) => {
        setForm((current) => ({...current, coAdmins: current.coAdmins.filter((admin) => admin.id !== id)}))
    }

    /* The percentage is derived from the same checklist the panel renders, so the two never
       disagree (100% next to unchecked rows looked broken). */
    const checklist = useMemo(() => ([
        {label: t('temple.form.ckName'), done: form.name !== ''},
        {label: t('temple.form.ckType'), done: form.type !== ''},
        {label: t('temple.form.ckChief'), done: form.chiefIncumbent !== ''},
        {label: t('temple.form.ckLocation'), done: form.village !== '' && form.district !== ''},
        {label: t('temple.form.ckPhone'), done: form.phone !== ''},
        {label: t('temple.form.ckCapacity'), done: form.capacity.some((row) => row.seats !== '')},
        {label: t('temple.form.ckCoadmin'), done: form.coAdmins.length > 0},
        {label: t('temple.form.ckDana'), done: form.accountNumber !== ''},
    ]), [form, t])

    const filled = Math.round((checklist.filter((item) => item.done).length / checklist.length) * 100)

    /* Edit mode reads the record from the API. The form is filled once it arrives, so an empty form
       is never shown for a temple that exists. */
    useEffect(() => {
        if (!editing || !editId) return

        let live = true
        templeApi
            .get(editId)
            .then((result) => {
                if (!live) return
                const loaded = toTempleRecord(result.temple, result.access)
                setRecord(loaded)
                setForm(fromRecord(loaded))
                setLoadError(null)
                setLoadedId(editId)
            })
            .catch((error: unknown) => {
                if (!live) return
                setLoadError(messageOf(error))
            })

        return () => {
            live = false
        }
    }, [editing, editId, retryKey])

    /* Defense in depth: a Co-Administrator (or any read-only role) cannot create a temple, and can
       only edit a record they are allowed to manage. The guard sits after every hook so the hook
       order never changes between renders. */
    if (!editing && !mayCreate) return <Navigate to={adminRoutes.templeInformation} replace/>
    /* Editable only while the record is yours and its status allows it - the API refuses either way,
       so say which it is instead of bouncing silently to the list. */
    if (editing && record && !canEditTempleRecord(user, record)) {
        const frozen = record.status === 'Deletion requested'
        return (
            <AppShell footer={<TempleFooterWave/>}>
                <div className="temple-info-scope mx-auto flex max-w-[105rem] flex-col gap-4">
                    <div role="alert" className="section-card flex flex-col items-start gap-3 px-5 py-6">
                        <span className="flex items-start gap-2 text-[1rem] text-status-rose">
                            <CircleAlert size={19} className="mt-0.5 flex-none"/>
                            <span>
                                <strong className="block font-semibold">{t('temple.form.notEditable')}</strong>
                                <span className="text-ink-soft">
                                    {frozen
                                        ? t('temple.form.notEditableFrozen', {name: record.name})
                                        : t('temple.form.notEditableOwner', {name: record.name})}
                                </span>
                            </span>
                        </span>
                        <Link to={`${adminRoutes.templeInformation}/${record.id}`}
                              className="btn btn-primary btn-sm">{t('details.backToTemple')}</Link>
                    </div>
                </div>
            </AppShell>
        )
    }

    /** Writes the Co-Administrator list the form holds: appoints, changes and withdrawals. */
    const syncCoAdmins = async (templeId: string, before: CoAdministrator[]): Promise<string | null> => {
        const known = new Map(before.map((person) => [person.id, person]))
        const failures: string[] = []

        for (const person of before) {
            if (form.coAdmins.some((row) => row.id === person.id)) continue
            try {
                await templeApi.removeCoAdmin(templeId, person.id)
            } catch (error) {
                failures.push(messageOf(error))
            }
        }

        for (const row of form.coAdmins) {
            const draft = {
                role: row.role,
                name: row.name.trim(),
                email: row.email.trim(),
                phone: row.phone.trim() || null,
                reference: row.reference.trim() || null,
                status: row.status,
            }
            const existing = known.get(row.id)
            try {
                if (!existing) await templeApi.addCoAdmin(templeId, draft)
                else if (coAdminChanged(existing, row)) await templeApi.updateCoAdmin(templeId, existing.id, draft)
            } catch (error) {
                failures.push(messageOf(error))
            }
        }

        return failures.length > 0 ? failures[0] : null
    }

    const onSubmit = async (event: FormEvent) => {
        event.preventDefault()
        if (saving) return

        const nextErrors = validate(form, t)
        setErrors(nextErrors)
        setSaveError(null)
        if (Object.keys(nextErrors).length > 0) {
            document.getElementById('temple-form')?.scrollIntoView({behavior: 'smooth', block: 'start'})
            return
        }

        setSaving(true)
        try {
            const payload = writePayload(form)
            const result = editing && record
                ? await templeApi.update(record.id, payload)
                : await templeApi.create(payload)
            const savedId = result.temple.id

            /* Co-Administrators are written after the record exists. A failure there must not hide
               the fact that the temple itself was saved, so it travels on as a warning. */
            const warning = mayAppointCoAdmins
                ? await syncCoAdmins(savedId, editing && record ? record.coAdmins : [])
                : null

            /* A new temple belongs in the top bar switcher straight away, without a reload. */
            refreshMyTemples()

            navigate(`${adminRoutes.templeInformation}/${savedId}`, {
                state: {flash: editing ? 'updated' : 'created', ...(warning ? {warning} : {})},
            })
        } catch (error) {
            /* The server reports every invalid field at once, under the form's own names. */
            if (error instanceof ApiRequestError && error.errors) {
                const fieldErrors: Errors = {}
                for (const [field, message] of Object.entries(error.errors)) {
                    if (FIELD_NAMES.includes(field as keyof FormState)) {
                        fieldErrors[field as keyof FormState] = message
                    }
                }
                setErrors(fieldErrors)
                if (Object.keys(fieldErrors).length === 0) setSaveError(messageOf(error))
            } else {
                setSaveError(messageOf(error))
            }
            document.getElementById('temple-form')?.scrollIntoView({behavior: 'smooth', block: 'start'})
        } finally {
            setSaving(false)
        }
    }

    if (loadingRecord) {
        return (
            <AppShell footer={<TempleFooterWave/>}>
                <div className="temple-info-scope mx-auto flex max-w-[105rem] flex-col gap-4">
                    <div className="section-card flex items-center gap-3 px-5 py-6 text-[1rem] text-ink-soft">
                        <span aria-hidden="true"
                              className="h-4 w-4 animate-spin rounded-full border-2 border-line border-t-sage-500"/>
                        {t('temple.form.loadingRecord')}
                    </div>
                </div>
            </AppShell>
        )
    }

    if (loadError) {
        return (
            <AppShell footer={<TempleFooterWave/>}>
                <div className="temple-info-scope mx-auto flex max-w-[105rem] flex-col gap-4">
                    <div role="alert"
                         className="section-card flex flex-col items-start gap-3 px-5 py-6 text-[1rem] text-status-rose">
                        <span className="flex items-start gap-2">
                            <CircleAlert size={19} className="mt-0.5 flex-none"/>
                            <span>
                                <strong className="block font-semibold">{t('temple.form.loadFailed')}</strong>
                                <span className="text-ink-soft">{loadError}</span>
                            </span>
                        </span>
                        <span className="flex flex-wrap gap-2">
                            <button type="button" className="btn btn-primary btn-sm"
                                    onClick={() => {
                                        setLoadError(null)
                                        setRetryKey((current) => current + 1)
                                    }}>
                                {t('list.retry')}
                            </button>
                            <Link to={adminRoutes.templeInformation}
                                  className="btn btn-outline btn-sm">{t('details.backToAll')}</Link>
                        </span>
                    </div>
                </div>
            </AppShell>
        )
    }

    const assignedId = record?.registrationId ?? null
    /*
     * The journey strip, built from the same sections the page renders: one step per section, ticked
     * when that section has what the office needs. `checklist` (below) already knows those answers, so
     * the strip and the form cannot disagree about how much is done.
     */
    const stepDone: Record<string, boolean> = {
        'sec-basic': checklist[0].done && checklist[1].done && checklist[2].done,
        'sec-location': checklist[3].done,
        'sec-contact': checklist[4].done,
        'sec-coadmin': checklist[6].done,
        'sec-facilities': checklist[5].done,
        'sec-dana': checklist[7].done,
        'sec-media': photo !== null,
    }
    const stepLook: Record<string, { icon: string; tone: Tone }> = {
        'sec-basic': {icon: 'temple_buddhist', tone: 'sky'},
        'sec-location': {icon: 'location_on', tone: 'emerald'},
        'sec-contact': {icon: 'call', tone: 'amber'},
        'sec-coadmin': {icon: 'badge', tone: 'indigo'},
        'sec-facilities': {icon: 'meeting_room', tone: 'purple'},
        'sec-dana': {icon: 'volunteer_activism', tone: 'sky'},
        'sec-media': {icon: 'photo_library', tone: 'emerald'},
    }
    const steps: RailStep[] = FORM_SECTIONS
        .filter((item) => mayAppointCoAdmins || item.id !== 'sec-coadmin')
        .map((item) => ({
            id: item.id,
            label: t(item.labelKey),
            icon: stepLook[item.id].icon,
            tone: stepLook[item.id].tone,
            done: stepDone[item.id],
        }))

    return (
        <AppShell footer={<TempleFooterWave/>}>
            <div className="temple-portal temple-info-scope mx-auto flex w-full max-w-[1550px] flex-col gap-6">

                <PageHero
                    backTo={adminRoutes.templeInformation}
                    backLabel={t('temple.form.back')}
                    badges={[
                        {label: t('common.templeAdmin')},
                        {label: t('users.addPage.auditTrail'), tone: 'amber'},
                    ]}
                    lead={t('temple.form.heroLead')}
                    title={editing ? t('temple.form.editTitle') : t('temple.addNew')}
                    meta={assignedId ?? t('temple.form.regIdPending')}
                    tagline={t('common.heroTagline')}
                    verse={{line1: t('common.heroBlessingLine1'), line2: t('common.heroBlessingLine2')}}
                />

                <StepRail
                    steps={steps}
                    completionLabel={t('families.addPage.formCompletion')}
                    sectionsLabel={t('formPage.sectionsComplete', {
                        done: steps.filter((step) => step.done).length,
                        total: steps.length,
                    })}
                />

                {record?.status === 'Pending approval' && (
                    <FormAlert tone="info" icon="hourglass_top" title={t('temple.form.pendingNotice')}/>
                )}

                {record?.status === 'Changes requested' && record.reviewNote && (
                    <FormAlert tone="warn" icon="assignment_return" title={t('temple.form.reviewFrom')}>
                        {record.reviewNote}
                        <span className="mt-0.5 block">{t('temple.form.reviewResubmit')}</span>
                    </FormAlert>
                )}

                {saveError && (
                    <FormAlert tone="error" icon="error" title={t('temple.form.saveFailed')}
                               onClose={() => setSaveError(null)}>
                        {saveError}
                    </FormAlert>
                )}

                {Object.keys(errors).length > 0 && (
                    <FormAlert tone="error" icon="error"
                               title={t('temple.form.errorCount', {count: Object.keys(errors).length})}/>
                )}

                <form id="temple-form" onSubmit={onSubmit} noValidate>
                    <FormCard
                        icon="temple_buddhist"
                        badge={t('temple.form.ledgerBadge')}
                        formId={`Form ID: TPL-${new Date().getFullYear()}-REG`}
                        heading={editing ? t('temple.form.editTitle') : t('temple.form.createHeading')}
                        description={editing ? t('temple.form.editIntro') : t('temple.form.createIntro')}
                        side={record && (
                            <span
                                className="px-2.5 py-1 rounded-full text-[10.5px] font-bold uppercase tracking-wider bg-white text-sky-800 border border-sky-300 whitespace-nowrap">
                                {record.status}
                            </span>
                        )}>

                        {/* ---------------------------------------------- 1. basic information */}
                        <FormSection id="sec-basic" step={1} tone="sky" icon="temple_buddhist"
                                     title={t('temple.form.secBasic')} seal={t('users.addPage.instSeal')}>
                            <Field label={t('temple.form.fName')} required error={errors.name} htmlFor="name">
                                <input id="name" className="field-input" value={form.name}
                                       onChange={(event) => set('name', event.target.value)}
                                       placeholder={t('temple.form.phName')}/>
                            </Field>
                            {/* Open list: temples use many types, so anything can be typed. */}
                            <SelectField variant="kit" id="type" label={t('temple.form.fType')} creatable searchable
                                         icon={<MaterialGlyph name="category"/>}
                                         placeholder={t('temple.form.phType')}
                                         optionLabel={(value) => opt('type', value)} texts={selectTexts}
                                         options={TEMPLE_TYPES} value={form.type}
                                         onChange={(value) => set('type', value)} error={errors.type}
                                         hint={t('temple.form.hintType')}/>
                            {form.type === 'Other' && (
                                <Field label={t('temple.form.fOtherType')} required error={errors.otherType}
                                       htmlFor="otherType" hint={t('temple.form.hintOtherType')}>
                                    <input id="otherType" className="field-input" value={form.otherType}
                                           onChange={(event) => set('otherType', event.target.value)}
                                           placeholder={t('temple.form.phOtherType')}/>
                                </Field>
                            )}
                            <Field label={t('temple.form.fChief')} required error={errors.chiefIncumbent}
                                   htmlFor="chiefIncumbent">
                                <input id="chiefIncumbent" className="field-input" value={form.chiefIncumbent}
                                       onChange={(event) => set('chiefIncumbent', event.target.value)}
                                       placeholder={t('temple.form.phChief')}/>
                            </Field>
                            <Field label={t('temple.form.fEstablished')} error={errors.established}
                                   htmlFor="established"
                                   hint={t('temple.form.hintEstablished')}>
                                <input id="established" className="field-input" inputMode="numeric" maxLength={4}
                                       value={form.established}
                                       onChange={(event) => set('established', event.target.value)} placeholder="1892"/>
                            </Field>
                            <div className="md:col-span-2">
                                <Field label={t('temple.form.fAbout')} htmlFor="description">
                                    <textarea id="description" className="field-input min-h-24 resize-y"
                                              value={form.description}
                                              onChange={(event) => set('description', event.target.value)}
                                              placeholder={t('temple.form.phAbout')}/>
                                </Field>
                            </div>
                        </FormSection>

                        {/* ------------------------------------------------------- 2. location */}
                        <FormSection id="sec-location" step={2} tone="emerald" icon="location_on"
                                     title={t('temple.form.secLocation')} seal={t('common.required')}>
                            <div className="md:col-span-2">
                                <Field label={t('temple.form.fAddress')} htmlFor="address">
                                    <input id="address" className="field-input" value={form.address}
                                           onChange={(event) => set('address', event.target.value)}
                                           placeholder={t('temple.form.phAddress')}/>
                                </Field>
                            </div>
                            <Field label={t('temple.form.fVillage')} required error={errors.village} htmlFor="village">
                                <input id="village" className="field-input" value={form.village}
                                       onChange={(event) => set('village', event.target.value)}
                                       placeholder={t('temple.form.phVillage')}/>
                            </Field>
                            <Field label={t('temple.form.fGN')} htmlFor="gnDivision">
                                <input id="gnDivision" className="field-input" value={form.gnDivision}
                                       onChange={(event) => set('gnDivision', event.target.value)}/>
                            </Field>
                            <Field label={t('temple.form.fDS')} htmlFor="dsDivision">
                                <input id="dsDivision" className="field-input" value={form.dsDivision}
                                       onChange={(event) => set('dsDivision', event.target.value)}
                                       placeholder={t('temple.form.phDS')}/>
                            </Field>
                            <Field label={t('temple.form.fPostal')} htmlFor="postalCode">
                                <input id="postalCode" className="field-input" inputMode="numeric" maxLength={5}
                                       value={form.postalCode}
                                       onChange={(event) => set('postalCode', event.target.value)} placeholder="11500"/>
                            </Field>
                            <SelectField variant="kit" id="district" label={t('temple.form.fDistrict')} searchable
                                         icon={<MaterialGlyph name="map"/>}
                                         placeholder={t('temple.form.phDistrict')} options={DISTRICTS_EN}
                                         optionLabel={districtLabel} texts={selectTexts}
                                         value={form.district} onChange={setDistrict}
                                         error={errors.district}/>
                            {/* Filled in from the district; still changeable. */}
                            <div className="min-w-0">
                                <SelectField variant="kit" id="province" label={t('temple.form.fProvince')}
                                             icon={<MaterialGlyph name="map"/>}
                                             placeholder={t('temple.form.phProvince')} options={PROVINCES}
                                             optionLabel={(value) => opt('province', value)} texts={selectTexts}
                                             value={form.province} onChange={(value) => set('province', value)}/>
                                <p className="field-hint">{t('temple.form.hintProvince')}</p>
                            </div>
                        </FormSection>

                        {/* -------------------------------------------------------- 3. contact */}
                        <FormSection id="sec-contact" step={3} tone="amber" icon="call"
                                     title={t('temple.form.secContact')} seal={t('common.required')}>
                            <Field label={t('temple.form.fPhone')} required error={errors.phone} htmlFor="phone">
                                <input id="phone" className="field-input" value={form.phone}
                                       onChange={(event) => set('phone', event.target.value)}
                                       placeholder="+94 31 223 4478"/>
                            </Field>
                            <Field label={t('temple.form.fPhoneAlt')} htmlFor="phoneAlt">
                                <input id="phoneAlt" className="field-input" value={form.phoneAlt}
                                       onChange={(event) => set('phoneAlt', event.target.value)}
                                       placeholder="+94 77 312 6640"/>
                            </Field>
                            <Field label={t('temple.form.fEmail')} error={errors.email} htmlFor="email">
                                <input id="email" type="email" className="field-input" value={form.email}
                                       onChange={(event) => set('email', event.target.value)}
                                       placeholder="office@sambodhiviharaya.lk"/>
                            </Field>
                            <Field label={t('temple.form.fWebsite')} htmlFor="website">
                                <input id="website" className="field-input" value={form.website}
                                       onChange={(event) => set('website', event.target.value)}
                                       placeholder="sambodhiviharaya.lk"/>
                            </Field>
                        </FormSection>

                        {/* -------------------------------------------- 4. co-administrators
                            Proposal 10.2.3 names two designations, but those are starting suggestions: a
                            temple may appoint any number of people and repeat a designation. Only a role
                            that may appoint Co-Administrators sees this section. */}
                        {mayAppointCoAdmins && (
                            <FormSection id="sec-coadmin" step={4} tone="indigo" icon="badge"
                                         title={t('temple.form.secCoadmin')} seal={t('temple.form.optional')}
                                         columns={1}>
                                {errors.coAdmins && (
                                    <p role="alert" className="field-error">{errors.coAdmins}</p>
                                )}
                                {form.coAdmins.length === 0 && (
                                    <p className="rounded-xl border border-dashed border-[#CBD5E1] bg-[#F8FAFC] px-3 py-4 text-[12.5px] text-[#64748B]">
                                        {t('temple.form.coEmpty')}
                                    </p>
                                )}

                                {form.coAdmins.map((admin) => (
                                    <div key={admin.id}
                                         className="rounded-xl border border-indigo-100 bg-indigo-50/30 p-3.5">
                                        <div className="mb-2.5 flex flex-wrap items-center gap-2">
                                            <span
                                                className="badge badge-gold">{opt('roleShort', coAdminRoleShort(admin.role))}</span>
                                            <span
                                                className={`badge ${admin.status === 'Active' ? 'badge-green' : 'badge-neutral'}`}>
                                                {opt('status', admin.status)}
                                            </span>
                                            <button type="button"
                                                    className="ml-auto inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-[0.78rem] font-semibold text-muted transition hover:bg-white hover:text-status-rose"
                                                    onClick={() => removeCoAdmin(admin.id)}>
                                                <Trash2 size={13}/> {t('temple.form.remove')}
                                            </button>
                                        </div>
                                        <div className="grid gap-3 sm:grid-cols-2">
                                            <Field label={t('temple.form.fFullName')} required
                                                   htmlFor={`${admin.id}-name`}>
                                                <input id={`${admin.id}-name`} className="field-input"
                                                       value={admin.name}
                                                       placeholder={admin.role === 'Authorized Religious Representative'
                                                           ? t('temple.form.phCoNameThero')
                                                           : t('temple.form.phCoNameLay')}
                                                       onChange={(event) => setCoAdmin(admin.id, {name: event.target.value})}/>
                                            </Field>
                                            <Field label={t('temple.form.fNIC')} htmlFor={`${admin.id}-ref`}
                                                   hint={t('temple.form.hintNIC')}>
                                                <input id={`${admin.id}-ref`} className="field-input mono"
                                                       value={admin.reference}
                                                       placeholder={t('temple.form.phNIC')}
                                                       onChange={(event) => setCoAdmin(admin.id, {reference: event.target.value})}/>
                                            </Field>
                                            <Field label={t('temple.form.fEmail')} htmlFor={`${admin.id}-email`}>
                                                <input id={`${admin.id}-email`} type="email" className="field-input"
                                                       value={admin.email}
                                                       placeholder="name@example.lk"
                                                       onChange={(event) => setCoAdmin(admin.id, {email: event.target.value})}/>
                                            </Field>
                                            <Field label={t('temple.form.fPhone')} htmlFor={`${admin.id}-phone`}>
                                                <input id={`${admin.id}-phone`} className="field-input"
                                                       value={admin.phone}
                                                       placeholder="+94 77 000 0000"
                                                       onChange={(event) => setCoAdmin(admin.id, {phone: event.target.value})}/>
                                            </Field>
                                            <SelectField variant="kit" id={`${admin.id}-status`}
                                                         label={t('temple.form.fAppStatus')}
                                                         icon={<MaterialGlyph name="verified_user"/>}
                                                         placeholder={t('temple.form.phStatus')}
                                                         optionLabel={(value) => opt('status', value)}
                                                         texts={selectTexts}
                                                         options={['Invited', 'Active', 'Suspended']}
                                                         value={admin.status}
                                                         onChange={(value) => setCoAdmin(admin.id, {status: value as CoAdministrator['status']})}/>
                                            <Field label={t('temple.form.fAppointedOn')}
                                                   htmlFor={`${admin.id}-date`}>
                                                <input id={`${admin.id}-date`} type="date" className="field-input"
                                                       value={admin.appointedOn}
                                                       onChange={(event) => setCoAdmin(admin.id, {appointedOn: event.target.value})}/>
                                            </Field>
                                        </div>
                                    </div>
                                ))}

                                {/* The select and its button share one row on wide screens and stack on
                                    phones; the hint sits under the row so the two controls stay aligned. */}
                                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                                    <div className="min-w-0 sm:max-w-sm sm:flex-1">
                                        <SelectField variant="kit" id="appoint-role"
                                                     label={t('temple.form.fDesignation')}
                                                     icon={<MaterialGlyph name="person_add"/>} creatable searchable
                                                     placeholder={t('temple.form.phDesignation')}
                                                     optionLabel={(value) => opt('role', value)} texts={selectTexts}
                                                     options={designationOptions}
                                                     value={appointRole}
                                                     onChange={setAppointRole}/>
                                    </div>
                                    {/* Same height as the select beside it (h-12, 42px on large screens), so the
                                        two controls sit on one line instead of the button standing taller. */}
                                    <button type="button"
                                            className="w-full flex-none h-12 lg:h-10.5 inline-flex items-center justify-center gap-1.5 rounded-lg border-[1.5px] border-sky-300 bg-white px-4 text-[13px] font-bold text-sage-700 shadow-2xs transition hover:bg-sky-50 disabled:cursor-not-allowed disabled:opacity-60 sm:w-auto"
                                            disabled={!appointRole.trim()}
                                            onClick={() => {
                                                addCoAdmin(appointRole.trim())
                                                setAppointRole('')
                                            }}>
                                        <span className="inline-flex items-center gap-1.5">
                                            <UserPlus size={17}/> {t('temple.form.appoint')}
                                        </span>
                                    </button>
                                </div>
                                <p className="field-hint">
                                    {t('temple.form.coHintPick')} {t('temple.form.coHintAccess')}
                                </p>
                            </FormSection>
                        )}

                        {/* ------------------------------------------ 5. facilities & capacity */}
                        <FormSection id="sec-facilities" step={5} tone="purple" icon="meeting_room"
                                     title={t('temple.form.secFacilities')} seal={t('temple.form.optional')}
                                     columns={1}>
                            <div>
                                <span className="field-label">{t('temple.form.fFacilities')}</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {Array.from(new Set([...FACILITY_SUGGESTIONS, ...form.facilities])).map((facility) => {
                                        const on = form.facilities.includes(facility)
                                        return (
                                            <button key={facility} type="button" aria-pressed={on}
                                                    onClick={() => toggle('facilities', facility)}
                                                    className={`chip transition ${
                                                        on ? 'border-accent-green bg-accent-green-50 font-semibold text-accent-green' : 'hover:border-accent-green/40'
                                                    }`}>
                                                {on && <CircleCheck size={12} className="text-accent-green"/>}
                                                {opt('facility', facility)}
                                            </button>
                                        )
                                    })}
                                </div>
                                <div className="mt-2.5 flex gap-2">
                                    <input className="field-input max-w-xs" value={newFacility}
                                           onChange={(event) => setNewFacility(event.target.value)}
                                           onKeyDown={(event) => {
                                               if (event.key === 'Enter') {
                                                   event.preventDefault()
                                                   addFacility()
                                               }
                                           }}
                                           placeholder={t('temple.form.phFacility')}/>
                                    <button type="button"
                                            className="btn btn-outline btn-sm whitespace-nowrap" onClick={addFacility}>
                                        <Plus size={15}/> {t('temple.form.add')}
                                    </button>
                                </div>
                            </div>

                            <div>
                                <span className="field-label">{t('temple.form.capacity')}</span>
                                <div className="flex flex-col gap-2">
                                    {form.capacity.map((row) => (
                                        <div key={row.id} className="flex flex-wrap items-center gap-2">
                                            <input className="field-input max-w-[16rem] flex-1" value={row.label}
                                                   aria-label={t('temple.form.ariaSpace')}
                                                   placeholder={t('temple.form.phSpace')}
                                                   onChange={(event) => setCapacity(row.id, {label: event.target.value})}/>
                                            <input className="field-input max-w-32" value={row.seats}
                                                   inputMode="numeric" aria-label={t('temple.form.ariaSeats')}
                                                   placeholder={t('temple.form.phSeats')}
                                                   onChange={(event) => setCapacity(row.id, {seats: event.target.value})}/>
                                            <button type="button"
                                                    className="grid h-9 w-9 place-items-center rounded-lg border border-line text-muted hover:border-status-rose/40 hover:text-status-rose"
                                                    aria-label={t('temple.form.ariaRemoveRow', {label: row.label || t('temple.form.capacityRow')})}
                                                    onClick={() => removeCapacity(row.id)}>
                                                <Trash2 size={15}/>
                                            </button>
                                        </div>
                                    ))}
                                </div>
                                <button type="button" className="btn btn-ghost btn-sm mt-2" onClick={addCapacity}>
                                    <Plus size={15}/> {t('temple.form.addCapacity')}
                                </button>
                                {errors.capacity && <p className="field-error">{errors.capacity}</p>}
                                <p className="field-hint">{t('temple.form.hintCapacity')}</p>
                            </div>

                            <Field label={t('temple.form.fLand')} htmlFor="landExtent">
                                <input id="landExtent" className="field-input" value={form.landExtent}
                                       onChange={(event) => set('landExtent', event.target.value)}
                                       placeholder={t('temple.form.phLand')}/>
                            </Field>
                        </FormSection>

                        {/* --------------------------------------------- 6. Dana & banking */}
                        <FormSection id="sec-dana" step={6} tone="sky" icon="volunteer_activism"
                                     title={t('temple.form.secDana')} seal={t('temple.form.optional')}>
                            <div className="md:col-span-2">
                                <span className="field-label">{t('temple.form.danaSessions')}</span>
                                <div className="flex flex-wrap gap-1.5">
                                    {DANA_SESSION_SUGGESTIONS.map((session) => {
                                        const on = form.danaSessions.includes(session)
                                        return (
                                            <button key={session} type="button" aria-pressed={on}
                                                    onClick={() => toggle('danaSessions', session)}
                                                    className={`chip transition ${
                                                        on ? 'border-accent-green bg-accent-green-50 font-semibold text-accent-green' : 'hover:border-accent-green/40'
                                                    }`}>
                                                {on && <CircleCheck size={12} className="text-accent-green"/>}
                                                {opt('dana', session)}
                                            </button>
                                        )
                                    })}
                                </div>
                                <p className="field-hint">{t('temple.form.hintDana')}</p>
                            </div>
                            <Field label={t('temple.form.fBank')} htmlFor="bank">
                                <input id="bank" className="field-input" value={form.bank}
                                       onChange={(event) => set('bank', event.target.value)}
                                       placeholder={t('temple.form.phBank')}/>
                            </Field>
                            <Field label={t('temple.form.fBranch')} htmlFor="branch">
                                <input id="branch" className="field-input" value={form.branch}
                                       onChange={(event) => set('branch', event.target.value)}
                                       placeholder={t('temple.form.phVillage')}/>
                            </Field>
                            <Field label={t('temple.form.fAccName')} htmlFor="accountName">
                                <input id="accountName" className="field-input" value={form.accountName}
                                       onChange={(event) => set('accountName', event.target.value)}
                                       placeholder={t('temple.form.phAccName')}/>
                            </Field>
                            <Field label={t('temple.form.fAccNo')} htmlFor="accountNumber">
                                <input id="accountNumber" className="field-input mono" value={form.accountNumber}
                                       onChange={(event) => set('accountNumber', event.target.value)}
                                       placeholder="0072456891"/>
                            </Field>
                        </FormSection>

                        {/* --------------------------------------------------------- 7. media */}
                        <FormSection id="sec-media" step={7} tone="emerald" icon="photo_library"
                                     title={t('temple.form.secMedia')} seal={t('temple.form.optional')}
                                     columns={1}>
                            <label htmlFor="photo"
                                   className="flex cursor-pointer flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-sky-200 bg-sky-50/40 px-4 py-7 text-center transition hover:border-sage-600 hover:bg-sky-50">
                                <span
                                    className="material-symbols-outlined text-[26px] text-sage-600">add_photo_alternate</span>
                                <span className="text-[13px] font-bold text-[#0F172A]">
                                    {photo ?? t('temple.form.photoChoose')}
                                </span>
                                <span className="text-[11.5px] text-[#64748B]">{t('temple.form.photoNote')}</span>
                                <input id="photo" type="file" accept="image/png,image/jpeg" className="hidden"
                                       onChange={(event) => setPhoto(event.target.files?.[0]?.name ?? null)}/>
                            </label>
                        </FormSection>

                        {/* ------------------------------------ completeness & what happens next */}
                        <FormSection id="sec-progress" tone="purple" icon="fact_check"
                                     title={t('temple.form.completeness')} seal={`${filled}%`} columns={1}>
                            <div className="rounded-xl border border-[#E2E8F0] bg-[#F8FAFC] p-4">
                                <div className="flex items-baseline justify-between">
                                    <span className="font-serif text-[1.4rem] font-bold text-sage-900">{filled}%</span>
                                    <span className="text-[11.5px] text-[#64748B]">{t('temple.form.filled')}</span>
                                </div>
                                <div className="mt-2 h-2 w-full overflow-hidden rounded-full bg-[#E2E8F0]">
                                    <div
                                        className="h-full rounded-full bg-linear-to-r from-[#38BDF8] via-[#059669] to-[#0C4A6E] transition-all duration-500"
                                        style={{width: `${filled}%`}}/>
                                </div>
                                <ul className="m-0 mt-3 grid list-none gap-1.5 p-0 text-[12px] sm:grid-cols-2">
                                    {checklist.map((item) => (
                                        <li key={item.label} className="flex items-center gap-2">
                                            <span
                                                className={`material-symbols-outlined text-[15px] ${item.done ? 'text-[#059669]' : 'text-[#CBD5E1]'}`}>
                                                {item.done ? 'check_circle' : 'radio_button_unchecked'}
                                            </span>
                                            <span
                                                className={item.done ? 'text-[#334155]' : 'text-[#64748B]'}>{item.label}</span>
                                        </li>
                                    ))}
                                </ul>
                            </div>

                            <div className="rounded-xl border border-sky-100 bg-sky-50/50 p-4">
                                <p className="mb-2 inline-flex items-center gap-1.5 text-[12px] font-bold tracking-wider text-sage-700 uppercase">
                                    <span className="material-symbols-outlined text-[16px]">description</span>
                                    {t('temple.form.howApproval')}
                                </p>
                                <ul className="m-0 list-none space-y-1.5 p-0 text-[12.5px] text-[#334155]">
                                    {['temple.form.approval1', 'temple.form.approval2', 'temple.form.approval3'].map((key, index) => (
                                        <li key={key} className="flex gap-2">
                                            <span
                                                className="material-symbols-outlined mt-0.5 text-[15px] text-sage-600">
                                                {['verified_user', 'groups', 'account_balance'][index]}
                                            </span>
                                            {t(key)}
                                        </li>
                                    ))}
                                </ul>
                            </div>
                        </FormSection>

                        <FormActions
                            cancel={
                                <Link to={adminRoutes.templeInformation}
                                      className="w-full sm:w-auto px-4 py-2.5 rounded-xl text-[13px] font-semibold inline-flex items-center justify-center gap-1.5 transition-all hover:bg-slate-100 bg-white text-slate-700 border border-slate-300 shadow-2xs">
                                    <span className="material-symbols-outlined text-[17px]">close</span>
                                    <span>{t('common.cancel')}</span>
                                </Link>
                            }>
                            <button type="submit"
                                    className="w-full sm:w-auto py-2.5 px-5 sm:px-6 rounded-xl text-[13px] font-bold inline-flex items-center justify-center gap-2 bg-sage-600 hover:bg-sage-700 text-white active:scale-95 shadow-md shadow-sky-600/25 transition-all cursor-pointer border border-sky-400/50 disabled:cursor-wait disabled:opacity-70"
                                    disabled={saving} aria-busy={saving}>
                                <span className="material-symbols-outlined text-[18px]">
                                    {saving ? 'progress_activity' : 'how_to_reg'}
                                </span>
                                <span>
                                    {saving
                                        ? t('temple.form.saving')
                                        : editing ? t('temple.form.save') : t('temple.form.submit')}
                                </span>
                            </button>
                        </FormActions>
                    </FormCard>
                </form>

                <AuditFootnote note={t('temple.form.auditNote')}
                               badge={t('users.addPage.encryptedBadge')}/>
            </div>
        </AppShell>
    )
}