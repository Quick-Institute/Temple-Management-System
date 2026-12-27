import {authService} from './authService'

const BASE_URL = (import.meta.env.VITE_API_URL || '/api').replace(/\/+$/, '')

export type EventStatus =
    'draft'
    | 'pending_approval'
    | 'approved'
    | 'scheduled'
    | 'published'
    | 'cancelled'
    | 'completed'
    | 'rejected'
export type EventListSort = 'newest_created' | 'oldest_created' | 'nearest_event_date' | 'latest_event_date'
export type AudienceType = 'public' | 'all_families' | 'committee' | 'village' | 'specific_families'
export type EventAudience = { type: AudienceType; village?: string; userIds?: string[] }
export type AnnouncementStatus = 'draft' | 'scheduled' | 'published' | 'archived' | 'cancelled'
export type AnnouncementPriority = 'low' | 'normal' | 'high' | 'urgent'
export type NotificationChannel = 'in_app' | 'email' | 'sms' | 'whatsapp' | 'push'
export type NotificationStatus = 'pending' | 'processing' | 'sent' | 'delivered' | 'failed' | 'read'

export type CommunicationEvent = {
    id: string
    templeId: string
    title: string
    description: string | null
    category: string | null
    venue: string | null
    startAt: string
    endAt: string | null
    isRecurring: boolean
    recurrenceRule: Record<string, unknown>
    audience: EventAudience
    status: EventStatus
    publishedAt?: string | null
    cancellationReason?: string | null
    publishAt?: string | null
    registrationRequired: boolean
    capacity: number | null
    waitlistEnabled: boolean
    registrationDeadline: string | null
    createdAt: string
    updatedAt: string
}
export type PublicCommunicationEvent = Pick<CommunicationEvent, 'id' | 'title' | 'description' | 'category' | 'venue' | 'startAt' | 'endAt' | 'status' | 'publishedAt'>

export type EventInput =
    Pick<CommunicationEvent, 'title' | 'description' | 'category' | 'venue' | 'startAt' | 'endAt' | 'isRecurring' | 'recurrenceRule' | 'audience'>
    & Partial<Pick<CommunicationEvent, 'registrationRequired' | 'capacity' | 'waitlistEnabled' | 'registrationDeadline'>>
    & { status?: EventStatus; publishAt?: string | null }
export type EventRegistration = {
    id: string;
    eventId: string;
    userId: string;
    status: 'registered' | 'waitlisted' | 'cancelled';
    createdAt: string;
    participantName?: string | null;
    participantEmail?: string | null
}

export type AnnouncementRecipient = { id: string; name: string; village: string | null }

export type AnnouncementAttachment = {
    id: string
    announcementId: string
    templeId: string
    fileName: string
    fileUrl: string
    mimeType: string
    fileSize: number
    createdAt: string
    downloadUrl: string
}

export type AnnouncementReadReceipt = {
    id: string
    announcementId: string
    templeId: string
    userId: string
    userName: string | null
    readAt: string
}

export type CommunicationAnnouncement = {
    id: string
    templeId: string
    title: string
    content: string
    priority: AnnouncementPriority
    audienceType: AudienceType
    audienceDetails?: Record<string, unknown> | null
    status: AnnouncementStatus
    scheduledAt: string | null
    publishedAt: string | null
    expiresAt: string | null
    createdByUserId?: string
    createdByName?: string | null
    updatedByUserId: string | null
    createdAt: string
    updatedAt: string
    isRead?: boolean
    readAt?: string | null
    cancellationReason?: string | null
    cancelledByUserId?: string | null
    cancelledAt?: string | null
}

export type AnnouncementReadSummary = {
    data: AnnouncementReadReceipt[]
    counts: { eligible: number; read: number; unread: number }
}

export type AnnouncementInput =
    Pick<CommunicationAnnouncement, 'title' | 'content' | 'priority' | 'audienceType' | 'status' | 'scheduledAt' | 'expiresAt'>
    & { audienceDetails: Record<string, unknown> | null }

export type CommunicationNotification = {
    id: string
    templeId: string
    recipientUserId?: string | null
    recipientAddress: string | null
    channel: NotificationChannel
    title: string
    message: string
    relatedEntityType: string | null
    relatedEntityId: string | null
    audienceType?: string | null
    audienceVillage?: string | null
    relatedSourceExists?: boolean
    status: NotificationStatus
    scheduledAt: string | null
    sentAt: string | null
    readAt: string | null
    createdAt: string
    deliveryProvider?: string | null
    deliveryStatus?: string | null
    deliveryError?: string | null
    deliveryAttempts?: number | null
}

export type NotificationDispatchAttempt = {
    id: string; sourceType: 'announcement' | 'event'; sourceId: string; attemptNumber: number
    status: 'processing' | 'completed' | 'failed'; eligibleRecipients: number
    createdNotifications: number; duplicatesSkipped: number; failureReason: string | null
    startedAt: string; completedAt: string | null
}

export type NotificationManagementSummary = {
    totals: { all: number; unread: number; read: number; readRate: number }
    monitoring: {
        pendingDispatches: number;
        failedNotifications: number;
        failedDispatchAttempts: number;
        retryAttempts: number;
        lastFailure: null | {
            sourceType: string;
            sourceId: string;
            attemptNumber: number;
            failureReason: string | null;
            startedAt: string
        }
    }
    channels: Array<{ channel: NotificationChannel; count: number; failed: number }>
    providers: { in_app: boolean; email: boolean; sms: boolean; whatsapp: boolean; push: boolean }
    deliveryRecent: Array<Pick<CommunicationNotification, 'id' | 'channel' | 'title' | 'status' | 'createdAt' | 'deliveryProvider' | 'deliveryStatus' | 'deliveryError' | 'deliveryAttempts'>>
    pagination: { page: number; pageSize: number; total: number; pageCount: number }
    recent: Array<Omit<CommunicationNotification, 'recipientAddress' | 'recipientUserId'> & {
        recipientAddress?: never;
        recipientUserId?: never
    }>
}

export type NotificationCategoryAnalytics = {
    announcements: {
        category: 'announcements';
        sourceTotal: number;
        statuses: Record<string, number>;
        total: number;
        read: number;
        unread: number
    }
    events: {
        category: 'events';
        sourceTotal: number;
        statuses: Record<string, number>;
        total: number;
        read: number;
        unread: number
    }
    dana: { category: 'dana'; integrationAvailable: boolean; total: number; read: number; unread: number }
    system: { category: 'system'; total: number; read: number; unread: number }
}

export type NotificationRecipientReport = {
    source: {
        id: string;
        title: string;
        category: string | null;
        status: string;
        sourceDate: string | null;
        type: 'announcement' | 'event'
    }
    counts: { total: number; read: number; unread: number; readRate: number }
    latestDispatchAttempt: {
        status: string;
        attemptNumber: number;
        eligibleRecipients: number;
        failureReason: string | null;
        startedAt: string
    } | null
    recipients: {
        data: Array<{
            recipientName: string | null;
            readStatus: 'read' | 'unread';
            readAt: string | null;
            createdAt: string
        }>;
        pagination: { page: number; pageSize: number; total: number; pageCount: number }
    }
}

export type NotificationManagementFilters = {
    page: number
    pageSize: number
    search: string
    category: string
    status: string
    from: string
    to: string
    sort: 'newest' | 'oldest'
}

type ApiEnvelope<T> = { success: boolean; message?: string; data: T; count?: number }

const inFlightGets = new Map<string, Promise<unknown>>()

async function request<T>(path: string, init: RequestInit = {}): Promise<T> {
    const isGet = !init.method || init.method.toUpperCase() === 'GET'
    const key = isGet && !init.signal ? `${authService.token() ?? ''}:${BASE_URL}${path}` : null
    if (key) {
        const existing = inFlightGets.get(key)
        if (existing) return existing as Promise<T>
        const pending = performRequest<T>(path, init)
        inFlightGets.set(key, pending)
        try {
            return await pending
        } finally {
            if (inFlightGets.get(key) === pending) inFlightGets.delete(key)
        }
    }
    return performRequest<T>(path, init)
}

async function performRequest<T>(path: string, init: RequestInit = {}): Promise<T> {
    let response: Response
    try {
        response = await fetch(`${BASE_URL}${path}`, {
            ...init,
            headers: {
                Accept: 'application/json',
                ...(init.body instanceof FormData ? {} : init.body ? {'Content-Type': 'application/json'} : {}),
                ...(authService.token() ? {Authorization: `Bearer ${authService.token()}`} : {}),
                ...init.headers,
            },
        })
    } catch {
        if (init.signal?.aborted) throw new DOMException('The request was cancelled.', 'AbortError')
        throw new Error('Cannot reach the Temple Management System API. Check the server connection and try again.')
    }

    if (!response.ok) {
        const errorBody = await response.json().catch(() => null) as {
            message?: string;
            errors?: Record<string, string>
        } | null
        const retryAfter = response.headers.get('Retry-After')
        const retrySeconds = retryAfter && /^\d+$/.test(retryAfter)
            ? Number(retryAfter)
            : retryAfter ? Math.max(1, Math.ceil((Date.parse(retryAfter) - Date.now()) / 1000)) : null
        const retryHint = retrySeconds ? ` Please retry in about ${retrySeconds} seconds.` : ' Please wait briefly before trying again.'
        const message = response.status === 429
            ? `The service is temporarily limiting requests.${retryHint}`
            : errorBody?.message || `Request failed (${response.status}).`
        const error = new Error(message) as Error & { status?: number; fields?: Record<string, string> }
        error.status = response.status
        error.fields = errorBody?.errors
        throw error
    }
    return response.json() as Promise<T>
}

const templePath = (templeId: string) => `/temples/${encodeURIComponent(templeId)}`
const json = (method: string, body?: unknown): RequestInit => ({method, ...(body === undefined ? {} : {body: JSON.stringify(body)})})

export const communicationsApi = {
    events: {
        publicList: async (templeId: string) => (await request<ApiEnvelope<PublicCommunicationEvent[]>>(`/public${templePath(templeId)}/events`)).data,
        publicGet: async (templeId: string, id: string) => (await request<ApiEnvelope<PublicCommunicationEvent>>(`/public${templePath(templeId)}/events/${encodeURIComponent(id)}`)).data,
        list: async (templeId: string) => (await request<ApiEnvelope<CommunicationEvent[]>>(`${templePath(templeId)}/events`)).data,
        listWithPermissions: async (templeId: string, sort: EventListSort = 'newest_created', signal?: AbortSignal) => request<ApiEnvelope<CommunicationEvent[]> & {
            permissions?: { canViewEvents: boolean; canManageEvents: boolean; canParticipate: boolean }
        }>(`${templePath(templeId)}/events?sort=${encodeURIComponent(sort)}`, {signal}),
        create: async (templeId: string, input: EventInput) => (await request<ApiEnvelope<CommunicationEvent>>(`${templePath(templeId)}/events`, json('POST', input))).data,
        update: async (templeId: string, id: string, input: Partial<EventInput> & {
            status?: EventStatus
        }) => (await request<ApiEnvelope<CommunicationEvent>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}`, json('PATCH', input))).data,
        remove: (templeId: string, id: string) => request<ApiEnvelope<null>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}`, json('DELETE')),
        registrations: async (templeId: string, id: string, signal?: AbortSignal) => (await request<ApiEnvelope<EventRegistration[]>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/registrations`, {signal})).data,
        register: async (templeId: string, id: string) => (await request<ApiEnvelope<Record<string, unknown>>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/registrations`, json('POST', {}))).data,
        cancelRegistration: async (templeId: string, id: string) => request<ApiEnvelope<null>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/registrations/me`, json('DELETE')),
        reminder: async (templeId: string, id: string, minutesBefore: number) => request<ApiEnvelope<Record<string, unknown>>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/reminder`, json('PUT', {minutesBefore})),
        removeReminder: async (templeId: string, id: string) => request<ApiEnvelope<null>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/reminder`, json('DELETE')),
        history: async (templeId: string, id: string, signal?: AbortSignal) => (await request<ApiEnvelope<Array<Record<string, unknown>>>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/history`, {signal})).data,
        myActivity: async (templeId: string) => (await request<ApiEnvelope<{
            registrations: Array<Record<string, unknown>>;
            reminders: Array<Record<string, unknown>>
        }>>(`${templePath(templeId)}/events/my-activity`)).data,
        recipients: async (templeId: string) => (await request<ApiEnvelope<AnnouncementRecipient[]>>(`${templePath(templeId)}/events/audience/recipients`)).data,
        villages: async (templeId: string) => (await request<ApiEnvelope<string[]>>(`${templePath(templeId)}/events/audience/villages`)).data,
        reports: async (templeId: string) => (await request<ApiEnvelope<Array<Record<string, unknown>>>>(`${templePath(templeId)}/events/reports`)).data,
        attendance: async (templeId: string, id: string, signal?: AbortSignal) => (await request<ApiEnvelope<Array<{
            id: string;
            participantUserId: string | null;
            participantName: string;
            status: string
        }>>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/attendance`, {signal})).data,
        createAttendance: async (templeId: string, id: string, input: {
            participantUserId?: string | null;
            participantName: string;
            participantEmail?: string | null
        }) => (await request<ApiEnvelope<{
            id: string;
            participantUserId: string | null;
            participantName: string;
            status: string
        }>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/attendance`, json('POST', input))).data,
        updateAttendance: async (templeId: string, id: string, attendanceId: string, status: 'attended' | 'absent' | 'registered') => request<ApiEnvelope<unknown>>(`${templePath(templeId)}/events/${encodeURIComponent(id)}/attendance/${encodeURIComponent(attendanceId)}`, json('PATCH', {status})),
    },
    announcements: {
        access: async (templeId: string) => (await request<ApiEnvelope<{
            canView: boolean;
            canManage: boolean
        }>>(`${templePath(templeId)}/announcements/access`)).data,
        list: async (templeId: string) => (await request<ApiEnvelope<CommunicationAnnouncement[]>>(`${templePath(templeId)}/announcements`)).data,
        recipients: async (templeId: string) => (await request<ApiEnvelope<AnnouncementRecipient[]>>(`${templePath(templeId)}/announcements/recipients`)).data,
        villages: async (templeId: string) => (await request<ApiEnvelope<string[]>>(`${templePath(templeId)}/announcements/villages`)).data,
        create: async (templeId: string, input: AnnouncementInput) => (await request<ApiEnvelope<CommunicationAnnouncement>>(`${templePath(templeId)}/announcements`, json('POST', input))).data,
        update: async (templeId: string, id: string, input: Partial<AnnouncementInput>) => (await request<ApiEnvelope<CommunicationAnnouncement>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}`, json('PATCH', input))).data,
        cancel: async (templeId: string, id: string, reason: string) => (await request<ApiEnvelope<CommunicationAnnouncement>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}/cancel`, json('POST', {reason}))).data,
        remove: (templeId: string, id: string) => request<ApiEnvelope<null>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}`, json('DELETE')),
        attachments: async (templeId: string, id: string) => (await request<ApiEnvelope<AnnouncementAttachment[]>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}/attachments`)).data,
        reads: async (templeId: string, id: string) => {
            const response = await request<ApiEnvelope<AnnouncementReadReceipt[]> & {
                counts: AnnouncementReadSummary['counts']
            }>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}/reads`)
            return {data: response.data, counts: response.counts}
        },
        upload: async (templeId: string, id: string, files: File[], uploadId?: string) => {
            const form = new FormData()
            files.forEach(file => form.append('files', file))
            const headers: Record<string, string> = {}
            if (uploadId) {
                if (files.length !== 1) throw new Error('Retry-safe uploads must contain exactly one file.')
                const bytes = await files[0].arrayBuffer()
                const digest = await crypto.subtle.digest('SHA-256', bytes)
                const contentHash = Array.from(new Uint8Array(digest), value => value.toString(16).padStart(2, '0')).join('')
                headers['X-Upload-Id'] = uploadId
                headers['X-Upload-Content-SHA256'] = contentHash
            }
            return (await request<ApiEnvelope<AnnouncementAttachment[]>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}/attachments`, {
                method: 'POST',
                body: form,
                headers
            })).data
        },
        deleteAttachment: (templeId: string, id: string, attachmentId: string) => request<ApiEnvelope<null>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}/attachments/${encodeURIComponent(attachmentId)}`, json('DELETE')),
        markRead: (templeId: string, id: string) => request<ApiEnvelope<{
            id: string;
            readAt: string
        }>>(`${templePath(templeId)}/announcements/${encodeURIComponent(id)}/read`, json('POST', {})),
    },
    notifications: {
        mine: async (templeId: string, filters: {
            page?: number;
            pageSize?: number;
            search?: string;
            status?: string;
            category?: string;
            sort?: 'newest' | 'oldest'
        } = {}, signal?: AbortSignal) => {
            const params = new URLSearchParams(Object.entries(filters).filter(([, v]) => v !== undefined).map(([k, v]) => [k, String(v)]))
            return request<ApiEnvelope<CommunicationNotification[]> & {
                pagination: { page: number; pageSize: number; total: number; pageCount: number };
                unread: number;
                total: number
            }>(`${templePath(templeId)}/notifications?${params}`, {signal})
        },
        unreadCount: async (templeId: string) => (await request<ApiEnvelope<{
            count: number
        }>>(`${templePath(templeId)}/notifications/unread-count`)).data.count,
        markRead: async (templeId: string, id: string) => (await request<ApiEnvelope<CommunicationNotification>>(`${templePath(templeId)}/notifications/${encodeURIComponent(id)}/read`, json('PATCH', {}))).data,
        markUnread: async (templeId: string, id: string) => (await request<ApiEnvelope<CommunicationNotification>>(`${templePath(templeId)}/notifications/${encodeURIComponent(id)}/unread`, json('PATCH', {}))).data,
        markAllRead: async (templeId: string) => (await request<ApiEnvelope<CommunicationNotification[]> & {
            count: number
        }>(`${templePath(templeId)}/notifications/read-all`, json('PATCH', {}))),
        management: async (templeId: string, filters: NotificationManagementFilters) => {
            const params = new URLSearchParams({
                page: String(filters.page),
                pageSize: String(filters.pageSize),
                search: filters.search,
                category: filters.category,
                status: filters.status,
                from: filters.from,
                to: filters.to,
                sort: filters.sort,
            })
            return (await request<ApiEnvelope<NotificationManagementSummary>>(`${templePath(templeId)}/notifications/management?${params}`)).data
        },
        analytics: async (templeId: string) => (await request<ApiEnvelope<NotificationCategoryAnalytics>>(`${templePath(templeId)}/notifications/management/analytics`)).data,
        dispatchAttempts: async (templeId: string, sourceType: 'announcement' | 'event', sourceId: string) =>
            (await request<ApiEnvelope<NotificationDispatchAttempt[]>>(`${templePath(templeId)}/notifications/management/${sourceType}/${encodeURIComponent(sourceId)}/attempts`)).data,
        recipients: async (templeId: string, sourceType: 'announcement' | 'event', sourceId: string, filters: {
            page: number;
            pageSize: number;
            search: string;
            status: 'all' | 'read' | 'unread'
        }) => {
            const params = new URLSearchParams({
                page: String(filters.page),
                pageSize: String(filters.pageSize),
                search: filters.search,
                status: filters.status
            })
            return (await request<ApiEnvelope<NotificationRecipientReport>>(`${templePath(templeId)}/notifications/management/${sourceType}/${encodeURIComponent(sourceId)}/recipients?${params}`)).data
        },
    },
    downloadAttachment: async (templeId: string, announcementId: string, attachmentId: string, fileName: string) => {
        const response = await fetch(`${BASE_URL}${templePath(templeId)}/announcements/${encodeURIComponent(announcementId)}/attachments/${encodeURIComponent(attachmentId)}/download`, {
            headers: authService.token() ? {Authorization: `Bearer ${authService.token()}`} : {},
        })
        if (!response.ok) throw new Error('The attachment could not be downloaded. Please try again.')
        const url = URL.createObjectURL(await response.blob())
        const anchor = document.createElement('a')
        anchor.href = url
        anchor.download = fileName
        anchor.click()
        URL.revokeObjectURL(url)
    },
}