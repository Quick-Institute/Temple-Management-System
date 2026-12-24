import test from 'node:test'
import assert from 'node:assert/strict'
import {filterNotifications, isNotificationRead, notificationCategory} from './notificationFilters.ts'

const records = [
  {id: 'a1', title: 'Vesak notice', message: 'Temple schedule', channel: 'in_app', status: 'sent', readAt: null, relatedEntityType: 'announcement'},
  {id: 'a2', title: 'Updated notice', message: 'Current schedule', channel: 'in_app', status: 'sent', readAt: null, relatedEntityType: 'announcement_update:revision-1'},
  {id: 'e2', title: 'Updated activity', message: 'New time', channel: 'in_app', status: 'sent', readAt: null, relatedEntityType: 'event_update:revision-1'},
  {id: 'e1', title: 'Event change', message: 'Cancelled', channel: 'in_app', status: 'sent', readAt: null, relatedEntityType: 'event_cancelled'},
  {id: 'g1', title: 'Welcome', message: 'Account ready', channel: 'in_app', status: 'read', readAt: '2026-12-01T10:00:00Z', relatedEntityType: null},
]

test('notification categories include cancellation event types', () => {
  assert.equal(notificationCategory('announcement_cancelled'), 'announcement')
  assert.equal(notificationCategory('event_cancelled'), 'event')
  assert.equal(notificationCategory('announcement_update:revision-1'), 'announcement')
  assert.equal(notificationCategory('event_update:revision-1'), 'event')
  assert.equal(notificationCategory(null), 'other')
})

test('read, category, and search filters compose together', () => {
  assert.deepEqual(filterNotifications(records, {read: 'unread', category: 'announcement', query: ' VESAK '}), [records[0]])
  assert.deepEqual(filterNotifications(records, {read: 'read', category: 'other', query: ''}), [records[4]])
  assert.equal(isNotificationRead(records[4]), true)
})

