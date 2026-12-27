import {useCallback, useEffect, useMemo, useSyncExternalStore,} from 'react'
import {useActiveTemple} from './useActiveTemple'
import {useAuth} from '../context/AuthContext'
import {type CommunicationNotification, communicationsApi} from '../services/communicationsApi'
import {notificationDestination} from './notificationDestination.mjs'
import {useTranslation} from 'react-i18next'

export const NOTIFICATIONS_CHANGED_EVENT = 'tms:notifications-changed'

export type NotificationItem = {
    id: string
    title: string
    body: string
    time: string
    read: boolean
    to: string
}

export const mapNotification = (item: CommunicationNotification, locale = 'en'): NotificationItem => ({
    id: item.id,
    title: item.title,
    body: item.message,
    time: new Intl.DateTimeFormat(locale, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(item.createdAt)),
    read: Boolean(item.readAt) || item.status === 'read',
    to: notificationDestination(item.relatedEntityType, item.relatedEntityId),
})

export type NotificationsChangedDetail = {
    templeId: string
    notifications?: CommunicationNotification[]
    unread?: number
}

type NotificationSnapshot = { data: CommunicationNotification[]; unread: number }
type SharedState = NotificationSnapshot & { loading: boolean; error: string }

const emptyState: SharedState = {data: [], unread: 0, loading: false, error: ''}
let state = emptyState
let contextKey = ''
let activeToken = ''
let activeTempleId = ''
let lastRefreshAt = 0
let pendingRefresh: { key: string; promise: Promise<void> } | null = null
let pollTimer: number | undefined
let changeTimer: number | undefined
const subscribers = new Set<() => void>()

const notify = () => subscribers.forEach(listener => listener())
const updateState = (next: SharedState) => {
    state = next;
    notify()
}
const getSnapshot = () => state

const refresh = (): Promise<void> => {
    if (!activeToken || !activeTempleId) return Promise.resolve()
    if (pendingRefresh?.key === contextKey) return pendingRefresh.promise
    if (Date.now() - lastRefreshAt < 2000) return Promise.resolve()

    const requestKey = contextKey
    const templeId = activeTempleId
    lastRefreshAt = Date.now()
    updateState({...state, loading: true})

    const request = Promise.all([
        communicationsApi.notifications.mine(templeId, {page: 1, pageSize: 8}),
        communicationsApi.notifications.unreadCount(templeId),
    ]).then(([response, unread]) => {
        if (contextKey === requestKey) updateState({data: response.data, unread, loading: false, error: ''})
    }).catch(failure => {
        if (contextKey === requestKey) updateState({
            ...state,
            loading: false,
            error: failure instanceof Error ? failure.message : 'Notifications could not be loaded.'
        })
    }).finally(() => {
        if (pendingRefresh?.promise === request) pendingRefresh = null
    })

    pendingRefresh = {key: requestKey, promise: request}
    return request
}

const applyChange = (detail: NotificationsChangedDetail) => {
    if (detail.templeId !== activeTempleId) return
    const byId = new Map((detail.notifications ?? []).map(item => [item.id, item]))
    updateState({
        ...state,
        data: state.data.map(item => byId.get(item.id) ?? item),
        unread: detail.unread ?? state.unread,
    })
}

const onNotificationsChanged = (event: Event) => {
    const detail = (event as CustomEvent<NotificationsChangedDetail>).detail
    if (detail?.templeId && (detail.notifications || detail.unread !== undefined)) {
        applyChange(detail)
        return
    }
    if (changeTimer !== undefined) window.clearTimeout(changeTimer)
    const wait = Math.max(300, 2000 - (Date.now() - lastRefreshAt))
    changeTimer = window.setTimeout(() => {
        void refresh()
    }, wait)
}

const onFocus = () => {
    void refresh()
}

const startLifecycle = () => {
    if (pollTimer !== undefined || typeof window === 'undefined') return
    const initial = window.setTimeout(() => {
        void refresh()
    }, 0)
    pollTimer = window.setInterval(() => {
        if (document.visibilityState === 'visible') void refresh()
    }, 60_000)
    window.addEventListener('focus', onFocus)
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
    // Keep the initial handle with the shared lifecycle so it is cancelled on final unmount.
    initialTimer = initial
}

let initialTimer: number | undefined
const stopLifecycle = () => {
    if (typeof window === 'undefined') return
    if (initialTimer !== undefined) window.clearTimeout(initialTimer)
    if (pollTimer !== undefined) window.clearInterval(pollTimer)
    if (changeTimer !== undefined) window.clearTimeout(changeTimer)
    initialTimer = undefined
    pollTimer = undefined
    changeTimer = undefined
    window.removeEventListener('focus', onFocus)
    window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
}

const subscribe = (listener: () => void) => {
    subscribers.add(listener)
    if (subscribers.size === 1) startLifecycle()
    return () => {
        subscribers.delete(listener)
        if (!subscribers.size) stopLifecycle()
    }
}

const setContext = (token: string | null | undefined, templeId: string | undefined) => {
    const nextKey = token && templeId ? `${token}:${templeId}` : ''
    if (nextKey === contextKey) return
    contextKey = nextKey
    activeToken = token ?? ''
    activeTempleId = templeId ?? ''
    lastRefreshAt = 0
    updateState(emptyState)
    if (activeToken && activeTempleId && subscribers.size) void refresh()
}

export const dispatchNotificationsChanged = (detail: NotificationsChangedDetail) => {
    window.dispatchEvent(new CustomEvent<NotificationsChangedDetail>(NOTIFICATIONS_CHANGED_EVENT, {detail}))
}

/** One module-wide state and lifecycle shared by AppShell and DashboardHeader. */
export const useNotifications = () => {
    const {token, user} = useAuth()
    const {i18n} = useTranslation()
    const {temple} = useActiveTemple()
    const templeId = temple?.id
    const scoped = Boolean(templeId) && user?.role !== 'superAdmin'

    useEffect(() => {
        setContext(token, scoped ? templeId : undefined)
    }, [token, scoped, templeId])

    const snapshot = useSyncExternalStore(subscribe, getSnapshot, getSnapshot)

    const items = useMemo(
        () => snapshot.data
            .filter(item => item.channel === 'in_app')
            .map(item => mapNotification(item, i18n.resolvedLanguage || i18n.language)),
        [snapshot.data, i18n.resolvedLanguage, i18n.language]
    )

    const markRead = useCallback(async (id: string) => {
        if (!scoped || !templeId) return

        try {
            const updated = await communicationsApi.notifications.markRead(templeId, id)
            const unread = await communicationsApi.notifications.unreadCount(templeId)

            if (activeTempleId === templeId) {
                updateState({
                    ...state,
                    data: state.data.map(item => item.id === id ? updated : item),
                    unread,
                    error: '',
                })
            }
        } catch (failure) {
            updateState({
                ...state,
                error: failure instanceof Error
                    ? failure.message
                    : 'Could not mark this notification as read.',
            })
        }
    }, [scoped, templeId])

    const markAllRead = useCallback(async () => {
        if (!scoped || !templeId) return

        try {
            const {data} = await communicationsApi.notifications.markAllRead(templeId)

            if (activeTempleId === templeId) {
                const byId = new Map(data.map(item => [item.id, item]))

                updateState({
                    ...state,
                    data: state.data.map(item => byId.get(item.id) ?? item),
                    unread: 0,
                    error: '',
                })
            }
        } catch (failure) {
            updateState({
                ...state,
                error: failure instanceof Error
                    ? failure.message
                    : 'Some notifications could not be marked as read.',
            })
        }
    }, [scoped, templeId])

    return {
        items,
        unread: scoped ? snapshot.unread : 0,
        loading: scoped && snapshot.loading,
        error: snapshot.error,
        refresh,
        markRead,
        markAllRead,
    }
}