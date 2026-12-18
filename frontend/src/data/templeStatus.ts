/* ------------------------------------------------------------------
   Temple record types and the small helpers that read them.

   Kept apart from templeStore.tsx so that file exports the provider component only
   (React fast refresh), and so pages can import the status rules without pulling in the store.
   ------------------------------------------------------------------ */

export type TempleStatus =
/** Submitted, waiting for the Super Administrator. No registration ID yet. */
    | 'Pending approval'
    /** Approved and live, with a registration ID. */
    | 'Active'
    /** The Super Administrator sent it back for correction; editable, not live. */
    | 'Changes requested'
    /** The Super Administrator refused the registration (FR-06). Closed; may be submitted again. */
    | 'Rejected'
    /** A live temple whose platform access has been withdrawn (FR-06). Reversible. */
    | 'Suspended'
    /** Active, but a deletion request is waiting for system administrator approval. */
    | 'Deletion requested'
    /**
     * The office confirmed the deletion. The temple is disconnected from its users now, and its
     * record is erased when `deleteAfter` arrives - three days later.
     */
    | 'Deletion scheduled'

/**
 * What the API says this caller may do with one record (§14.3 / §14.4), computed on the server.
 *
 * The screens read this instead of guessing from the role, so a button can never be offered for an
 * operation the API would refuse - and a Co-Administrator's grant decides what appears.
 */
export type TempleAccess = {
    relationship: 'super-admin' | 'temple-admin' | 'co-admin' | 'committee-member' | 'family-user' | 'none'
    isSuperAdmin: boolean
    isOwner: boolean
    isCoAdmin: boolean
    permissions: CoAdminPermissions
    canView: boolean
    canEdit: boolean
    canManageCoAdmins: boolean
    canManageStatus: boolean
    canConfirmDeletion: boolean
    reason: string | null
}

export type CapacityField = {
    id: string
    label: string
    seats: string
}

/**
 * A Co-Administrator appointed by the Temple Admin (proposal 10.2.3). A temple may appoint as
 * many as it needs; the proposal names two designations - an Authorized Religious Representative
 * and a Designated Technical Administrator - but the list is not capped and the designation is
 * free text. No appointment gives platform-level (Super Administrator) access.
 */
/** Any designation can be appointed; these two are the ones the proposal names. */
export type CoAdministratorRole = string

/* The matrix lives in its own module so the server's module list and the screen's have one shape. */
import type {CoAdminPermissions} from './coAdminPermissions'

export type CoAdministrator = {
    id: string
    role: CoAdministratorRole
    name: string
    email: string
    phone: string
    /** NIC or staff/office reference the temple keeps on file. */
    reference: string
    appointedOn: string
    status: 'Active' | 'Invited' | 'Suspended'
    /**
     * What this Co-Administrator may reach; an absent module is "none", and the whole field is absent
     * on a record that has never been granted anything (the demo data and a fresh appointment).
     */
    permissions?: CoAdminPermissions
}

export type CommitteeMember = {
    role: string
    name: string
    phone: string
}

export type TempleDocument = {
    name: string
    kind: string
    updated: string
}

export type TempleRecord = {
    /** Internal id used in the URL; never shown to users. */
    id: string
    /** Assigned by the system administrator on approval - null until then. */
    registrationId: string | null
    name: string
    type: string
    /** The free text typed when `type` is "Other"; empty for every other type. */
    typeOther?: string
    status: TempleStatus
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
    banking: { bank: string; branch: string; accountName: string; accountNumber: string }
    coAdmins: CoAdministrator[]
    committee: CommitteeMember[]
    documents: TempleDocument[]
    submittedOn: string
    approvedOn: string | null
    deletionRequestedOn: string | null
    /** The day the office confirmed the deletion. */
    deletionScheduledOn: string | null
    /** The day the record is erased while the deletion is waiting out its three days. */
    deleteAfter: string | null
    /** Set when the system administrator asks for a correction. */
    reviewNote: string | null
    /**
     * The Temple Admin (by sign-in email) who controls this temple. A chief incumbent may hold more
     * than one temple, which is why the temple admin can switch between them.
     */
    ownerEmail?: string
    /**
     * Further Temple Admin accounts that hold the same rights over this temple - a second incumbent,
     * or an assistant who administers the Dana and the register alongside the chief incumbent.
     */
    ownerEmails?: string[]
    /**
     * The server's answer to "what may this caller do with this record". Present on a record that
     * came from `GET /api/temple-records/:id`; absent on the demo/seed records the app ships.
     */
    access?: TempleAccess
}

/** Short label for a designation badge; unknown designations show as typed. */
export const coAdminRoleShort = (role: string) => CO_ADMIN_SHORT[role] ?? role

const CO_ADMIN_SHORT: Record<string, string> = {
    'Authorized Religious Representative': 'Religious Representative',
    'Designated Technical Administrator': 'Technical Administrator',
}

/**
 * A record's own information can be maintained while it is live or still in the workflow. A suspended
 * temple is frozen (the platform withdrew its access), as is one that is being deleted.
 */
export const isEditable = (status: TempleStatus) =>
    status === 'Active' || status === 'Pending approval' || status === 'Changes requested'

/**
 * Only a request that has not been approved may be dropped outright. A rejected request can be
 * cleared away as well - it is closed, and the temple may submit a fresh registration.
 */
export const canDrop = (status: TempleStatus) =>
    status === 'Pending approval' || status === 'Changes requested' || status === 'Rejected'

/** Whole days left before the record is erased; 0 on the day itself, null when nothing is scheduled. */
export const daysUntilErase = (deleteAfter: string | null): number | null => {
    if (!deleteAfter) return null
    const end = new Date(`${deleteAfter}T00:00:00`)
    if (Number.isNaN(end.getTime())) return null
    const today = new Date()
    today.setHours(0, 0, 0, 0)
    return Math.max(Math.ceil((end.getTime() - today.getTime()) / 86_400_000), 0)
}

/**
 * A temple's review state, as the record screens talk about it.
 *
 * Registration writes its own verdict into the same row - a temple that comes in through the
 * registration form starts as 'approved'. That word means "the office let this temple in", which on
 * these screens is simply an Active temple, and a status that is not in the union would leave every
 * colour map below without a key (the crash was `Cannot read properties of undefined (reading 'ring')`).
 * Everything is funnelled through here, so a new or unexpected value can never do that again.
 */
const KNOWN: TempleStatus[] = [
    'Active',
    'Pending approval',
    'Changes requested',
    'Rejected',
    'Suspended',
    'Deletion requested',
    'Deletion scheduled',
]

export const normaliseTempleStatus = (value: unknown): TempleStatus => {
    const raw = typeof value === 'string' ? value.trim() : ''
    if ((KNOWN as string[]).includes(raw)) return raw as TempleStatus
    if (raw.toLowerCase() === 'approved') return 'Active'
    return 'Active'
}

export const statusTone: Record<TempleStatus, string> = {
    Active: 'border-accent-green/30 bg-accent-green-50 text-accent-green',
    'Pending approval': 'border-accent-blue/30 bg-accent-blue-50 text-status-blue',
    'Changes requested': 'border-accent-purple/30 bg-accent-purple-50 text-accent-purple',
    Rejected: 'border-status-rose/30 bg-rose-50 text-rose-700',
    Suspended: 'border-status-amber/30 bg-accent-gold-50 text-status-amber',
    'Deletion requested': 'border-status-rose/30 bg-lotus-50 text-status-rose',
    'Deletion scheduled': 'border-status-rose/40 bg-lotus-50 text-rose-700',
}

/* Sinhala month names are spelled out rather than taken from Intl: a browser with a reduced
   locale set (and some headless builds) silently falls back to English for 'si-LK'. */
const SI_MONTHS = [
    'ජනවාරි', 'පෙබරවාරි', 'මාර්තු', 'අප්‍රේල්', 'මැයි', 'ජූනි',
    'ජූලි', 'අගෝස්තු', 'සැප්තැම්බර්', 'ඔක්තෝබර්', 'නොවැම්බර්', 'දෙසැම්බර්',
]

export const prettyDate = (iso: string | null, language?: string) => {
    if (!iso) return '-'
    const date = new Date(`${iso}T00:00:00`)
    if (Number.isNaN(date.getTime())) return '-'
    if (language === 'si') {
        const day = String(date.getDate()).padStart(2, '0')
        return `${day} ${SI_MONTHS[date.getMonth()]} ${date.getFullYear()}`
    }
    return date.toLocaleDateString('en-GB', {day: '2-digit', month: 'short', year: 'numeric'})
}