/*
 * HTTP client for the signed-in person's own settings (backend/src/controllers/profile.ts).
 *
 *   GET   /api/profile                the profile as the Settings page edits it
 *   PATCH /api/profile                name, phone, and the address block for a family user
 *   POST  /api/profile/password       current password + new password
 *   PATCH /api/profile/preferences    language and the notification switches
 *   POST  /api/profile/avatar         the picture itself (multipart, max 5 MB), old file destroyed
 *   DELETE /api/profile/avatar        removes the picture and destroys the stored file
 *
 * Every call sends the session JWT, and the server takes the account from that token - there is no
 * id in any of these paths, so one person can never reach another person's profile.
 */

import {ApiRequestError, type ApiUser} from './authApi'
import {authService} from './authService'

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

/*
 * The notification matrix kept with the account, so it follows the person to another browser.
 *
 * Four kinds of notice against the two channels the proposal allows - the in-app bell and email.
 * There is no SMS column: the system sends no text messages, and a switch nothing can honour is a
 * promise, not a setting. The shape matches backend/src/utils/notificationPreferences.ts, which is
 * also what the dispatcher reads before it writes a notification or sends mail.
 */
export type NoticeType = 'announcements' | 'events' | 'dana' | 'account'
export type NoticeChannel = 'bell' | 'email'
export type NoticePreference = { bell: boolean; email: boolean }

export type ProfilePreferences = {
    language: 'en' | 'si'
    notices: Record<NoticeType, NoticePreference>
}

/** What may be saved: the language, and any subset of the matrix. */
export type PreferencesPatch = {
    language?: 'en' | 'si'
    notices?: Partial<Record<NoticeType, Partial<NoticePreference>>>
}

/** The picture as the API stores it: a relative URL plus the file key used to delete it. */
export type ProfileAvatar = { url: string; publicId: string }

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
    method?: 'GET' | 'PATCH' | 'POST' | 'DELETE'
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

    /**
     * POST - multipart with one field, `file`. The server uploads it to Cloudinary, rewrites the row,
     * and only then destroys the file it replaces, so a refused upload leaves the current picture in
     * place.
     *
     * This is the one call that does not use fetch: fetch cannot report how much of the body has
     * been sent, so the progress bar would have nothing to draw. XMLHttpRequest can, through
     * `upload.onprogress`.
     *
     * One call, one bar. There are two halves - sending the bytes, then the server storing the file
     * and updating the row - and they are reported on a single 0-100 scale so the person sees one
     * continuous movement instead of a bar that fills and then sits there:
     *
     *   0 - 85    the bytes going up (real, from the browser's own upload events)
     *   85 - 98   the server is storing it (eased forward, never ahead of the truth)
     *   100       saved, and the reply is in
     *
     * `onPhase` says which half is running, so the label can read "Uploading" then "Saving" while the
     * bar itself keeps going.
     */
    uploadAvatar: (
        file: File,
        options: { onProgress?: (percent: number) => void; onPhase?: (phase: 'uploading' | 'saving') => void } = {},
    ) =>
        new Promise<{ success: true; message: string; profile: Profile }>((resolve, reject) => {
            const {onProgress, onPhase} = options
            const form = new FormData()
            form.append('file', file)
            const token = authService.token()
            const xhr = new XMLHttpRequest()

            /* Everything the browser sends lands in the first 85% of the bar. */
            const UPLOAD_SHARE = 85
            let shown = 0
            let creep: ReturnType<typeof setInterval> | null = null

            const report = (percent: number) => {
                const next = Math.max(shown, Math.min(100, Math.round(percent)))
                shown = next
                onProgress?.(next)
            }

            const stopCreep = () => {
                if (creep !== null) {
                    clearInterval(creep)
                    creep = null
                }
            }

            xhr.open('POST', `${BASE_URL}/profile/avatar`)
            xhr.setRequestHeader('Accept', 'application/json')
            if (token) xhr.setRequestHeader('Authorization', `Bearer ${token}`)

            xhr.upload.onprogress = (event) => {
                if (!event.lengthComputable) return
                report((event.loaded / event.total) * UPLOAD_SHARE)
            }

            /*
             * The last byte is on the wire. The server still has to store the file and write the row,
             * which can take a second or two - so the bar keeps moving towards 98 without ever
             * pretending it is finished, and the phase switches to "Saving".
             */
            xhr.upload.onload = () => {
                report(UPLOAD_SHARE)
                onPhase?.('saving')
                stopCreep()
                creep = setInterval(() => {
                    /* Slower as it approaches the cap: 1 point, then 1 every other tick, and so on. */
                    const remaining = 98 - shown
                    if (remaining <= 0) return
                    report(shown + Math.max(1, Math.floor(remaining / 12)))
                }, 220)
            }

            xhr.onload = () => {
                stopCreep()
                let data:
                    | (Record<string, unknown> & { message?: string; code?: string; errors?: Record<string, string> })
                    | null = null
                try {
                    data = JSON.parse(xhr.responseText) as typeof data
                } catch {
                    data = null
                }

                if (xhr.status >= 200 && xhr.status < 300 && data) {
                    report(100)
                    resolve(data as { success: true; message: string; profile: Profile })
                    return
                }

                reject(
                    new ApiRequestError(
                        data?.message || `Request failed with status ${xhr.status}.`,
                        xhr.status,
                        data?.code,
                        data?.errors,
                    ),
                )
            }

            xhr.onerror = () => {
                stopCreep()
                reject(new ApiRequestError('Cannot reach the server. Check that the API is running, then try again.', 0))
            }
            xhr.onabort = () => {
                stopCreep()
                reject(new ApiRequestError('The upload was cancelled.', 0))
            }

            xhr.send(form)
        }),

    /** DELETE - clears the picture and deletes the stored file behind it. */
    deleteAvatar: () =>
        request<{ success: true; message: string; profile: Profile }>('/profile/avatar', {method: 'DELETE'}),

    /** PATCH - one switch, or the language; the answer is the merged document. */
    savePreferences: (patch: PreferencesPatch) =>
        request<{ success: true; message: string; preferences: ProfilePreferences }>('/profile/preferences', {
            method: 'PATCH',
            body: patch,
        }),
}