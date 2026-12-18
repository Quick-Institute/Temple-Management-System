import test from 'node:test'
import assert from 'node:assert/strict'
import {notificationDestination} from './notificationDestination.mjs'

test('announcement notifications deep-link to the specific announcement', () => {
  assert.equal(notificationDestination('announcement', 'announcement/with space'), '/announcements?announcementId=announcement%2Fwith%20space')
  assert.equal(notificationDestination('announcement_cancelled', 'cancelled-1'), '/announcements?announcementId=cancelled-1')
})

test('other notification types keep their existing destinations', () => {
  assert.equal(notificationDestination('event', 'event-123'), '/event-management')
  assert.equal(notificationDestination(null, null), '/notifications')
})
