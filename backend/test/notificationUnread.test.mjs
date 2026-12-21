import test from 'node:test'
import assert from 'node:assert/strict'

const {default: pool} = await import('../dist/config/database.js')
const Notification = await import('../dist/models/Notification.js')
const AnnouncementRead = await import('../dist/models/AnnouncementRead.js')

test('marking a notification unread is scoped to its recipient, temple, and in-app channel', async t => {
  const originalQuery = pool.query
  let call
  pool.query = async (sql, values) => {
    call = {sql: String(sql), values}
    return {rows: [{id: 'notice-1', templeId: 'temple-1', recipientUserId: 'user-1', status: 'sent', readAt: null}]}
  }
  t.after(() => { pool.query = originalQuery })

  const answer = await Notification.markAsUnread('notice-1', 'temple-1', 'user-1')

  assert.equal(answer.status, 'sent')
  assert.match(call.sql, /SET "status" = 'sent', "readAt" = NULL/)
  assert.match(call.sql, /"id" = \$1 AND "templeId" = \$2 AND "recipientUserId" = \$3 AND "channel" = 'in_app'/)
  assert.deepEqual(call.values, ['notice-1', 'temple-1', 'user-1'])
})

test('marking an announcement notification unread clears its receipt and commits both updates together', async t => {
  const originalConnect = pool.connect
  const calls = []
  const client = {
    query: async (sql, values) => {
      calls.push({sql: String(sql), values})
      if (String(sql).includes('SELECT "relatedEntityId"')) return {rows: [{relatedEntityId: 'announcement-1'}], rowCount: 1}
      if (String(sql).includes('RETURNING "id", "templeId"')) return {rows: [{id: 'notice-1', templeId: 'temple-1', recipientUserId: 'user-1', status: 'sent', readAt: null}]}
      return {rows: [], rowCount: 1}
    },
    release: () => calls.push({sql: 'RELEASE'}),
  }
  pool.connect = async () => client
  t.after(() => { pool.connect = originalConnect })

  const answer = await AnnouncementRead.markNotificationAsUnreadAndSync('notice-1', 'temple-1', 'user-1')

  assert.equal(answer.status, 'sent')
  assert.deepEqual(calls.map(call => call.sql), ['BEGIN', calls[1].sql, calls[2].sql, calls[3].sql, 'COMMIT', 'RELEASE'])
  assert.match(calls[1].sql, /"id" = \$1 AND "templeId" = \$2 AND "recipientUserId" = \$3/)
  assert.match(calls[2].sql, /DELETE FROM public\.announcement_reads/)
  assert.deepEqual(calls[2].values, ['announcement-1', 'temple-1', 'user-1'])
  assert.match(calls[3].sql, /SET "status" = 'sent', "readAt" = NULL/)
  assert.ok(calls.some(call => call.sql === 'COMMIT'))
})
