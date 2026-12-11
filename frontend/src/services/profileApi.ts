/*
 * HTTP client for the signed-in person's own settings (backend/src/controllers/profile.ts).
 *
 *   GET   /api/profile                the profile as the Settings page edits it
 *   PATCH /api/profile                name, phone, and the address block for a family user
 *   POST  /api/profile/password       current password + new password
 *   PATCH /api/profile/preferences    language and the notification switches
 *
 * Every call sends the session JWT, and the server takes the account from that token - there is no
 * id in any of these paths, so one person can never reach another person's profile.
 */

import {ApiRequestError, type ApiUser} from './authApi'
import {authService} from './authService'

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

/** The switches kept with the account, so they follow the person to another browser. */
export type ProfilePreferences = {
    language: 'en' | 'si'
    emailUpdates: boolean
    danaReminders: boolean
    smsAlerts: boolean
}

export type Profile = ApiUser & {
    /** Filled by the server when the row has never been saved: language en, the notices on. */
    preferences: ProfilePreferences
}

/** The fields the profile form sends. Email, role and status are not among them, by design. */
export type ProfilePatch = {
    firstName: string
    lastName: string
    phone: string
    address?: string
    village?: string
    district?: string
    postalCode?: string
}

type RequestOptions = {
    method?: 'GET' | 'PATCH' | 'POST'
    body?: unknown
}

async function request<T>(path: string, {method = 'GET', body}: RequestOptions = {}): Promise<T> {
    const token = authService.token()

    let response: Response
    try {
        response = await fetch(`${BASE_URL}${path}`, {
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

export const profileApi = {
    /** GET - everything the page draws, including the stored preferences. */
    get: () => request<{ success: true; profile: Profile }>('/profile'),

    /** PATCH - saves the personal details and answers with the saved profile. */
    save: (patch: ProfilePatch) =>
        request<{ success: true; message: string; profile: Profile }>('/profile', {
            method: 'PATCH',
            body: patch,
        }),

    /** POST - the current password is checked on the server before the new hash is stored. */
    changePassword: (currentPassword: string, newPassword: string) =>
        request<{ success: true; message: string }>('/profile/password', {
            method: 'POST',
            body: {currentPassword, newPassword},
        }),

    /** PATCH - one switch, or the language; the answer is the merged document. */
    savePreferences: (patch: Partial<ProfilePreferences>) =>
        request<{ success: true; message: string; preferences: ProfilePreferences }>('/profile/preferences', {
            method: 'PATCH',
            body: patch,
        }),
}