import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../../dist/config/database.js'
import {applicantLookupSql, memberTempleAssignment} from '../../dist/models/TempleRecord.js'

test('applicant list query supports the configured public.users camelCase name columns', () => {
  const sql = applicantLookupSql(new Set(['email', 'firstName', 'lastName', 'phone', 'designation']))
  assert.equal(sql.available, true)
  assert.match(sql.name, /u\."firstName"/)
  assert.match(sql.name, /u\."lastName"/)
  assert.equal(sql.phone, 'u."phone"')
})

test('applicant list query retains compatibility with legacy snake_case names', () => {
  const sql = applicantLookupSql(new Set(['email', 'first_name', 'last_name']))
  assert.match(sql.name, /u\."first_name"/)
  assert.match(sql.name, /u\."last_name"/)
  assert.equal(sql.phone, 'NULL::text')
  assert.equal(sql.designation, 'NULL::text')
})

test('registration UUID member assignment reads registration.users then maps by temple code', async () => {
  const originalQuery = pool.query
  let capturedSql = ''
  let capturedValues = []
  pool.query = async (sql, values) => {
    capturedSql = String(sql)
    capturedValues = values
    return {rows: [{templeId: 'temple-real-uuid'}]}
  }
  try {
    const result = await memberTempleAssignment('123e4567-e89b-42d3-a456-426614174000', 'member@example.test')
    assert.equal(result.templeId, 'temple-real-uuid')
    assert.match(capturedSql, /FROM registration\.users u/)
    assert.match(capturedSql, /JOIN registration\.temples rt ON rt\.id = u\.temple_id/)
    assert.match(capturedSql, /JOIN public\."temples" pt ON LOWER\(pt\."code"\) = LOWER\(rt\.code\)/)
    assert.deepEqual(capturedValues, ['123e4567-e89b-42d3-a456-426614174000', 'member@example.test'])
  } finally {
    pool.query = originalQuery
  }
})

test('integer public user assignment uses public.users.templeId and rejects malformed identity without querying', async () => {
  const originalQuery = pool.query
  let capturedSql = ''
  let callCount = 0
  pool.query = async (sql) => {
    capturedSql = String(sql)
    callCount += 1
    return {rows: [{templeId: 'temple-real-public-id'}]}
  }
  try {
    const result = await memberTempleAssignment('27', 'member@example.test')
    assert.equal(result.templeId, 'temple-real-public-id')
    assert.match(capturedSql, /FROM public\.users u/)
    assert.match(capturedSql, /u\."id" = \$1::integer/)
    assert.match(capturedSql, /pt\."id" = u\."templeId"/)
    assert.equal(await memberTempleAssignment('not-an-id', 'member@example.test'), undefined)
    assert.equal(callCount, 1)
  } finally {
    pool.query = originalQuery
  }
})
