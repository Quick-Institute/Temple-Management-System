import test from 'node:test'
import assert from 'node:assert/strict'

const {calculateReadRate} = await import('../dist/utils/notificationAnalytics.js')

test('notification read rate uses recipient records and rounds to one decimal place', () => {
  assert.equal(calculateReadRate(35, 100), 35)
  assert.equal(calculateReadRate(36, 100), 36)
  assert.equal(calculateReadRate(1, 3), 33.3)
  assert.equal(calculateReadRate(0, 0), 0)
})
