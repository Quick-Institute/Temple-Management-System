import test from 'node:test'
import assert from 'node:assert/strict'
import {handleAnnouncementDialogKey} from './announcementDialogAccessibility.ts'

const setup = () => {
  const focused = []
  const first = {focus: () => focused.push('first')}
  const last = {focus: () => focused.push('last')}
  const dialog = {focus: () => focused.push('dialog'), contains: target => target === first || target === last}
  const calls = {prevented: 0, closed: 0}
  const event = (key, shiftKey = false) => ({key, shiftKey, preventDefault: () => calls.prevented++})
  return {focused, first, last, dialog, calls, event}
}

test('announcement dialog traps Tab at both ends and recovers outside focus', () => {
  const {focused, first, last, dialog, calls, event} = setup()
  handleAnnouncementDialogKey(event('Tab'), dialog, [first, last], last, () => {})
  handleAnnouncementDialogKey(event('Tab', true), dialog, [first, last], first, () => {})
  handleAnnouncementDialogKey(event('Tab'), dialog, [first, last], {}, () => {})
  assert.deepEqual(focused, ['first', 'last', 'first'])
  assert.equal(calls.prevented, 3)
})

test('announcement dialog Escape closes and an empty dialog keeps focus contained', () => {
  const {focused, dialog, calls, event} = setup()
  handleAnnouncementDialogKey(event('Escape'), dialog, [], dialog, () => calls.closed++)
  handleAnnouncementDialogKey(event('Tab'), dialog, [], dialog, () => {})
  assert.equal(calls.closed, 1)
  assert.equal(calls.prevented, 2)
  assert.deepEqual(focused, ['dialog'])
})
