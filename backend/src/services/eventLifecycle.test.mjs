import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {canTransitionEventStatus, eventListOrderBy, isEventCompletionDue} from '../../dist/services/eventLifecycle.js'

const here = new URL('.', import.meta.url)

test('publishing transitions to published and does not complete before event end', () => {
    const now = new Date('2026-07-01T18:29:59.999Z')
    const end = new Date('2026-07-02T00:00:00+05:30')
    assert.equal(canTransitionEventStatus('draft', 'published'), true)
    assert.equal(isEventCompletionDue('published', end, now), false)
})

test('only published events are due for completion after the full end datetime', () => {
    const end = new Date('2026-07-02T00:00:00+05:30')
    const before = new Date('2026-07-01T18:29:59.999Z')
    const atEnd = new Date('2026-07-01T18:30:00.000Z')
    assert.equal(isEventCompletionDue('published', end, before), false)
    assert.equal(isEventCompletionDue('published', end, atEnd), true)
    assert.equal(isEventCompletionDue('draft', end, atEnd), false)
    assert.equal(isEventCompletionDue('cancelled', end, atEnd), false)
    assert.equal(isEventCompletionDue('published', null, atEnd), false)
})

test('completion SQL compares complete timestamptz values and excludes non-published events', async () => {
    const source = await readFile(new URL('../models/Event.ts', here), 'utf8')
    const scheduler = await readFile(new URL('./announcementScheduler.ts', here), 'utf8')
    const publishBlock = source.slice(source.indexOf('export const publishDue'), source.indexOf('export const completeDue'))
    assert.match(publishBlock, /SET "status"='published'/)
    assert.doesNotMatch(publishBlock, /'completed'/)
    assert.match(source, /WHERE "status" = 'published' AND "endAt" IS NOT NULL AND "endAt" <= NOW\(\)/)
    assert.match(source, /AND "status"='published' AND "endAt" <= NOW\(\)/)
    assert.ok(scheduler.indexOf('await Event.completeDue();') < scheduler.indexOf('await Event.publishDue();'))
})

test('event list SQL ordering is deterministic for all supported choices', () => {
    assert.equal(eventListOrderBy(), '"createdAt" DESC, "id" DESC')
    assert.equal(eventListOrderBy('newest_created'), '"createdAt" DESC, "id" DESC')
    assert.equal(eventListOrderBy('oldest_created'), '"createdAt" ASC, "id" ASC')
    assert.match(eventListOrderBy('nearest_event_date'), /CASE WHEN "startAt" >= NOW\(\) THEN 0 ELSE 1 END ASC/)
    assert.match(eventListOrderBy('nearest_event_date'), /"startAt" END ASC/)
    assert.match(eventListOrderBy('latest_event_date'), /"startAt" DESC/)
})