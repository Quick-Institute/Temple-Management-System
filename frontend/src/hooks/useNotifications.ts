import {useCallback, useEffect, useMemo, useState} from 'react'
import {useActiveTemple} from './useActiveTemple'
import {useAuth} from '../context/AuthContext'
import {communicationsApi, type CommunicationNotification} from '../services/communicationsApi'
import {notificationDestination} from './notificationDestination.mjs'

export type NotificationItem = {
  id: string
  title: string
  body: string
  time: string
  read: boolean
  to: string
}

export const mapNotification = (item: CommunicationNotification): NotificationItem => ({
  id: item.id,
  title: item.title,
  body: item.message,
  time: new Intl.DateTimeFormat(undefined, {dateStyle: 'medium', timeStyle: 'short'}).format(new Date(item.createdAt)),
  read: Boolean(item.readAt) || item.status === 'read',
  to: notificationDestination(item.relatedEntityType, item.relatedEntityId),
})

/** Persistent, temple-scoped in-app notifications for the signed-in account. */
export const useNotifications = () => {
  const {token} = useAuth()
  const {temple} = useActiveTemple()
  const templeId = temple?.id
  const [records, setRecords] = useState<CommunicationNotification[]>([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  const refresh = useCallback(async () => {
    if (!token || !templeId) { setRecords([]); return }
    setLoading(true)
    try {
      setRecords(await communicationsApi.notifications.mine(templeId))
      setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Notifications could not be loaded.')
    } finally { setLoading(false) }
  }, [token, templeId])

  useEffect(() => {
    const initial = window.setTimeout(() => void refresh(), 0)
    const timer = window.setInterval(() => void refresh(), 60_000)
    const onFocus = () => void refresh()
    window.addEventListener('focus', onFocus)
    return () => { window.clearTimeout(initial); window.clearInterval(timer); window.removeEventListener('focus', onFocus) }
  }, [refresh])

  const items = useMemo(() => records.filter(item => item.channel === 'in_app').map(mapNotification), [records])
  const unread = items.filter(item => !item.read).length

  const markRead = useCallback(async (id: string) => {
    if (!templeId) return
    try {
      const updated = await communicationsApi.notifications.markRead(templeId, id)
      setRecords(current => current.map(item => item.id === id ? updated : item))
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Could not mark this notification as read.')
    }
  }, [templeId])

  const markAllRead = useCallback(async () => {
    if (!templeId) return
    const unreadRecords = records.filter(item => item.channel === 'in_app' && !item.readAt && item.status !== 'read')
    try {
      const results = await Promise.allSettled(unreadRecords.map(item => communicationsApi.notifications.markRead(templeId, item.id)))
      const updated = results.flatMap(result => result.status === 'fulfilled' ? [result.value] : [])
      const byId = new Map(updated.map(item => [item.id, item]))
      setRecords(current => current.map(item => byId.get(item.id) ?? item))
      if (updated.length !== unreadRecords.length) setError('Some notifications could not be marked as read.')
      else setError('')
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : 'Some notifications could not be marked as read.')
    }
  }, [records, templeId])

  return {items, unread, loading, error, refresh, markRead, markAllRead}
}
