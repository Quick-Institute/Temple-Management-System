import test from 'node:test'
import assert from 'node:assert/strict'
import {eventDisplayStatus, eventPhase, filterAndSortEvents, sortEvents} from './eventSorting.mjs'

const event = (id, {
    createdAt,
    startAt,
    endAt = null,
    status = 'Published',
    category = 'Ceremony',
    audience = 'Temple',
    title = 'Chanting'
} = {}) => ({
    id,
    title,
    description: 'Evening chanting',
    venue: 'Main hall',
    responsible: '',
    status,
    startAt,
    endAt,
    createdAt,
    category,
    audience,
})

const now = new Date('2026-07-01T18:30:00.000Z')

test('published events become completed only after their complete end instant', () => {
    const end = '2026-07-02T00:00:00+05:30'
    assert.equal(eventPhase(event('before', {
        startAt: '2026-07-01T23:00:00+05:30',
        endAt: end
    }), new Date('2026-07-01T18:29:59.999Z')), 'Ongoing')
    assert.equal(eventPhase(event('at-end', {
        startAt: '2026-07-01T23:00:00+05:30',
        endAt: end
    }), new Date('2026-07-01T18:30:00.000Z')), 'Completed')
})

test('draft and cancelled events are never phased as completed from elapsed dates', () => {
    const old = {startAt: '2026-06-01T10:00:00+05:30', endAt: '2026-06-01T12:00:00+05:30'}
    assert.equal(eventPhase(event('draft', {...old, status: 'Draft'}), now), 'Inactive')
    assert.equal(eventPhase(event('cancelled', {...old, status: 'Cancelled'}), now), 'Inactive')
    assert.equal(eventDisplayStatus(event('draft', {...old, status: 'Draft'}), now), 'Draft')
    assert.equal(eventDisplayStatus(event('cancelled', {...old, status: 'Cancelled'}), now), 'Cancelled')
    assert.equal(eventDisplayStatus(event('published', {...old, status: 'Published'}), now), 'Completed')
})

test('created date sorts are stable and newest created is the default', () => {
    const rows = [
        event('a', {createdAt: '2026-06-01T00:00:00Z', startAt: '2026-07-02T10:00:00Z'}),
        event('b', {createdAt: '2026-06-03T00:00:00Z', startAt: '2026-07-05T10:00:00Z'}),
        event('c', {createdAt: '2026-06-02T00:00:00Z', startAt: '2026-07-01T10:00:00Z'}),
    ]
    assert.deepEqual(sortEvents(rows).map(row => row.id), ['b', 'c', 'a'])
    assert.deepEqual(sortEvents(rows, 'oldest_created').map(row => row.id), ['a', 'c', 'b'])
})

test('nearest and latest event date sorts compare timezone-aware instants', () => {
    const rows = [
        event('future-close', {createdAt: '2026-06-01T00:00:00Z', startAt: '2026-07-02T00:20:00+05:30'}),
        event('future-far', {createdAt: '2026-06-02T00:00:00Z', startAt: '2026-07-02T01:00:00+05:30'}),
        event('past-close', {createdAt: '2026-06-03T00:00:00Z', startAt: '2026-07-01T23:45:00+05:30'}),
        event('past-far', {createdAt: '2026-06-04T00:00:00Z', startAt: '2026-07-01T23:00:00+05:30'}),
    ]
    assert.deepEqual(sortEvents(rows, 'nearest_event_date', now).map(row => row.id), ['future-close', 'future-far', 'past-close', 'past-far'])
    assert.deepEqual(sortEvents(rows, 'latest_event_date', now).map(row => row.id), ['future-far', 'future-close', 'past-close', 'past-far'])
})

test('search, category, status, audience and date filters compose before sorted pages are sliced', () => {
    const rows = [
        event('later', {createdAt: '2026-06-04T00:00:00Z', startAt: '2026-07-02T01:00:00Z'}),
        event('closer', {createdAt: '2026-06-01T00:00:00Z', startAt: '2026-07-02T00:30:00Z'}),
        event('wrong-status', {createdAt: '2026-06-05T00:00:00Z', startAt: '2026-07-02T00:10:00Z', status: 'Draft'}),
        event('wrong-audience', {
            createdAt: '2026-06-06T00:00:00Z',
            startAt: '2026-07-02T00:05:00Z',
            audience: 'Public'
        }),
    ]
    const result = filterAndSortEvents(rows, {
        search: 'chant', tab: 'All Events', category: 'Ceremony', status: 'Published', audience: 'Temple',
        fromDate: '2026-07-02', toDate: '2026-07-02',
    }, 'nearest_event_date', now)
    assert.deepEqual(result.map(row => row.id), ['closer', 'later'])
    assert.deepEqual(result.slice(1, 2).map(row => row.id), ['later'])
})