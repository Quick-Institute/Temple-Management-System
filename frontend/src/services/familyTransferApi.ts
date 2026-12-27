/*
 * Family temple transfer - the API, not the browser.
 *
 * `data/transferStore.ts` kept this in localStorage: a family's request lived in one browser, the
 * temple's approval in another, and nothing reached the database or the audit log. This module is
 * the persistent path (BRULE-13, AC-17.13.5-13):
 *
 *   POST /families/my-family/transfer        the family moves itself; the server validates the
 *                                            destination and updates the association
 *   GET  /families/my-family/transfers       the family's own history
 *   GET  /families/incoming-transfers        the queue a receiving temple sees (assisted transfers)
 *   POST /families/incoming-transfers/:id/…  that temple's decision
 *
 * Every call carries the session token: all of these endpoints are authenticated, and the server
 * scopes them to the caller.
 */

import {authService} from './authService'
import {ApiRequestError} from './authApi'

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

type Options = { method?: 'GET' | 'POST'; body?: unknown }

async function request<T>(path: string, {method = 'GET', body}: Options = {}): Promise<T> {
    const headers: Record<string, string> = {Accept: 'application/json'}
    const bearer = authService.token()
    if (bearer) headers.Authorization = `Bearer ${bearer}`
    if (body !== undefined) headers['Content-Type'] = 'application/json'

    let response: Response
    try {
        response = await fetch(`${BASE_URL}${path}`, {
            method,
            headers,
            body: body === undefined ? undefined : JSON.stringify(body),
        })
    } catch {
        throw new ApiRequestError('The server could not be reached. Check the connection and try again.', 0)
    }

    const payload = (await response.json().catch(() => ({}))) as Record<string, unknown>

    if (!response.ok) {
        throw new ApiRequestError(
            typeof payload.message === 'string' ? payload.message : 'That did not work. Please try again.',
            response.status,
            typeof payload.code === 'string' ? payload.code : undefined,
            (payload.errors as Record<string, string> | undefined) ?? undefined,
        )
    }

    return payload as T
}

/** One row of the family's own transfer history. */
export type FamilyTransfer = {
    id: string
    certificateNumber: string | null
    sourceTempleName: string | null
    destinationTemple: string
    destinationTempleCode: string | null
    destinationDistrict: string | null
    status: string
    reason: string
    effectiveDate: string | null
    createdAt: string | null
    initiatedBy: string | null
}

/** Where the family is registered after a successful move. */
export type TransferredFamily = {
    id: string
    name: string
    templeId: string
    templeName: string
    templeCode: string | null
    templeDistrict: string | null
}

export type TransferResult = {
    success: true
    message: string
    transfer: FamilyTransfer
    family: TransferredFamily
}

/** One pending transfer as a receiving temple sees it. */
export type IncomingTransfer = {
    id: string
    familyId: string
    name: string
    firstName: string | null
    lastName: string | null
    nic: string | null
    email: string
    phone: string | null
    originTempleName: string
    originTempleCode: string
    dispatchedBy: string | null
    dispatchedDate: string
    certificateNumber: string
    transferReason: string
    clergyRemarks: string
    newAddress: string | null
    newVillage: string | null
    destinationTemple: string
    destinationTempleCode: string
    district: string
    postalCode: string
    ward: string
    danaSeniority: string
    members: { id?: string; name: string; role: string; age?: number | null; gender?: string | null }[]
}

export const familyTransferApi = {
    /** The family moves to another temple. The destination may be an id, a code or an exact name. */
    transfer: (input: {
        destinationTempleId?: string
        destinationTempleCode?: string
        destinationTempleName?: string
        reason?: string
    }) => request<TransferResult>('/families/my-family/transfer', {method: 'POST', body: input}),

    /** The family's own history, newest first. */
    myTransfers: () => request<{
        success: true;
        count: number;
        transfers: FamilyTransfer[]
    }>('/families/my-family/transfers'),

    /**
     * The pending queue for a temple the caller administers. The temple parameters are a filter: the
     * server intersects them with the caller's own temples, so naming somebody else's temple returns
     * nothing.
     */
    incoming: (params: { templeId?: string; templeCode?: string; templeName?: string } = {}) => {
        const query = new URLSearchParams()
        if (params.templeId) query.append('templeId', params.templeId)
        if (params.templeCode) query.append('templeCode', params.templeCode)
        if (params.templeName) query.append('templeName', params.templeName)
        const suffix = query.toString()
        return request<{ success: true; count: number; data: IncomingTransfer[] }>(
            `/families/incoming-transfers${suffix ? `?${suffix}` : ''}`,
        )
    },

    /** The receiving temple takes the family in. */
    accept: (transferId: string, body: {
        clergyEndorsement?: string;
        acceptanceNotes?: string;
        assignedWard?: string
    } = {}) =>
        request<{
            success: true;
            message: string
        }>(`/families/incoming-transfers/${encodeURIComponent(transferId)}/accept`, {
            method: 'POST',
            body,
        }),

    /** The receiving temple declines, and the family stays where it is. */
    reject: (transferId: string) =>
        request<{
            success: true;
            message: string
        }>(`/families/incoming-transfers/${encodeURIComponent(transferId)}/reject`, {
            method: 'POST',
        }),
}