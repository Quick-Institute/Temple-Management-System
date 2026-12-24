/* ------------------------------------------------------------------
   Frontend-only temple access rules.

   The backend does not exist yet, so these helpers are the single place
   the UI asks "may this signed-in demo account touch this temple record?".
   When the API arrives, the same questions should be answered server-side.
   ------------------------------------------------------------------ */

import type {DemoUser} from './demoUsers'
import type {RoleKey} from './permissions'
import {canEdit, isAllowed} from './permissions'
import {levelOf} from './coAdminPermissions'
import {canDrop, isEditable, type TempleRecord} from './templeStatus'

const sameEmail = (a?: string | null, b?: string | null) =>
    Boolean(a && b && a.trim().toLowerCase() === b.trim().toLowerCase())

/**
 * Temples this account is scoped to.
 *
 * - Super Administrator: every temple.
 * - Temple Admin: temples they own (`ownerEmail`, or any entry in `ownerEmails` - a
 *   temple can be administered by more than one Temple Admin account).
 * - Co-Administrator: the temple whose Co-Administrator list contains their email.
 *   The demo account also carries `templeName`, so that is used as a frontend
 *   fallback until backend assignments exist.
 * - Family / committee / religious representatives: their own temple by name,
 *   for read-only temple information.
 */
export const assignedTemplesFor = (
    user: DemoUser | null | undefined,
    records: TempleRecord[],
): TempleRecord[] => {
    if (!user) return []
    const role = user.role as RoleKey

    if (role === 'superAdmin') return records

    if (role === 'templeAdmin') {
        const owned = records.filter((record) =>
            sameEmail(record.ownerEmail, user.identifier) ||
            (record.ownerEmails ?? []).some((email) => sameEmail(email, user.identifier)),
        )
        if (owned.length) return owned
        return records.filter((record) => record.name === user.templeName)
    }

    if (role === 'coAdmin') {
        const appointed = records.filter((record) =>
            record.coAdmins.some((admin) => sameEmail(admin.email, user.identifier) && admin.status !== 'Suspended'),
        )
        if (appointed.length) return appointed
        /* Frontend demo fallback: the account's assigned temple name. */
        return records.filter((record) => record.name === user.templeName)
    }

    return records.filter((record) => record.name === user.templeName)
}

export const assignedTempleFor = (
    user: DemoUser | null | undefined,
    records: TempleRecord[],
): TempleRecord | undefined => assignedTemplesFor(user, records)[0]

/** May this account open the temple record at all? */
export const canAccessTemple = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => {
    if (!user || !record) return false
    /* The API resolved this from the ownership and appointment rows - trust it over the guesswork. */
    if (record.access) return record.access.canView
    return assignedTemplesFor(user, [record]).some((item) => item.id === record.id)
}

/**
 * Creating a temple is the Temple Admin's own act (§10.2.1: the Temple Admin submits the temple
 * information through the approved workflow). The Super Administrator reviews and approves it - and
 * the API refuses a create from anybody else, so the form is hidden from them as well.
 */
export const canCreateTemple = (role: RoleKey): boolean => role === 'templeAdmin'

/**
 * Approving, rejecting, suspending or sending back: the platform decision (FR-06, §14.3).
 * The API is the authority; this mirrors it for the buttons.
 */
export const canManageTempleStatus = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => {
    if (record?.access) return record.access.canManageStatus
    return Boolean(user) && (user as DemoUser).role === 'superAdmin'
}

/** May this account change temple information for this record? */
export const canManageTempleRecord = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => {
    if (!user || !record) return false
    /*
     * A Co-Administrator's edit right is a grant from their Temple Admin, not a property of the role,
     * so the server's answer is the only one that can be right. Without it (the demo records the app
     * ships) the matrix decides.
     */
    if (record.access) return record.access.canEdit
    const role = user.role as RoleKey
    if (!canEdit(role, 'manageTempleInformation')) return false
    return canAccessTemple(user, record)
}

/** Update is allowed only while the record lifecycle is editable. */
export const canEditTempleRecord = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => canManageTempleRecord(user, record) && Boolean(record && isEditable(record.status))

/**
 * Delete follows the existing lifecycle:
 * - pending / changes-requested requests can be dropped outright;
 * - active temples become a deletion request for the Super Administrator;
 * - a deletion request can be cancelled.
 */
export const canDeleteTempleRecord = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean =>
    canManageTempleRecord(user, record)
    && Boolean(record && (canDrop(record.status) || record.status === 'Active' || record.status === 'Deletion requested'))

/** Co-Administrator appointments remain a Temple Admin / Super Admin function. */
export const canAppointCoAdminFor = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => {
    if (!user || !record) return false
    /* §14.4 rule 4: the Temple Admin alone. The server answers this one too. */
    if (record.access) return record.access.canManageCoAdmins && isEditable(record.status)
    const role = user.role as RoleKey
    return canManageTempleRecord(user, record) && isAllowed(role, 'appointCoAdmin') && isEditable(record.status)
}

/**
 * Taking a confirmed deletion back, inside its three-day window.
 *
 * The office that confirmed it can undo it, and so can the temple's own administrators: the window
 * exists precisely so a temple is not lost to a decision nobody can reverse. After `deleteAfter`
 * the row is gone (or about to be), so the server refuses the restore instead.
 */
export const canRestoreTempleRecord = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => {
    if (!user || !record || record.status !== 'Deletion scheduled') return false
    const role = user.role as RoleKey
    if (role === 'superAdmin') return true
    return canAccessTemple(user, record)
}

/**
 * Registering and approving temples: the review step belongs to Quick Solutions (PVT) Ltd.
 * "Full access" in the matrix, and nobody else holds it (proposal 14.3, reviewed 2026-11-17).
 */
export const canReviewTemples = (role: RoleKey): boolean => canEdit(role, 'registerApproveTemples')

/** A request only waits for the office while it is Pending, or has changes outstanding. */
export const isAwaitingReview = (status: TempleRecord['status']): boolean =>
    status === 'Pending approval' || status === 'Changes requested'

/* ------------------------------------------------------------------
   Incoming family transfer requests

   A move from one temple to another is a decision between two temples: the
   temple being asked says yes or no, because approving it puts the family on
   that temple's register for good. That makes it a temple management act, not
   a platform one:

   - the Super Administrator does not review transfers at all - they approve
     *registrations* (14.3); a family's move never passes the platform desk;
   - the Temple Admin decides for their own temple;
   - a Co-Administrator only when their Temple Admin has granted them update
     and delete rights on the temple (the "Temple profile" row set to Full in
     the appointment matrix). A view-only grant is not enough to move a family.
   ------------------------------------------------------------------ */

/** The appointment-matrix row that carries update and delete rights on the temple. */
export const TRANSFER_REVIEW_MODULE = 'templeProfile' as const

/** May this account decide the transfer requests addressed to this one temple? */
export const canReviewTransfersFor = (
    user: DemoUser | null | undefined,
    record: TempleRecord | undefined,
): boolean => {
    if (!user || !record) return false
    const role = user.role as RoleKey

    /* The platform office reviews registrations, never a family's move between temples. */
    if (role === 'superAdmin') return false
    if (role === 'templeAdmin') return true
    if (role !== 'coAdmin') return false

    /* The server already resolved the grant: canEdit is the Temple profile row set to Full. */
    if (record.access) return record.access.canEdit

    /* Without a server answer (the demo records) the appointment matrix decides. */
    const appointment = record.coAdmins.find(
        (admin) => sameEmail(admin.email, user.identifier) && admin.status !== 'Suspended',
    )
    return levelOf(appointment?.permissions, TRANSFER_REVIEW_MODULE) === 'full'
}

/**
 * The temple list page asks a single question - "show the transfer panel or not?" - and a
 * Co-Administrator's answer comes from the temple they are appointed to.
 */
export const canReviewTransfers = (
    user: DemoUser | null | undefined,
    records: TempleRecord[],
): boolean => {
    if (!user) return false
    const role = user.role as RoleKey

    if (role === 'superAdmin') return false
    if (role === 'templeAdmin') {
        return Boolean(user.templeName?.trim()) || assignedTemplesFor(user, records).length > 0
    }
    if (role !== 'coAdmin') return false

    return canReviewTransfersFor(user, assignedTempleFor(user, records))
}