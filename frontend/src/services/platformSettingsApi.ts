/*
 * HTTP client for Platform Settings (backend/src/controllers/platformSettings.ts).
 *
 *   GET   /api/platform-settings            the stored values, who changed them, and the bounds
 *   PATCH /api/platform-settings            a validated change
 *   GET   /api/platform-settings/status     read-only system status for the panel
 *   GET   /api/platform-settings/public     language, contacts, password rules - no sign-in
 *
 * Every route except `public` answers 403 to anyone who is not the Super Administrator. That is
 * enforced on the server: the rail row and the route guard here only save somebody a dead end.
 */

import {ApiRequestError} from './authApi'
import {authService} from './authService'

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

export type PasswordPolicy = {
    minLength: number
    requireUppercase: boolean
    requireNumber: boolean
    requireSymbol: boolean
}

export type PlatformSettings = {
    registration: {
        passwordMinLength: number
        requireUppercase: boolean
        requireNumber: boolean
        requireSymbol: boolean
        deletionGraceDays: number
    }
    limits: {
        readRateLimitPerMinute: number
        emailRetryAttempts: number
    }
    notifications: {
        emailEnabled: boolean
        mailFromName: string
        mailReplyTo: string
    }
    platform: {
        defaultLanguage: 'en' | 'si'
        supportEmail: string
        supportPhone: string
    }
}

export type PlatformSettingsPatch = {
    registration?: Partial<PlatformSettings['registration']>
    limits?: Partial<PlatformSettings['limits']>
    notifications?: Partial<PlatformSettings['notifications']>
    platform?: Partial<PlatformSettings['platform']>
}

export type PlatformSettingsMeta = {
    updatedAt: string | null
    updatedBy: string | null
    usingDefaults: boolean
}

export type SettingsBounds = Record<'passwordMinLength' | 'deletionGraceDays' | 'readRateLimitPerMinute' | 'emailRetryAttempts', {
    min: number;
    max: number
}>

export type PlatformStatus = {
    database: boolean
    smtpConfigured: boolean
    emailEnabled: boolean
    mailDelivering: boolean
    version: string
    node: string
    uptimeSeconds: number
    counts: {
        temples: number | null
        users: number | null
        notifications: number | null
        unread: number | null
    }
}

export type PublicPlatformSettings = {
    defaultLanguage: 'en' | 'si'
    supportEmail: string
    supportPhone: string
    passwordPolicy: PasswordPolicy
    emailEnabled: boolean
}

type Options = { method?: 'GET' | 'PATCH'; body?: unknown; token?: string | null }

async function request<T>(path: string, {method = 'GET', body, token}: Options = {}): Promise<T> {
    const headers: Record<string, string> = {Accept: 'application/json'}
    const bearer = token ?? authService.token()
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

export const platformSettingsApi = {
    get: () =>
        request<{
            success: true
            settings: PlatformSettings
            meta: PlatformSettingsMeta
            bounds: SettingsBounds
            defaults: PlatformSettings
        }>('/platform-settings'),

    save: (patch: PlatformSettingsPatch) =>
        request<{ success: true; message: string; settings: PlatformSettings; meta: PlatformSettingsMeta }>(
            '/platform-settings',
            {method: 'PATCH', body: patch},
        ),

    status: () => request<{ success: true; status: PlatformStatus }>('/platform-settings/status'),

    /* No token: the sign-in screens call this before anybody is signed in. */
    publicSettings: () =>
        request<{ success: true } & PublicPlatformSettings>('/platform-settings/public', {token: null}),
}