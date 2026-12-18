import test from 'node:test'
import assert from 'node:assert/strict'

const {default: pool} = await import('../dist/config/database.js')
const Notification = await import('../dist/models/Notification.js')

test("personal notification listing pages one user's selected-temple results and keeps whole-inbox counts", async t => {
  const originalQuery = pool.query
  const calls = []
  pool.query = async (sql, values) => {
    calls.push({sql: String(sql), values})
    if (String(sql).includes('"totalAll"')) return {rows: [{totalAll: 17, unread: 5}]}
    if (String(sql).includes('COUNT(*)::int total')) return {rows: [{total: 2}]}
    return {rows: [{id: 'n-2', recipientUserId: 'user-a', templeId: 'temple-a'}]}
  }
  t.after(() => { pool.query = originalQuery })

  const answer = await Notification.listByRecipient(
    'temple-a', 'user-a', 2, 12, 'Vesak', 'unread', 'event', 'oldest',
  )

  const listCall = calls.find(call => call.sql.includes('ORDER BY "createdAt"'))
  assert.ok(listCall)
  assert.match(listCall.sql, /"templeId"=\$1/)
  assert.match(listCall.sql, /"recipientUserId"=\$2/)
  assert.match(listCall.sql, /"channel"='in_app'/)
  assert.match(listCall.sql, /"status"<>'read' AND "readAt" IS NULL/)
  assert.match(listCall.sql, /"relatedEntityType" LIKE 'event%'/)
  assert.match(listCall.sql, /ORDER BY "createdAt" ASC, "id" ASC LIMIT \$4 OFFSET \$5/)
  assert.deepEqual(listCall.values, ['temple-a', 'user-a', '%Vesak%', 12, 12])
  assert.equal(answer.total, 2)
  assert.equal(answer.totalAll, 17)
  assert.equal(answer.unread, 5)
  assert.equal(answer.items[0].recipientUserId, 'user-a')
})
