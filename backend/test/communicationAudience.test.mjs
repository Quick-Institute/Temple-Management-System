import test from 'node:test'
import assert from 'node:assert/strict'
import {canViewAnnouncement, canViewEvent, isCommunicationManager} from '../src/services/communicationAudience.ts'

const announcement = (overrides = {}) => ({
  id: 'a-1',
  templeId: 'temple-1',
  title: 'Notice',
  content: 'Text',
  priority: 'normal',
  audienceType: 'all_families',
  audienceDetails: null,
  status: 'published',
  scheduledAt: null,
  publishedAt: new Date(),
  expiresAt: null,
  createdByUserId: 'admin',
  updatedByUserId: null,
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
})

const event = (overrides = {}) => ({
  id: 'e-1',
  templeId: 'temple-1',
  title: 'Event',
  description: null,
  category: null,
  venue: null,
  startAt: new Date(Date.now() + 60_000),
  endAt: null,
  isRecurring: false,
  recurrenceRule: {},
  audience: {type: 'all_families'},
  status: 'published',
  createdByUserId: 'admin',
  createdByRole: 'temple-admin',
  approvedByUserId: null,
  approvedAt: null,
  publishedAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date(),
  ...overrides,
})

test('communication managers can view unpublished temple records', () => {
  assert.equal(isCommunicationManager('templeAdmin'), true)
  assert.equal(canViewAnnouncement(announcement({status: 'draft'}), 'templeAdmin', 'u-1'), true)
  assert.equal(canViewEvent(event({status: 'draft'}), 'coAdmin', 'u-1'), true)
})

test('community visibility is status- and audience-limited', () => {
  assert.equal(canViewAnnouncement(announcement(), 'family', 'u-1'), true)
  assert.equal(canViewAnnouncement(announcement({audienceType: 'committee'}), 'family', 'u-1'), false)
  assert.equal(canViewAnnouncement(announcement({audienceType: 'committee'}), 'committeeRepresentative', 'u-1'), true)
  assert.equal(canViewAnnouncement(announcement({status: 'draft'}), 'family', 'u-1'), false)
  assert.equal(canViewAnnouncement(announcement({audienceType: 'village', audienceDetails: {village: 'Kandy'}}), 'family', 'u-1', 'Kandy'), true)
  assert.equal(canViewAnnouncement(announcement({audienceType: 'village', audienceDetails: {village: 'Kandy'}}), 'family', 'u-1', 'Galle'), false)
  assert.equal(canViewAnnouncement(announcement({audienceType: 'village', audienceDetails: {village: 'Kandy'}}), 'family', 'u-1', null), false)
  assert.equal(canViewEvent(event({audience: {type: 'committee'}}), 'family', 'u-1'), false)
  assert.equal(canViewEvent(event({audience: {type: 'committee'}}), 'religiousRepresentative', 'u-1'), true)
  assert.equal(canViewEvent(event({audience: {type: 'all_families'}}), 'family', 'u-1', null), true)
  assert.equal(canViewEvent(event({audience: {type: 'village', village: 'Kandy'}}), 'family', 'u-1', 'Kandy'), true)
  assert.equal(canViewEvent(event({audience: {type: 'village', village: 'Kandy'}}), 'family', 'u-1', 'Galle'), false)
})

test('expired and specifically addressed announcements are protected', () => {
  assert.equal(canViewAnnouncement(announcement({expiresAt: new Date(Date.now() - 1000)}), 'family', 'u-1'), false)
  const restricted = announcement({audienceType: 'specific_families', audienceDetails: {userIds: ['u-2']}})
  assert.equal(canViewAnnouncement(restricted, 'family', 'u-1'), false)
  assert.equal(canViewAnnouncement(restricted, 'family', 'u-2'), true)
})

test('event audience supports explicit recipient IDs', () => {
  const restricted = event({audience: {type: 'specific_families', userIds: ['u-2']}})
  assert.equal(canViewEvent(restricted, 'family', 'u-1'), false)
  assert.equal(canViewEvent(restricted, 'family', 'u-2'), true)
})
