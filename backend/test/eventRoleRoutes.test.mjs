import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'

test('event participant lists preserve manager scope, representative privacy and tenant-scoped management access', async () => {
  process.env.JWT_SECRET = 'activities-route-test-secret'
  const [{default: eventRoutes}, {default: attendanceRoutes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'),
    import('../dist/routes/eventAttendance.routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const {resolveCommunicationPermissions} = await import('../dist/middleware/communicationPermissions.js')
  const app = express.default()
  app.use(express.default.json())
  app.use('/api', eventRoutes)
  app.use('/api', attendanceRoutes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))
  const date = new Date('2030-01-01T10:00:00.000Z')
  const event = {
    id: 'event-1', templeId: 'temple-1', title: 'Temple Event', description: null, category: 'Ceremony', venue: 'Hall',
    startAt: date, endAt: date, isRecurring: false, recurrenceRule: {}, audience: {type: 'committee'},
    status: 'published', createdByUserId: 'admin', createdByRole: 'temple-admin', approvedByUserId: null,
    approvedAt: null, publishedAt: date, createdAt: date, updatedAt: date, notificationDispatchPending: false,
    notificationDispatchType: null, cancellationReason: null, publishAt: null, registrationRequired: false,
    capacity: null, waitlistEnabled: true, registrationDeadline: null,
  }
  const familyOnlyEvent = {...event, id: 'family-only-event', audience: {type: 'specific_families', userIds: ['family-id', 'another-family-id']}}
  const accounts = {
    'main-id': {id: 'main-id', email: 'main@example.test', role: 'temple-admin', first_name: 'Main', last_name: 'Admin', designation: null, temple_id: null, village: null},
    'platform-id': {id: 'platform-id', email: 'platform@example.test', role: 'super-admin', first_name: 'Platform', last_name: 'Admin', designation: null, temple_id: null, village: null, status: 'active'},
    'inactive-platform-id': {id: 'inactive-platform-id', email: 'inactive-platform@example.test', role: 'super-admin', first_name: 'Inactive', last_name: 'Admin', designation: null, temple_id: null, village: null, status: 'suspended'},
    'co-id': {id: 'co-id', email: 'co@example.test', role: 'family-user', first_name: 'Co', last_name: 'Admin', designation: null, temple_id: 'reg-temple-1', village: null},
    'family-id': {id: 'family-id', email: 'family@example.test', role: 'family-user', first_name: 'Family', last_name: 'Member', designation: null, temple_id: 'reg-temple-1', village: null},
    'religious-id': {id: 'religious-id', email: 'religious@example.test', role: 'committee-member', first_name: 'Religious', last_name: 'Rep', designation: 'Authorized Religious Representative', temple_id: 'reg-temple-1', village: null},
    'committee-id': {id: 'committee-id', email: 'committee@example.test', role: 'committee-member', first_name: 'Committee', last_name: 'Rep', designation: 'Treasurer', temple_id: 'reg-temple-1', village: null},
  }
  const tokenFor = id => jwt.sign({sub: id, email: accounts[id].email, role: accounts[id].role}, process.env.JWT_SECRET)
  const originalQuery = pool.query
  const originalConnect = pool.connect
  const eventCreates = []
  const eventHistoryWrites = []
  const registrationListQueries = []
  const server = app.listen(0)
  try {
    pool.connect = async () => ({
      query: async (sql, values = []) => {
        if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: [], rowCount: 0}
        if (sql.includes('INSERT INTO public.communication_events')) {
          eventCreates.push(values)
          const created = {...event, id: values[0], templeId: values[1], title: values[2], description: values[3], category: values[4], venue: values[5], startAt: values[6], endAt: values[7], audience: JSON.parse(values[10]), status: values[11], createdByUserId: values[12], createdByRole: values[13], publishAt: values[14], approvedByUserId: null, approvedAt: null}
          return {rows: [created], rowCount: 1}
        }
        if (sql.includes('INSERT INTO public.event_attendance')) {
          return {rows: [{id: values[0], eventId: values[1], templeId: values[2], participantUserId: values[3], participantName: values[4], participantEmail: values[5], status: values[6], recordedByUserId: values[7], createdAt: date, updatedAt: date}], rowCount: 1}
        }
        if (sql.includes('INSERT INTO public.event_history')) { const action = values.length === 5 ? (sql.includes("'attendance_created'") ? 'attendance_created' : 'attendance_action') : values[4]; eventHistoryWrites.push({templeId: values[1], actorId: values[3], action}); return {rows: [], rowCount: 1} }
        throw new Error(`Unexpected transaction query: ${sql}`)
      },
      release() {},
    })
    pool.query = async (sql, values = []) => {
      if (sql.includes("role = 'super-admin' AND status = 'active'")) {
        const account = accounts[values[0]]
        const active = account?.role === 'super-admin' && account.status === 'active' && account.email.toLowerCase() === String(values[1]).toLowerCase()
        return {rows: active ? [{exists: 1}] : [], rowCount: active ? 1 : 0}
      }
      if (sql.includes('INSERT INTO public.communication_events')) {
        eventCreates.push(values)
        const created = {...event, id: values[0], templeId: values[1], title: values[2], description: values[3], category: values[4], venue: values[5], startAt: values[6], endAt: values[7], audience: JSON.parse(values[10]), status: values[11], createdByUserId: values[12], createdByRole: values[13], publishAt: values[14], approvedByUserId: null, approvedAt: null}
        return {rows: [created], rowCount: 1}
      }
      if (sql.includes('FROM registration.users') && sql.includes('LIMIT 1')) {
        const account = accounts[values[0]]
        return {rows: account && account.email.toLowerCase() === String(values[1]).toLowerCase() ? [account] : [], rowCount: account ? 1 : 0}
      }
      if (sql.includes('FROM public."temple_co_admins"')) {
        return {rows: values[0] === 'temple-1' && values[1] === 'co@example.test' ? [{exists: 1}] : [], rowCount: values[0] === 'temple-1' && values[1] === 'co@example.test' ? 1 : 0}
      }
      if (sql.includes('FROM public."temple_owners"')) {
        return {rows: values[0] === 'temple-1' && values[1] === 'main@example.test' ? [{exists: 1}] : [], rowCount: values[0] === 'temple-1' && values[1] === 'main@example.test' ? 1 : 0}
      }
      if (sql.includes('FROM public."temples"')) {
        const valid = ['temple-1', 'temple-2'].includes(values[0])
        return {rows: valid ? [{exists: 1}] : [], rowCount: valid ? 1 : 0}
      }
      if (sql.includes('JOIN registration.temples rt')) {
        return {rows: values[0] === 'temple-1' && values[1] === 'reg-temple-1' ? [{exists: 1}] : [], rowCount: values[0] === 'temple-1' && values[1] === 'reg-temple-1' ? 1 : 0}
      }
      if (sql.includes('FROM public.communication_events') && sql.includes('AND "id" = $2')) {
        const selected = [event, familyOnlyEvent].find(row => values[0] === row.templeId && values[1] === row.id)
        return {rows: selected ? [selected] : [], rowCount: selected ? 1 : 0}
      }
      if (sql.includes('FROM public.communication_events') && sql.includes('ORDER BY "startAt" DESC')) return {rows: values[0] === 'temple-1' ? [event, familyOnlyEvent] : values[0] === 'temple-2' ? [{...event, id: 'temple-2-event', templeId: 'temple-2', audience: {type: 'all_families'}}] : [], rowCount: values[0] === 'temple-1' ? 2 : values[0] === 'temple-2' ? 1 : 0}
      if (sql.includes('FROM public.communication_events') && sql.includes('COUNT(DISTINCT r.')) return {rows: [{id: event.id, title: event.title, registered: 0}], rowCount: 1}
      if (sql.includes('FROM public.event_registrations r')) {
        registrationListQueries.push({sql, values})
        const userId = values[2] ?? 'family-id'
        const participant = accounts[userId] ?? accounts['family-id']
        return {rows: [{id: 'registration-1', eventId: values[1], userId, status: 'registered', createdAt: date, participantName: `${participant.first_name} ${participant.last_name}`, participantEmail: participant.email}], rowCount: 1}
      }
      if (sql.includes('FROM public.event_attendance')) return {rows: [{id: 'attendance-1', eventId: values[1], templeId: values[0], participantUserId: 'family-id', participantName: 'Family Member', participantEmail: 'family@example.test', status: 'attended', createdAt: date, updatedAt: date}], rowCount: 1}
      if (sql.includes('INSERT INTO public.event_history')) { eventHistoryWrites.push({templeId: values[1], actorId: values[3], action: values[4]}); return {rows: [], rowCount: 1} }
      return {rows: [], rowCount: 0}
    }
    await new Promise(resolve => server.once('listening', resolve))
    const base = `http://127.0.0.1:${server.address().port}/api/temples`
    for (const id of ['main-id', 'co-id']) {
      const headers = {Authorization: `Bearer ${tokenFor(id)}`}
      const report = await fetch(`${base}/temple-1/events/reports`, {headers})
      assert.equal(report.status, 200, `${id} can read event reports in the assigned temple`)
      const registrations = await fetch(`${base}/temple-1/events/event-1/registrations`, {headers})
      assert.equal(registrations.status, 200, `${id} can read participants in the assigned temple`)
      assert.equal((await registrations.json()).data[0].participantEmail, 'family@example.test')
      const publish = await fetch(`${base}/temple-1/events`, {method: 'POST', headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify({title: 'Direct publish', startAt: '2030-04-05T10:00:00.000Z', audience: {type: 'all_families'}, status: 'published'})})
      assert.equal(publish.status, 201, `${id} may publish directly without approval fields`)
      const publishedBody = await publish.json()
      assert.equal(publishedBody.data.status, 'published')
      assert.equal(publishedBody.data.approvedAt, null)
      const attendance = await fetch(`${base}/temple-1/events/event-1/attendance`, {headers})
      assert.equal(attendance.status, 200, `${id} can read attendance in the assigned temple`)
      const crossTempleReport = await fetch(`${base}/temple-2/events/reports`, {headers})
      assert.equal(crossTempleReport.status, 403, `${id} cannot read another temple's report`)
    }
    assert.equal(eventCreates.length, 2)
    assert.ok(eventCreates.every(values => values[19] instanceof Date && values[20] === true && values[21] === 'event'))
    const familyList = await fetch(`${base}/temple-1/events`, {headers: {Authorization: `Bearer ${tokenFor('family-id')}`}})
    assert.equal(familyList.status, 200)
    const familyData = (await familyList.json()).data
    assert.deepEqual(familyData.map(row => row.id), ['family-only-event'])
    assert.deepEqual(familyData[0].audience, {type: 'specific_families'})
    assert.equal('createdByUserId' in familyData[0], false)
    const familyCreate = await fetch(`${base}/temple-1/events`, {method: 'POST', headers: {Authorization: `Bearer ${tokenFor('family-id')}`, 'Content-Type': 'application/json'}, body: JSON.stringify({title: 'Not allowed', startAt: '2030-04-05T10:00:00.000Z', audience: {type: 'all_families'}})})
    assert.equal(familyCreate.status, 403)
    for (const id of ['religious-id', 'committee-id']) {
      const headers = {Authorization: `Bearer ${tokenFor(id)}`}
      const repList = await fetch(`${base}/temple-1/events`, {headers})
      assert.equal(repList.status, 200)
      assert.deepEqual((await repList.json()).data.map(row => row.id), ['event-1'])
      const repCreate = await fetch(`${base}/temple-1/events`, {method: 'POST', headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify({title: 'Not allowed', startAt: '2030-04-05T10:00:00.000Z', audience: {type: 'committee'}, status: 'published'})})
      assert.equal(repCreate.status, 403)
      const repReport = await fetch(`${base}/temple-1/events/reports`, {headers})
      assert.equal(repReport.status, 403)
      const repRegistrations = await fetch(`${base}/temple-1/events/event-1/registrations`, {headers})
      assert.equal(repRegistrations.status, 200, 'representatives may only receive their own registration rows')
      assert.deepEqual((await repRegistrations.json()).data.map(row => row.userId), [id])
      assert.equal(registrationListQueries.at(-1).values[2], id)
      assert.match(registrationListQueries.at(-1).sql, /"userId"\s*=\s*\$3/)
      const repRegister = await fetch(`${base}/temple-1/events/event-1/registrations`, {method: 'POST', headers})
      assert.equal(repRegister.status, 403)
      const repWithdraw = await fetch(`${base}/temple-1/events/event-1/registrations/me`, {method: 'DELETE', headers})
      assert.equal(repWithdraw.status, 403)
      const repReminder = await fetch(`${base}/temple-1/events/event-1/reminder`, {method: 'PUT', headers: {...headers, 'Content-Type': 'application/json'}, body: JSON.stringify({minutesBefore: 60})})
      assert.equal(repReminder.status, 403)
      const repDeleteReminder = await fetch(`${base}/temple-1/events/event-1/reminder`, {method: 'DELETE', headers})
      assert.equal(repDeleteReminder.status, 403)
    }
    const superToken = jwt.sign({sub: 'platform-id', email: 'platform@example.test', role: 'super-admin'}, process.env.JWT_SECRET)
    const announcementPermissions = await resolveCommunicationPermissions({user: {id: 'platform-id', email: 'platform@example.test', role: 'super-admin'}}, 'temple-1')
    assert.equal(announcementPermissions.manageAnnouncements, 'none', 'platform role is not tenant Communications authority')
    const historyBeforePlatformRequests = eventHistoryWrites.length
    const tenantEventRequests = [
      ['GET', '/temple-1/events'], ['GET', '/temple-1/events/event-1'], ['GET', '/temple-1/events/reports'],
      ['GET', '/temple-1/events/event-1/history'], ['GET', '/temple-1/events/event-1/registrations'],
      ['POST', '/temple-1/events'], ['PATCH', '/temple-1/events/event-1'], ['DELETE', '/temple-1/events/event-1'],
      ['POST', '/temple-1/events/event-1/attendance'], ['PATCH', '/temple-1/events/event-1/attendance/attendance-1'],
      ['DELETE', '/temple-1/events/event-1/attendance/attendance-1'], ['GET', '/temple-2/events/event-2/registrations'],
    ]
    for (const [method, path] of tenantEventRequests) {
      const response = await fetch(`${base}${path}`, {
        method,
        headers: {Authorization: `Bearer ${superToken}`, 'Content-Type': 'application/json'},
        body: method === 'POST' && path.endsWith('/events') ? JSON.stringify({title:'Platform event',startAt:'2030-01-01T10:00:00.000Z',status:'published'}) : ['POST', 'PATCH'].includes(method) ? JSON.stringify({status:'attended'}) : undefined,
      })
      assert.notEqual(response.status, 403, `Super Admin ${method} ${path} is authorized for a valid temple`)
    }
    assert.ok(eventHistoryWrites.length > historyBeforePlatformRequests, 'platform event actions are recorded in tenant event history')
    const unauthorizedTemple = await fetch(`${base}/missing-temple/events`, {headers:{Authorization:`Bearer ${superToken}`}})
    assert.equal(unauthorizedTemple.status, 404, 'platform access still validates the selected tenant')
    const inactivePlatformToken = jwt.sign({sub: 'inactive-platform-id', email: 'inactive-platform@example.test', role: 'super-admin'}, process.env.JWT_SECRET)
    const inactivePlatformRequest = await fetch(`${base}/temple-1/events`, {headers: {Authorization: `Bearer ${inactivePlatformToken}`}})
    assert.equal(inactivePlatformRequest.status, 403)
  } finally {
    pool.query = originalQuery
    pool.connect = originalConnect
    await new Promise(resolve => server.close(resolve))
  }
})
