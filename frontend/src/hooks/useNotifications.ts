import {useCallback, useEffect, useMemo, useState} from 'react'
import {useActiveTemple} from './useActiveTemple'
import {useAuth} from '../context/AuthContext'
import {communicationsApi, type CommunicationNotification} from '../services/communicationsApi'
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

/** Persistent, temple-scoped in-app notifications for the signed-in account. */
export const useNotifications = () => {
  const {token} = useAuth()
  const {i18n} = useTranslation()
  const {temple} = useActiveTemple()
  const templeId = temple?.id
  const [records, setRecords] = useState<CommunicationNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [unread, setUnread] = useState(0)

  const refresh = useCallback(async () => {
    if (!token || !templeId) { setRecords([]); return }
    setLoading(true)
    try {
      const [response, count] = await Promise.all([communicationsApi.notifications.mine(templeId, {page:1,pageSize:8}), communicationsApi.notifications.unreadCount(templeId)])
      setRecords(response.data)
      setUnread(count)
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Notifications could not be loaded.')
    } finally { setLoading(false) }
  }, [token, templeId])

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0)
    const timer = window.setInterval(() => void refresh(), 60_000)
    const onFocus = () => void refresh()
    const onNotificationsChanged = () => void refresh()
    window.addEventListener('focus', onFocus)
    window.addEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged)
    return () => { window.clearTimeout(initial); window.clearInterval(timer); window.removeEventListener('focus', onFocus); window.removeEventListener(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged) }
  }, [refresh])

  const items = useMemo(() => records.filter(item => item.channel === 'in_app').map(item => mapNotification(item, i18n.resolvedLanguage || i18n.language)), [records, i18n.resolvedLanguage, i18n.language])

  const markRead = useCallback(async (id: string) => {
    if (!templeId) return
    try {
      const updated = await communicationsApi.notifications.markRead(templeId, id)
      setRecords(current => current.map(item => item.id === id ? updated : item))
      setUnread(await communicationsApi.notifications.unreadCount(templeId))
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not mark this notification as read.')
    }
  }, [templeId])

  const markAllRead = useCallback(async () => {
    if (!templeId) return
    try {
      const {data} = await communicationsApi.notifications.markAllRead(templeId)
      const byId = new Map(data.map(item => [item.id, item]))
      setRecords(current => current.map(item => byId.get(item.id) ?? item))
      setError('')
      window.dispatchEvent(new Event(NOTIFICATIONS_CHANGED_EVENT))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Some notifications could not be marked as read.')
    }
  }, [templeId])

  return {items, unread, loading, error, refresh, markRead, markAllRead}
}
