/*
 * Community suggestions - §10.2.14, AC-17.16.1-5.
 *
 * Both screens used to call `http://localhost:5000/api/suggestions` by hand: a hard-coded host, no
 * token, and a copy of the answer written to localStorage. The route was not even mounted on the
 * API, so a submission only ever "worked" because the local copy was written regardless.
 *
 * Now:
 *   POST is open (the suggestion box is for the community) and attaches the signed-in submitter's
 *        own temple, or a temple code the form sends.
 *   GET and PATCH carry the session token; the server answers only with the temples the caller
 *        administers, and refuses a decision on somebody else's submission.
 */

import {authService} from './authService'
import {ApiRequestError} from './authApi'

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

type Options = { method?: 'GET' | 'POST' | 'PATCH'; body?: unknown }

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

/** One row of the review queue, exactly as the table stores it. */
export type SuggestionRow = {
    id: number | string
    name: string
    email: string | null
    category: string
    suggestion_text: string
    is_anonymous: boolean | null
    status: 'pending' | 'approved' | 'rejected' | string
    created_at: string
    templeId?: string | null
    templeName?: string | null
    reviewedBy?: string | null
    reviewedAt?: string | null
    reviewNote?: string | null
}

export const suggestionApi = {
    /** Public: a community member submits an idea. `templeCode` is optional. */
    submit: (input: {
        name: string
        email: string
        category: string
        text: string
        anonymous: boolean
        templeCode?: string
    }) =>
        request<{ success: true; message: string; suggestion: { id: string } }>('/suggestions', {
            method: 'POST',
            body: input,
        }),

    /** The queue for a temple this account administers (the platform role sees every temple). */
    list: (status?: 'pending' | 'approved' | 'rejected') => {
        const query = status ? `?status=${status}` : ''
        return request<{ success: true; count: number; suggestions: SuggestionRow[] }>(`/suggestions${query}`)
    },

    /** Approve or reject one submission. */
    setStatus: (id: string | number, status: 'pending' | 'approved' | 'rejected', reviewNote?: string) =>
        request<{ success: true; message: string; suggestion: SuggestionRow }>(
            `/suggestions/${encodeURIComponent(String(id))}/status`,
            {method: 'PATCH', body: {status, reviewNote}},
        ),
}