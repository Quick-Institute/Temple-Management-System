import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'

test('Super Admin direct tenant Communications APIs deny access before loading or changing tenant data', async t => {
  process.env.JWT_SECRET = 'communications-platform-boundary-test-secret'
  const [{default: announcementRoutes}, {default: eventRoutes}, {default: attendanceRoutes}, {default: notificationRoutes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/announcement.routes.js'),
    import('../dist/routes/event.routes.js'),
    import('../dist/routes/eventAttendance.routes.js'),
    import('../dist/routes/notification.routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const app = express.default()
  app.use(express.default.json())
  app.use('/api', announcementRoutes)
  app.use('/api', eventRoutes)
  app.use('/api', attendanceRoutes)
  app.use('/api', notificationRoutes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))

  const originalQuery = pool.query
  const originalConnect = pool.connect
  let queries = 0
  let connections = 0
  pool.query = async () => { queries += 1; throw new Error('A denied request reached a tenant data query.') }
  pool.connect = async () => { connections += 1; throw new Error('A denied request opened a tenant write transaction.') }
  const server = app.listen(0)
  t.after(async () => {
    pool.query = originalQuery
    pool.connect = originalConnect
    await new Promise(resolve => server.close(resolve))
  })

  await new Promise(resolve => server.once('listening', resolve))
  const token = jwt.sign({sub: 'platform-id', email: 'platform@example.test', role: 'super-admin'}, process.env.JWT_SECRET)
  const base = `http://127.0.0.1:${server.address().port}/api`
  const requests = [
    ['GET', '/temples/temple-1/announcements'],
    ['GET', '/temples/temple-1/announcements/announcement-1'],
    ['GET', '/temples/temple-1/announcements/recipients'],
    ['GET', '/temples/temple-1/announcements/villages'],
    ['POST', '/temples/temple-1/announcements'],
    ['PATCH', '/temples/temple-1/announcements/announcement-1'],
    ['POST', '/temples/temple-1/announcements/announcement-1/cancel'],
    ['DELETE', '/temples/temple-1/announcements/announcement-1'],
    ['GET', '/temples/temple-1/announcements/announcement-1/reads'],
    ['GET', '/temples/temple-1/notifications'],
    ['GET', '/temples/temple-1/notifications/unread-count'],
    ['GET', '/temples/temple-1/notifications/notification-1'],
    ['PATCH', '/temples/temple-1/notifications/notification-1/read'],
    ['PATCH', '/temples/temple-1/notifications/read-all'],
    ['GET', '/temples/temple-1/notifications/management'],
    ['GET', '/temples/temple-1/notifications/management/analytics'],
    ['GET', '/temples/temple-1/notifications/management/event/event-1/recipients'],
    ['GET', '/temples/temple-1/notifications/management/event/event-1/attempts'],
    ['GET', '/temples/temple-2/notifications/management'],
  ]

  for (const [method, path] of requests) {
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'},
      body: ['POST', 'PATCH'].includes(method) ? '{}' : undefined,
    })
    assert.equal(response.status, 403, `Super Admin ${method} ${path} is denied`)
    const body = await response.json()
    assert.equal(JSON.stringify(body).includes('Private tenant announcement'), false)
    assert.equal(JSON.stringify(body).includes('Private participant'), false)
  }
  assert.equal(queries, 0, 'denied platform requests do not query tenant Communications data')
  assert.equal(connections, 0, 'denied platform requests do not open tenant write transactions')
})

test('Main Admin and Co-Admin retain tenant announcement permissions', async t => {
  const [{resolveCommunicationPermissions, requireAnnouncementManage, requireAnnouncementView}, {default: pool}] = await Promise.all([
    import('../dist/middleware/communicationPermissions.js'),
    import('../dist/config/database.js'),
  ])
  const originalQuery = pool.query
  pool.query = async (sql, values = []) => {
    if (String(sql).includes('FROM registration.users')) {
      const id = values[0]
      return {rows: id === 'main-id'
        ? [{id, role: 'temple-admin', designation: null, temple_id: null, village: null}]
        : [{id, role: 'family-user', designation: null, temple_id: 'registration-temple-1', village: null}], rowCount: 1}
    }
    if (String(sql).includes('FROM public."temple_co_admins"')) {
      const found = values[1] === 'co@example.test'
      return {rows: found ? [{exists: 1}] : [], rowCount: found ? 1 : 0}
    }
    if (String(sql).includes('FROM public."temple_owners"')) {
      const found = values[1] === 'main@example.test'
      return {rows: found ? [{exists: 1}] : [], rowCount: found ? 1 : 0}
    }
    throw new Error(`Unexpected permission query: ${String(sql)}`)
  }
  t.after(() => { pool.query = originalQuery })

  const main = await resolveCommunicationPermissions({user: {id: 'main-id', email: 'main@example.test', role: 'temple-admin'}}, 'temple-1')
  const coAdmin = await resolveCommunicationPermissions({user: {id: 'co-id', email: 'co@example.test', role: 'family-user'}}, 'temple-1')
  for (const permission of [main, coAdmin]) {
    assert.equal(permission.manageAnnouncements, 'ownTemple')
    assert.doesNotThrow(() => requireAnnouncementView(permission))
    assert.doesNotThrow(() => requireAnnouncementManage(permission))
  }
  assert.equal(main.role, 'templeAdmin')
  assert.equal(coAdmin.role, 'coAdmin')
})
