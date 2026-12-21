import test from 'node:test'
import assert from 'node:assert/strict'
import {canTransitionEventStatus} from '../src/services/eventLifecycle.ts'

test('event lifecycle permits intended draft, scheduled and published transitions', () => {
  assert.equal(canTransitionEventStatus('draft', 'scheduled'), true)
  assert.equal(canTransitionEventStatus('draft', 'published'), true)
  assert.equal(canTransitionEventStatus('scheduled', 'published'), true)
  assert.equal(canTransitionEventStatus('published', 'scheduled'), true)
  assert.equal(canTransitionEventStatus('published', 'completed'), true)
  assert.equal(canTransitionEventStatus('published', 'cancelled'), true)
})

test('cancelled, completed and rejected events cannot be reopened', () => {
  assert.equal(canTransitionEventStatus('cancelled', 'published'), false)
  assert.equal(canTransitionEventStatus('completed', 'scheduled'), false)
  assert.equal(canTransitionEventStatus('rejected', 'published'), false)
  assert.equal(canTransitionEventStatus('pending_approval', 'published'), false)
})
