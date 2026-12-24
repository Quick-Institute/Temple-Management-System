import type {CommunicationNotification} from '../../../services/communicationsApi'

export type NotificationCategory = 'all' | 'announcement' | 'event' | 'other'
export type NotificationReadFilter = 'all' | 'unread' | 'read'

export const notificationCategory = (entityType: string | null): Exclude<NotificationCategory, 'all'> => {
  if (entityType?.startsWith('announcement')) return 'announcement'
  if (entityType?.startsWith('event')) return 'event'
  return 'other'
}

export const isNotificationRead = (item: CommunicationNotification): boolean =>
  Boolean(item.readAt) || item.status === 'read'

export const filterNotifications = (
  items: CommunicationNotification[],
  filters: {read: NotificationReadFilter; category: NotificationCategory; query: string},
): CommunicationNotification[] => {
  const query = filters.query.trim().toLowerCase()
  return items.filter(item => {
    const read = isNotificationRead(item)
    const matchesRead = filters.read === 'all' || (filters.read === 'unread' && !read) || (filters.read === 'read' && read)
    const matchesCategory = filters.category === 'all' || notificationCategory(item.relatedEntityType) === filters.category
    const matchesQuery = `${item.title} ${item.message}`.toLowerCase().includes(query)
    return matchesRead && matchesCategory && matchesQuery
  })
}
