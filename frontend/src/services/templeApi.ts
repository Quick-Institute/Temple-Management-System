import {fetchShared} from './fetchShared'
/*
 * HTTP client for the temple-information endpoints (backend/src/controllers/templeRecords.ts).
 *
 * Reads are public; writes need the signed-in user's JWT, which travels as `Authorization: Bearer …`
 * from the session `authService` keeps. Errors are thrown as `ApiRequestError`, the same type the
 * auth calls use, so a screen already knows how to read `code`, `errors` and `message`.
 *
 * Base URL: `VITE_API_URL` when set, otherwise the relative `/api` that the Vite dev server proxies
 * to Express (vite.config.ts) - so the browser never needs the API's host.
 */
import {ApiRequestError} from './authApi'
import {authService} from './authService'
import type {TempleAccess} from '../data/templeStatus'

/** The four statuses the register moves through. Matches the frontend's TempleStatus exactly. */
export type TempleApiStatus =
    | 'Pending approval'
    | 'Active'
    | 'Changes requested'
    /** The office refused the registration, with a reason (FR-06). */
    | 'Rejected'
    /** Live temple whose platform access has been withdrawn (FR-06). Reversible. */
    | 'Suspended'
    | 'Deletion requested'
    /** Confirmed by the office: disconnected now, erased when `deleteAfter` arrives. */
    | 'Deletion scheduled'

/** One row of `GET /api/temple-records` - what the list card is drawn from. */
export type TempleSummary = {
    id: string
    /** Assigned on approval; null while the request waits. */
    registrationId: string | null
    name: string
    type: string | null
    status: TempleApiStatus
    village: string | null
    district: string | null
    /** YYYY-MM-DD, or null. */
    submittedOn: string | null
    approvedOn: string | null
    /** The Super Administrator's note when the request was sent back. */
    reviewNote: string | null
    /** YYYY-MM-DD once the deletion is confirmed: the day the record is erased. */
    deleteAfter: string | null
    /** YYYY-MM-DD while a deletion request is waiting, otherwise null. */
    deletionRequestedOn: string | null
    coAdminCount: number
    /** Seats summed from every capacity row. */
    seats: number
    /**
     * The Temple Admin who sent the request - joined from the record's owner email. Null on a record
     * with no owner on file, or on a deployment whose users table is not built yet.
     */
    applicantName: string | null
    applicantEmail: string | null
    applicantPhone: string | null
    applicantDesignation: string | null
    /** What this caller may do with this temple - the same answer `GET /:id` returns. */
    access?: TempleAccess
}

/** How many records sit in each status - the tab badges and the header figures. */
export type TempleCounts = Record<'all' | TempleApiStatus, number>

export type TempleListResult = {
    success: true
    /** Rows in this page. */
    count: number
    /** Rows in the whole filtered set. */
    total: number
    page: number
    limit: number
    pages: number
    counts: TempleCounts
    temples: TempleSummary[]
}

/** One row of `GET /api/temple-directory` - the public fields of an approved temple. */
export type TempleDirectoryRow = {
    id: string
    registrationId: string | null
    name: string
    type: string | null
    village: string | null
    district: string | null
    province: string | null
    phone: string | null
    website: string | null
    description: string | null
    facilities: string[]
    danaSessions: string[]
}

export type TempleDirectoryResult = {
    success: true
    count: number
    total: number
    temples: TempleDirectoryRow[]
}

export type TempleListQuery = {
    /** 'all' or one status; omitted means every status. */
    status?: string
    /** Matched against name, village, district and registration ID. */
    search?: string
    /**
     * On GET /temple-records/mine: keep temples whose deletion was confirmed, for the three days
     * they can still be restored. Ignored on the platform register, which shows them anyway.
     */
    includeScheduled?: boolean
    page?: number
    limit?: number
}

/** One Co-Administrator as the API returns it. */
export type TempleApiCoAdmin = {
    id: string
    role: string
    name: string
    email: string
    phone: string | null
    reference: string | null
    /** YYYY-MM-DD, or null for a record that has never been appointed. */
    appointedOn: string | null
    status: 'Active' | 'Invited' | 'Suspended'
    /** { "donations": "view", "events": "full" } - an absent module means no access. */
    permissions?: Record<string, 'view' | 'full'>
}

/**
 * The whole record behind `GET /api/temple-records/:id` - every field the detail and add/edit
 * screens render. Optional text fields come back as null, so a screen must map them before use.
 */
export type TempleApiRecord = {
    id: string
    registrationId: string | null
    name: string
    type: string | null
    /** The free text typed when `type` is "Other". */
    typeOther: string | null
    status: TempleApiStatus
    established: string | null
    chiefIncumbent: string | null
    description: string | null
    address: string | null
    village: string | null
    gnDivision: string | null
    dsDivision: string | null
    district: string | null
    province: string | null
    postalCode: string | null
    phone: string | null
    phoneAlt: string | null
    email: string | null
    website: string | null
    landExtent: string | null
    facilities: string[]
    danaSessions: string[]
    capacity: { id: string; label: string | null; seats: string | null }[]
    banking: { bank: string; branch: string; accountName: string; accountNumber: string }
    coAdmins: TempleApiCoAdmin[]
    committee: { role: string; name: string; phone: string | null }[]
    documents: { name: string; kind: string | null; updated: string | null }[]
    submittedOn: string | null
    approvedOn: string | null
    deletionRequestedOn: string | null
    /** The day the office confirmed the deletion. */
    deletionScheduledOn: string | null
    /** The day the record is erased, three days after the confirmation. */
    deleteAfter: string | null
    reviewNote: string | null
    /** The account that submitted the record. */
    ownerEmail: string | null
    /** Every account allowed to manage it. */
    ownerEmails: string[]
}

/**
 * What `POST /api/temple-records` and `PATCH /api/temple-records/:id` accept - the same names the
 * add/edit form uses. Empty optional text may be `null`; the server trims and stores null anyway.
 */
export type TempleWritePayload = {
    name: string
    type: string
    typeOther?: string | null
    established?: string | null
    chiefIncumbent: string
    description?: string | null
    address?: string | null
    village: string
    gnDivision?: string | null
    dsDivision?: string | null
    district: string
    province?: string | null
    postalCode?: string | null
    phone: string
    phoneAlt?: string | null
    email?: string | null
    website?: string | null
    landExtent?: string | null
    facilities?: string[]
    danaSessions?: string[]
    capacity?: { label: string; seats: string }[]
    banking?: { bank: string; branch: string; accountName: string; accountNumber: string }
}

/** A Co-Administrator as the form sends one. */
export type CoAdminWritePayload = {
    role: string
    name: string
    email: string
    phone?: string | null
    reference?: string | null
    status?: 'Active' | 'Invited' | 'Suspended'
}

export type TempleRecordResult = {
    success: true
    message?: string
    temple: TempleApiRecord
    /** What the caller may do with this record. Absent only on an older deployment. */
    access?: TempleAccess
}

/** The Co-Administrator endpoints answer with the single person they touched, not the record. */
export type CoAdminResult = { success: true; message?: string; coAdmin: TempleApiCoAdmin }

export type {TempleAccess}


const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

type RequestOptions = {
    method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE'
    body?: unknown
    /** Send the session's JWT - the write endpoints and /mine need one. */
    signedIn?: boolean
    /** Prevent browsers from treating authenticated assignment responses as reusable public cache entries. */
    cache?: RequestCache
}

async function request<T>(path: string, {
    method = 'GET',
    body,
    signedIn = false,
    cache
}: RequestOptions = {}): Promise<T> {
    const token = signedIn ? authService.token() : null

    let response: Response
    try {
        response = await fetchShared(`${BASE_URL}${path}`, {
            method,
            ...(cache ? {cache} : {}),
            headers: {
                Accept: 'application/json',
                ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
                ...(token ? {Authorization: `Bearer ${token}`} : {}),
            },
            ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        })
    } catch {
        /* Wrong port, server not started, or offline - not the API's answer, so say so plainly. */
        throw new ApiRequestError(
            'Cannot reach the server. Check that the API is running, then try again.',
            0,
        )
    }

    const data = (await response.json().catch(() => null)) as
        | (Record<string, unknown> & { message?: string; code?: string; errors?: Record<string, string> })
        | null

    if (!response.ok) {
        throw new ApiRequestError(
            data?.message || `Request failed with status ${response.status}.`,
            response.status,
            data?.code,
            data?.errors,
        )
    }

    return data as T
}

const queryString = (query: TempleListQuery): string => {
    const params = new URLSearchParams()
    if (query.status && query.status !== 'all') params.set('status', query.status)
    if (query.search?.trim()) params.set('search', query.search.trim())
    if (query.includeScheduled) params.set('includeScheduled', 'true')
    if (query.page && query.page > 1) params.set('page', String(query.page))
    if (query.limit) params.set('limit', String(query.limit))
    const text = params.toString()
    return text ? `?${text}` : ''
}

export const templeApi = {
    /**
     * GET /api/temple-records - the register, filtered and paged by the server.
     * Signed-in now, and scoped by the API: the platform role sees everything, a Temple Admin sees
     * the temples they administer. Public information comes from `directory()` instead.
     */
    list: (query: TempleListQuery = {}) =>
        request<TempleListResult>(`/temple-records${queryString(query)}`, {signedIn: true}),

    /**
     * GET /api/temple-directory - approved temples, public fields only. No sign-in needed, so this
     * is what a transfer destination list or a QR landing page reads.
     */
    directory: (query: { search?: string; page?: number; limit?: number } = {}) => {
        const params = new URLSearchParams()
        if (query.search?.trim()) params.set('search', query.search.trim())
        if (query.page && query.page > 1) params.set('page', String(query.page))
        if (query.limit) params.set('limit', String(query.limit))
        const text = params.toString()
        return request<TempleDirectoryResult>(`/temple-directory${text ? `?${text}` : ''}`)
    },

    /** GET /api/temple-records/mine - only the temples this account owns. Needs the JWT. */
    mine: (query: TempleListQuery = {}) =>
        request<TempleListResult>(`/temple-records/mine${queryString(query)}`, {signedIn: true, cache: 'no-store'}),

    /** DELETE /api/temple-records/:id - drops a request that was never approved. */
    drop: (id: string) =>
        request<{ success: true; message: string }>(
            `/temple-records/${encodeURIComponent(id)}`,
            {method: 'DELETE', signedIn: true},
        ),

    /** POST /api/temple-records/:id/request-deletion - asks the platform to remove a live temple. */
    requestDeletion: (id: string) =>
        request<{ success: true; message: string }>(
            `/temple-records/${encodeURIComponent(id)}/request-deletion`,
            {method: 'POST', signedIn: true},
        ),

    /**
     * POST /api/temple-records/:id/approve - Quick Solutions (PVT) Ltd. approves the request.
     * The server issues the registration ID, stamps the approval date and moves the temple to Active.
     */
    approve: (id: string) =>
        request<{ success: true; message: string; registrationId: string; temple: TempleApiRecord }>(
            `/temple-records/${encodeURIComponent(id)}/approve`,
            {method: 'POST', signedIn: true},
        ),

    /** POST /api/temple-records/:id/reject - refuses the registration, with a reason (FR-06). */
    reject: (id: string, note: string) =>
        request<TempleRecordResult>(`/temple-records/${encodeURIComponent(id)}/reject`, {
            method: 'POST',
            body: {note},
            signedIn: true,
        }),

    /** POST /api/temple-records/:id/suspend - withdraws a live temple's access (FR-06). */
    suspend: (id: string, note?: string) =>
        request<TempleRecordResult>(`/temple-records/${encodeURIComponent(id)}/suspend`, {
            method: 'POST',
            body: note ? {note} : {},
            signedIn: true,
        }),

    /** POST /api/temple-records/:id/reinstate - lifts a suspension. */
    reinstate: (id: string) =>
        request<TempleRecordResult>(`/temple-records/${encodeURIComponent(id)}/reinstate`, {
            method: 'POST',
            signedIn: true,
        }),

    /** POST /api/temple-records/:id/request-changes - sends the request back with a note. */
    requestChanges: (id: string, note: string) =>
        request<{ success: true; message: string; temple: TempleApiRecord }>(
            `/temple-records/${encodeURIComponent(id)}/request-changes`,
            {method: 'POST', body: {note}, signedIn: true},
        ),

    /**
     * POST /api/temple-records/:id/confirm-deletion - the office agrees to delete the temple.
     * It is disconnected from its users at once; the data is erased after three days.
     */
    confirmDeletion: (id: string) =>
        request<{ success: true; message: string; deleteAfter: string; temple: TempleApiRecord }>(
            `/temple-records/${encodeURIComponent(id)}/confirm-deletion`,
            {method: 'POST', signedIn: true},
        ),

    /** POST /api/temple-records/:id/restore - takes a confirmed deletion back, inside the window. */
    restoreDeletion: (id: string) =>
        request<{ success: true; message: string; temple: TempleApiRecord }>(
            `/temple-records/${encodeURIComponent(id)}/restore`,
            {method: 'POST', signedIn: true},
        ),

    /** GET /api/temple-records/:id - one whole record, for the detail and edit screens. */
    get: (id: string) =>
        request<TempleRecordResult>(`/temple-records/${encodeURIComponent(id)}`, {signedIn: true, cache: 'no-store'}),

    /** POST /api/temple-records - submits a new temple for approval. The caller becomes owner. */
    create: (payload: TempleWritePayload) =>
        request<TempleRecordResult>('/temple-records', {method: 'POST', body: payload, signedIn: true}),

    /** PATCH /api/temple-records/:id - writes only the fields sent; a whole record is fine. */
    update: (id: string, payload: Partial<TempleWritePayload>) =>
        request<TempleRecordResult>(`/temple-records/${encodeURIComponent(id)}`, {
            method: 'PATCH',
            body: payload,
            signedIn: true,
        }),

    /** POST /api/temple-records/:id/co-admins - appoints one more Co-Administrator. */
    addCoAdmin: (id: string, payload: CoAdminWritePayload) =>
        request<CoAdminResult>(`/temple-records/${encodeURIComponent(id)}/co-admins`, {
            method: 'POST',
            body: payload,
            signedIn: true,
        }),

    /** PATCH /api/temple-records/:id/co-admins/:coAdminId - one person's details or status. */
    updateCoAdmin: (id: string, coAdminId: string, payload: Partial<CoAdminWritePayload>) =>
        request<CoAdminResult>(
            `/temple-records/${encodeURIComponent(id)}/co-admins/${encodeURIComponent(coAdminId)}`,
            {method: 'PATCH', body: payload, signedIn: true},
        ),

    /** DELETE /api/temple-records/:id/co-admins/:coAdminId - withdraws an appointment. */
    removeCoAdmin: (id: string, coAdminId: string) =>
        request<{ success: true; message: string }>(
            `/temple-records/${encodeURIComponent(id)}/co-admins/${encodeURIComponent(coAdminId)}`,
            {method: 'DELETE', signedIn: true},
        ),

    /**
     * PUT /api/temple-records/:id/co-admins/:coAdminId/permissions - replaces the whole matrix.
     * The Temple Admin is the only caller the server accepts, exactly as for the other writes here.
     */
    setCoAdminPermissions: (id: string, coAdminId: string, permissions: Record<string, 'view' | 'full'>) =>
        request<CoAdminResult>(
            `/temple-records/${encodeURIComponent(id)}/co-admins/${encodeURIComponent(coAdminId)}/permissions`,
            {method: 'PUT', body: {permissions}, signedIn: true},
        ),

    /** POST /api/temple-records/:id/cancel-deletion - takes that request back. */
    cancelDeletion: (id: string) =>
        request<{ success: true; message: string }>(
            `/temple-records/${encodeURIComponent(id)}/cancel-deletion`,
            {method: 'POST', signedIn: true},
        ),
}