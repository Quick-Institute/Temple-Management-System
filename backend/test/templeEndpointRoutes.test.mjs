import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'

test('temple mine compatibility route uses authentication and returns the authorized tenant list shape', async () => {
  process.env.JWT_SECRET = 'temple-endpoint-route-test-secret'
  const [{default: routes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const app = express.default()
  app.use('/api', routes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))
  const originalQuery = pool.query
  const server = app.listen(0)
  try {
    pool.query = async sql => {
      if (sql.includes('FROM registration.users u') && sql.includes('JOIN registration.temples rt')) return {rows: [], rowCount: 0}
      if (sql.includes('to_regclass')) return {rows: [{present: false}], rowCount: 1}
      if (sql.includes('COUNT(*) ::int AS total')) return {rows: [{total: 0}], rowCount: 1}
      if (sql.includes('SUM(CASE WHEN t."status"')) return {rows: [{}], rowCount: 1}
      if (sql.includes('SELECT t."id"')) return {rows: [], rowCount: 0}
      throw new Error(`Unexpected temple-list query: ${sql}`)
    }
    await new Promise(resolve => server.once('listening', resolve))
    const base = `http://127.0.0.1:${server.address().port}/api/temples/mine?limit=50`
    const anonymous = await fetch(base)
    assert.equal(anonymous.status, 401)

    const token = jwt.sign({sub: 'a39747f1-0732-4c0d-8837-d1417a0d1992', email: 'member@example.test', role: 'family-user'}, process.env.JWT_SECRET)
    const response = await fetch(base, {headers: {Authorization: `Bearer ${token}`}})
    assert.equal(response.status, 200)
    const body = await response.json()
    assert.equal(body.success, true)
    assert.deepEqual(body.temples, [])
  } finally {
    pool.query = originalQuery
    await new Promise(resolve => server.close(resolve))
  }
})

test('legacy temple code lookup keeps its public registration-code contract', async () => {
  const [{default: routes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const app = express.default()
  app.use('/api', routes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))
  const originalQuery = pool.query
  const server = app.listen(0)
  try {
    pool.query = async sql => {
      if (sql.includes('FROM registration.temples') && sql.includes('UPPER(code)')) return {rows: [], rowCount: 0}
      throw new Error(`Unexpected registration-temple query: ${sql}`)
    }
    await new Promise(resolve => server.once('listening', resolve))
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/temples/t-rec-1`)
    assert.equal(response.status, 404, 'record IDs are not treated as registration codes')
    const recordResponse = await fetch(`http://127.0.0.1:${server.address().port}/api/temple-records/t-rec-1`)
    assert.equal(recordResponse.status, 401, 'full temple records remain behind the authenticated record route')
  } finally {
    pool.query = originalQuery
    await new Promise(resolve => server.close(resolve))
  }
})
