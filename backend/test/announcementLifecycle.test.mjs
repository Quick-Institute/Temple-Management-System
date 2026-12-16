import test from 'node:test'
import assert from 'node:assert/strict'
import {canTransitionAnnouncement} from '../src/services/announcementLifecycle.ts'

test('draft and scheduled announcements support valid publication and cancellation transitions', () => {
  assert.equal(canTransitionAnnouncement('draft', 'scheduled'), true)
  assert.equal(canTransitionAnnouncement('draft', 'published'), true)
  assert.equal(canTransitionAnnouncement('scheduled', 'draft'), true)
  assert.equal(canTransitionAnnouncement('scheduled', 'published'), true)
  assert.equal(canTransitionAnnouncement('scheduled', 'cancelled'), true)
})

test('published announcements cannot be reopened and archived or cancelled states are terminal', () => {
  assert.equal(canTransitionAnnouncement('published', 'published'), true)
  assert.equal(canTransitionAnnouncement('published', 'archived'), true)
  assert.equal(canTransitionAnnouncement('published', 'cancelled'), true)
  assert.equal(canTransitionAnnouncement('published', 'draft'), false)
  assert.equal(canTransitionAnnouncement('published', 'scheduled'), false)
  assert.equal(canTransitionAnnouncement('archived', 'published'), false)
  assert.equal(canTransitionAnnouncement('cancelled', 'scheduled'), false)
})
