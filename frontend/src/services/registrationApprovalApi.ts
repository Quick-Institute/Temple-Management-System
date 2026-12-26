import {fetchShared} from './fetchShared'
/*
 * HTTP client for the Temple Admin approval queue (backend/src/controllers/templeAdminApprovals.ts).
 *
 *   GET  /api/temple-admin-requests                the queue + a count per status
 *   POST /api/temple-admin-requests/:id/approve    account becomes usable
 *   POST /api/temple-admin-requests/:id/reject     { note } - the reason is stored
 *   POST /api/temple-admin-requests/:id/reopen     back to the queue
 *
 * Every call sends the session JWT; the server refuses anyone but the Super Administrator, so this
 * client cannot widen access even if a screen forgot to hide a button.
 */
import {ApiRequestError, type ApiUser} from './authApi'
import {authService} from './authService'


const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

/** The four states a Temple Admin account can be in. */
export type ApprovalStatus = 'pending' | 'active' | 'rejected' | 'suspended'

/** One registration as the API returns it. */
export type TempleAdminRequest = {
    id: string
    firstName: string
    lastName: string
    email: string
    phone: string
    /** Their post at the temple, from the registration form. */
    designation: string | null
    /** Filled in only when the post was "Other" - the words they typed. */
    designationOther: string | null
    status: ApprovalStatus
    /** False until the person clicks the link in the confirmation email. */
    emailVerified: boolean
    createdAt: string
    approvedAt: string | null
    approvedBy: string | null
    /** The name behind approvedBy, for the detail form. */
    approvedByName: string | null
    /** Why it was rejected - the person is told, and the row keeps it. */
    reviewNote: string | null
    reviewedAt: string | null
}

export type ApprovalCounts = Record<'all' | ApprovalStatus, number>

export type ApprovalListResult = {
    success: true
    count: number
    total: number
    page: number
    limit: number
    pages: number
    counts: ApprovalCounts
    requests: TempleAdminRequest[]
}

export type ApprovalQuery = {
    /** 'all' or one status; omitted means every status. */
    status?: string
    /** Matched against first name, last name, email and their post. */
    search?: string
    page?: number
    limit?: number
}

type Options = {
    method?: 'GET' | 'POST'
    body?: unknown
}

async function request<T>(path: string, {method = 'GET', body}: Options = {}): Promise<T> {
    const token = authService.token()

    let response: Response
    try {
        response = await fetchShared(`${BASE_URL}${path}`, {
            method,
            headers: {
                Accept: 'application/json',
                ...(body === undefined ? {} : {'Content-Type': 'application/json'}),
                ...(token ? {Authorization: `Bearer ${token}`} : {}),
            },
            ...(body === undefined ? {} : {body: JSON.stringify(body)}),
        })
    } catch {
        throw new ApiRequestError('Cannot reach the server. Check that the API is running, then try again.', 0)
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

export const approvalApi = {
    /** GET - one page of the queue, plus the count behind every tab. */
    list: (query: ApprovalQuery = {}) => {
        const params = new URLSearchParams()
        if (query.status && query.status !== 'all') params.set('status', query.status)
        if (query.search) params.set('search', query.search)
        if (query.page) params.set('page', String(query.page))
        if (query.limit) params.set('limit', String(query.limit))
        const queryString = params.toString()
        return request<ApprovalListResult>(`/temple-admin-requests${queryString ? `?${queryString}` : ''}`)
    },

    /** POST - the account can sign in from the next attempt. */
    approve: (id: string) =>
        request<{ success: true; message: string; request: TempleAdminRequest }>(
            `/temple-admin-requests/${encodeURIComponent(id)}/approve`,
            {method: 'POST'},
        ),

    /** POST - the reason is required by the server too, so the person always gets one. */
    reject: (id: string, note: string) =>
        request<{ success: true; message: string; request: TempleAdminRequest }>(
            `/temple-admin-requests/${encodeURIComponent(id)}/reject`,
            {method: 'POST', body: {note}},
        ),

    /** POST - puts a rejected or suspended account back into the queue. */
    reopen: (id: string) =>
        request<{ success: true; message: string; request: TempleAdminRequest }>(
            `/temple-admin-requests/${encodeURIComponent(id)}/reopen`,
            {method: 'POST'},
        ),
}

/** Exported for the page's type annotation; `ApiUser` is what the account looks like elsewhere. */
export type ApprovedAccount = ApiUser