import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'

test('personal activity redacts an event after the user loses audience access', async () => {
  process.env.JWT_SECRET = 'event-personal-access-test-secret'
  const [{default: eventRoutes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const app = express.default()
  app.use(express.default.json())
  app.use('/api', eventRoutes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))

  const account = {id: 'family-id', email: 'family@example.test', role: 'family-user', first_name: 'Family', last_name: 'Member', designation: null, temple_id: 'reg-temple-1', village: null}
  const event = {
    id: 'event-1', templeId: 'temple-1', title: 'Private Ceremony Name', description: 'Restricted detail', category: 'Ceremony', venue: 'Restricted Hall',
    startAt: new Date('2030-01-01T10:00:00.000Z'), endAt: new Date('2030-01-01T12:00:00.000Z'), isRecurring: false, recurrenceRule: {},
    audience: {type: 'all_families'}, status: 'published', createdByUserId: 'admin-id', createdByRole: 'temple-admin',
    approvedByUserId: null, approvedAt: null, publishedAt: new Date('2029-12-01T00:00:00.000Z'), createdAt: new Date(), updatedAt: new Date(),
    notificationDispatchPending: false, notificationDispatchType: null, cancellationReason: null, publishAt: null,
    registrationRequired: true, capacity: null, waitlistEnabled: true, registrationDeadline: null,
  }
  const registrations = [{id: 'registration-1', templeId: 'temple-1', eventId: event.id, status: 'registered', createdAt: new Date('2029-12-02T00:00:00.000Z'), updatedAt: new Date('2029-12-02T00:00:00.000Z')}]
  const reminders = [{id: 'reminder-other', templeId: 'temple-1', eventId: event.id, userId: 'another-user', minutesBefore: 60, sentAt: null}]
  const originalQuery = pool.query
  const token = jwt.sign({sub: account.id, email: account.email, role: account.role}, process.env.JWT_SECRET)
  const server = app.listen(0)
  let deleteCalls = []

  try {
    pool.query = async (sql, values = []) => {
      if (sql.includes('FROM registration.users') && sql.includes('LIMIT 1')) {
        return {rows: values[0] === account.id && String(values[1]).toLowerCase() === account.email ? [account] : [], rowCount: 1}
      }
      if (sql.includes('FROM public."temple_co_admins"')) return {rows: [], rowCount: 0}
      if (sql.includes('JOIN registration.temples rt')) {
        const allowed = values[0] === 'temple-1' && values[1] === 'reg-temple-1'
        return {rows: allowed ? [{exists: 1}] : [], rowCount: allowed ? 1 : 0}
      }
      if (sql.includes('FROM public.communication_events') && sql.includes('ORDER BY "startAt" DESC')) {
        return {rows: event.templeId === values[0] ? [event] : [], rowCount: event.templeId === values[0] ? 1 : 0}
      }
      if (sql.includes('FROM public.event_registrations r')) {
        return {rows: registrations.filter(row => row.templeId === values[0] && account.id === values[1]), rowCount: registrations.length}
      }
      if (sql.includes('FROM public.event_reminders r')) {
        return {rows: reminders.filter(row => row.templeId === values[0] && row.userId === values[1]), rowCount: 1}
      }
      if (sql.includes('DELETE FROM public.event_reminders')) {
        deleteCalls.push(values)
        const index = reminders.findIndex(row => row.templeId === values[0] && row.eventId === values[1] && row.userId === values[2])
        if (index >= 0) reminders.splice(index, 1)
        return {rows: [], rowCount: index >= 0 ? 1 : 0}
      }
      return {rows: [], rowCount: 0}
    }

    await new Promise(resolve => server.once('listening', resolve))
    const base = `http://127.0.0.1:${server.address().port}/api/temples/temple-1/events`
    const headers = {Authorization: `Bearer ${token}`}

    // The account could see the event when it registered.
    const initiallyVisible = await fetch(base, {headers})
    assert.equal(initiallyVisible.status, 200)
    assert.equal((await initiallyVisible.json()).data[0].title, event.title)

    // The event audience later changes to a family the caller is not part of.
    event.audience = {type: 'specific_families', userIds: ['different-family-id']}
    const activityResponse = await fetch(`${base}/my-activity`, {headers})
    assert.equal(activityResponse.status, 200)
    const activity = (await activityResponse.json()).data
    assert.equal(activity.registrations.length, 1)
    assert.equal(activity.registrations[0].status, 'registered')
    assert.equal(activity.registrations[0].eventId, event.id)
    for (const key of ['title', 'description', 'category', 'venue', 'startAt', 'endAt', 'eventStatus']) {
      assert.equal(key in activity.registrations[0], false, `restricted ${key} is not returned`)
    }
  } finally {
    pool.query = originalQuery
    await new Promise(resolve => server.close(resolve))
  }
})

test('reminder deletion checks current temple/event access and remains scoped to the caller', async () => {
  process.env.JWT_SECRET = 'event-reminder-access-test-secret'
  const [{default: eventRoutes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const app = express.default()
  app.use(express.default.json())
  app.use('/api', eventRoutes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))

  const account = {id: 'family-id', email: 'family@example.test', role: 'family-user', first_name: 'Family', last_name: 'Member', designation: null, temple_id: 'reg-temple-1', village: null}
  const event = {id: 'event-1', templeId: 'temple-1', title: 'Visible event', description: null, category: null, venue: 'Hall', startAt: new Date('2030-01-01T10:00:00Z'), endAt: null, isRecurring: false, recurrenceRule: {}, audience: {type: 'all_families'}, status: 'published', createdByUserId: 'admin-id', createdByRole: 'temple-admin', approvedByUserId: null, approvedAt: null, publishedAt: new Date(), createdAt: new Date(), updatedAt: new Date(), notificationDispatchPending: false, notificationDispatchType: null, cancellationReason: null, publishAt: null, registrationRequired: true, capacity: null, waitlistEnabled: true, registrationDeadline: null}
  const reminders = [
    {id: 'other-user-reminder', templeId: 'temple-1', eventId: 'event-1', userId: 'another-user', minutesBefore: 60, sentAt: null},
    {id: 'own-reminder', templeId: 'temple-1', eventId: 'event-1', userId: 'family-id', minutesBefore: 1440, sentAt: null},
  ]
  const originalQuery = pool.query
  const token = jwt.sign({sub: account.id, email: account.email, role: account.role}, process.env.JWT_SECRET)
  const server = app.listen(0)
  const deleteCalls = []

  try {
    pool.query = async (sql, values = []) => {
      if (sql.includes('FROM registration.users') && sql.includes('LIMIT 1')) return {rows: [account], rowCount: 1}
      if (sql.includes('FROM public."temple_co_admins"')) return {rows: [], rowCount: 0}
      if (sql.includes('JOIN registration.temples rt')) {
        const allowed = values[0] === 'temple-1' && values[1] === 'reg-temple-1'
        return {rows: allowed ? [{exists: 1}] : [], rowCount: allowed ? 1 : 0}
      }
      if (sql.includes('FROM public.communication_events') && sql.includes('AND "id" = $2')) {
        const found = event.templeId === values[0] && event.id === values[1]
        return {rows: found ? [event] : [], rowCount: found ? 1 : 0}
      }
      if (sql.includes('DELETE FROM public.event_reminders')) {
        deleteCalls.push(values)
        const index = reminders.findIndex(row => row.templeId === values[0] && row.eventId === values[1] && row.userId === values[2])
        if (index >= 0) reminders.splice(index, 1)
        return {rows: [], rowCount: index >= 0 ? 1 : 0}
      }
      return {rows: [], rowCount: 0}
    }

    await new Promise(resolve => server.once('listening', resolve))
    const base = `http://127.0.0.1:${server.address().port}/api/temples`
    const headers = {Authorization: `Bearer ${token}`}

    // A different user's reminder is never selected by the caller-scoped DELETE.
    const otherUserDelete = await fetch(`${base}/temple-1/events/event-1/reminder`, {method: 'DELETE', headers})
    assert.equal(otherUserDelete.status, 200)
    assert.ok(reminders.some(row => row.id === 'other-user-reminder'))
    assert.deepEqual(deleteCalls.at(-1), ['temple-1', 'event-1', 'family-id'])

    // A temple the caller is not currently authorized for is denied before deletion.
    const crossTempleDelete = await fetch(`${base}/temple-2/events/event-1/reminder`, {method: 'DELETE', headers})
    assert.equal(crossTempleDelete.status, 403)
    assert.equal(deleteCalls.length, 1)

    // Valid deletion of the caller's reminder remains supported.
    const validDelete = await fetch(`${base}/temple-1/events/event-1/reminder`, {method: 'DELETE', headers})
    assert.equal(validDelete.status, 200)
    assert.equal(reminders.some(row => row.id === 'own-reminder'), false)
  } finally {
    pool.query = originalQuery
    await new Promise(resolve => server.close(resolve))
  }
})
