import test from 'node:test'
import assert from 'node:assert/strict'
import jwt from 'jsonwebtoken'

const eventRecord = (overrides = {}) => ({
  id: 'event-1', templeId: 'temple-1', title: 'Temple Event', description: 'Details', category: 'Ceremony', venue: 'Hall',
  startAt: new Date('2030-01-01T10:00:00.000Z'), endAt: new Date('2030-01-01T12:00:00.000Z'), isRecurring: false,
  recurrenceRule: {}, audience: {type: 'all_families'}, status: 'published', createdByUserId: 'admin-id', createdByRole: 'temple-admin',
  approvedByUserId: null, approvedAt: null, publishedAt: new Date('2029-12-01T00:00:00.000Z'), createdAt: new Date(), updatedAt: new Date(),
  notificationDispatchPending: false, notificationDispatchType: null, cancellationReason: null, publishAt: null,
  registrationRequired: true, capacity: 2, waitlistEnabled: true, registrationDeadline: null,
  ...overrides,
})

const makeAccount = (id, role = 'family-user') => ({id, email: `${id}@example.test`, role, first_name: id, last_name: 'Test', designation: null, temple_id: 'reg-temple-1', village: null})
const responseApp = async (routes) => {
  const express = (await import('express')).default
  const app = express()
  app.use(express.json())
  app.use('/api', routes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))
  const server = app.listen(0)
  await new Promise(resolve => server.once('listening', resolve))
  return {server, base: `http://127.0.0.1:${server.address().port}/api`}
}

test('event update rolls back when its history record cannot be inserted', async () => {
  process.env.JWT_SECRET = 'event-history-rollback-test-secret'
  const [{default: eventRoutes}, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'), import('../dist/config/database.js'),
  ])
  const account = makeAccount('main-admin', 'temple-admin')
  let event = eventRecord()
  let snapshot
  const client = {
    async query(sql, values = []) {
      if (sql === 'BEGIN') { snapshot = structuredClone(event); return {rows: [], rowCount: 0} }
      if (sql === 'COMMIT') return {rows: [], rowCount: 0}
      if (sql === 'ROLLBACK') { event = snapshot; return {rows: [], rowCount: 0} }
      if (sql.includes('FROM public.communication_events') && sql.includes('FOR UPDATE')) return {rows: [event], rowCount: 1}
      if (sql.includes('UPDATE public.communication_events')) { event = {...event, title: values[2]}; return {rows: [event], rowCount: 1} }
      if (sql.includes('INSERT INTO public.event_history')) throw new Error('history insert failed')
      throw new Error(`Unexpected transactional query: ${sql}`)
    },
    release() {},
  }
  const originalQuery = pool.query
  const originalConnect = pool.connect
  const token = jwt.sign({sub: account.id, email: account.email, role: account.role}, process.env.JWT_SECRET)
  const {server, base} = await responseApp(eventRoutes)
  try {
    pool.connect = async () => client
    pool.query = async (sql, values = []) => {
      if (sql.includes('FROM registration.users')) return {rows: [account], rowCount: 1}
      if (sql.includes('FROM public."temple_co_admins"')) return {rows: [], rowCount: 0}
      if (sql.includes('FROM public."temple_owners"')) return {rows: values[0] === 'temple-1' ? [{exists: 1}] : [], rowCount: 1}
      if (sql.includes('FROM public.communication_events') && sql.includes('AND "id" = $2')) return {rows: [event], rowCount: 1}
      throw new Error(`Unexpected pool query: ${sql}`)
    }
    const response = await fetch(`${base}/temples/temple-1/events/event-1`, {
      method: 'PATCH', headers: {Authorization: `Bearer ${token}`, 'Content-Type': 'application/json'}, body: JSON.stringify({title: 'Changed title'}),
    })
    assert.equal(response.status, 500)
    assert.equal(event.title, 'Temple Event')
  } finally {
    pool.query = originalQuery
    pool.connect = originalConnect
    await new Promise(resolve => server.close(resolve))
  }
})

test('event deletion writes and retains its history record before removing the event', async () => {
  process.env.JWT_SECRET = 'event-delete-history-test-secret'
  const [{default: eventRoutes}, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'), import('../dist/config/database.js'),
  ])
  const account = makeAccount('main-admin', 'temple-admin')
  let event = eventRecord()
  const history = []
  const order = []
  const client = {
    async query(sql, values = []) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: [], rowCount: 0}
      if (sql.includes('FROM public.communication_events') && sql.includes('FOR UPDATE')) return {rows: event ? [event] : [], rowCount: event ? 1 : 0}
      if (sql.includes('INSERT INTO public.event_history')) { order.push('history'); history.push({eventId: values[2], action: 'deleted'}); return {rows: [], rowCount: 1} }
      if (sql.includes('DELETE FROM public.communication_events')) { order.push('delete'); event = undefined; return {rows: [], rowCount: 1} }
      throw new Error(`Unexpected transactional query: ${sql}`)
    },
    release() {},
  }
  const originalQuery = pool.query
  const originalConnect = pool.connect
  const token = jwt.sign({sub: account.id, email: account.email, role: account.role}, process.env.JWT_SECRET)
  const {server, base} = await responseApp(eventRoutes)
  try {
    pool.connect = async () => client
    pool.query = async (sql, values = []) => {
      if (sql.includes('FROM registration.users')) return {rows: [account], rowCount: 1}
      if (sql.includes('FROM public."temple_co_admins"')) return {rows: [], rowCount: 0}
      if (sql.includes('FROM public."temple_owners"')) return {rows: values[0] === 'temple-1' ? [{exists: 1}] : [], rowCount: 1}
      if (sql.includes('FROM public.communication_events') && sql.includes('AND "id" = $2')) return {rows: event ? [event] : [], rowCount: event ? 1 : 0}
      if (sql.includes('INSERT INTO audit_logs')) return {rows: [], rowCount: 1}
      throw new Error(`Unexpected pool query: ${sql}`)
    }
    const response = await fetch(`${base}/temples/temple-1/events/event-1`, {method: 'DELETE', headers: {Authorization: `Bearer ${token}`}})
    assert.equal(response.status, 200)
    assert.deepEqual(order, ['history', 'delete'])
    assert.deepEqual(history, [{eventId: 'event-1', action: 'deleted'}])
    assert.equal(event, undefined)
  } finally {
    pool.query = originalQuery
    pool.connect = originalConnect
    await new Promise(resolve => server.close(resolve))
  }
})

test('scheduled publication and automatic completion each persist lifecycle history', async () => {
  const [{default: pool}, Event] = await Promise.all([
    import('../dist/config/database.js'), import('../dist/models/Event.js'),
  ])
  const events = [eventRecord({id: 'scheduled-1', status: 'scheduled', publishAt: new Date('2020-01-01T00:00:00.000Z')}), eventRecord({id: 'ended-1', status: 'published', endAt: new Date('2020-01-01T00:00:00.000Z')})]
  const history = []
  const originalConnect = pool.connect
  const client = {
    async query(sql, values = []) {
      if (sql === 'BEGIN' || sql === 'COMMIT' || sql === 'ROLLBACK') return {rows: [], rowCount: 0}
      if (sql.includes('SELECT') && sql.includes("\"status\" = 'scheduled'")) return {rows: events.filter(item => item.status === 'scheduled'), rowCount: 1}
      if (sql.includes('SELECT') && sql.includes("\"status\" = 'published'") && sql.includes('"endAt" <= NOW()')) return {rows: events.filter(item => item.status === 'published' && item.endAt && item.endAt <= new Date()), rowCount: 1}
      if (sql.includes('UPDATE public.communication_events')) {
        const item = events.find(candidate => candidate.id === values[1])
        if (!item) return {rows: [], rowCount: 0}
        item.status = sql.includes("SET \"status\"='published'") ? 'published' : 'completed'
        return {rows: [item], rowCount: 1}
      }
      if (sql.includes('INSERT INTO public.event_history')) { history.push({action: sql.includes("'published'") ? 'published' : 'completed', values}); return {rows: [], rowCount: 1} }
      throw new Error(`Unexpected scheduler query: ${sql}`)
    },
    release() {},
  }
  try {
    pool.connect = async () => client
    const published = await Event.publishDue()
    const completed = await Event.completeDue()
    assert.deepEqual(published.map(item => item.id), ['scheduled-1'])
    assert.deepEqual(completed.map(item => item.id), ['ended-1'])
    assert.deepEqual(history.map(item => item.action), ['published', 'completed'])
    assert.ok(history.every(item => JSON.parse(item.values[3]).from))
  } finally {
    pool.connect = originalConnect
  }
})

const makeWaitlistHarness = async ({event = eventRecord(), registrations, failPromotionNotification = false}) => {
  process.env.JWT_SECRET = 'event-waitlist-transaction-test-secret'
  const [{default: eventRoutes}, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'), import('../dist/config/database.js'),
  ])
  const accounts = new Map(registrations.map(row => [row.userId, makeAccount(row.userId)]))
  let state = {event: structuredClone(event), registrations: structuredClone(registrations), history: [], notifications: []}
  let tail = Promise.resolve()
  const originalQuery = pool.query
  const originalConnect = pool.connect
  pool.query = async (sql, values = []) => {
    if (sql.includes('FROM registration.users')) {
      const account = accounts.get(values[0])
      return {rows: account && account.email.toLowerCase() === String(values[1]).toLowerCase() ? [account] : [], rowCount: account ? 1 : 0}
    }
    if (sql.includes('FROM public."temple_co_admins"')) return {rows: [], rowCount: 0}
    if (sql.includes('JOIN registration.temples rt')) {
      const valid = values[0] === 'temple-1' && accounts.get(String([...accounts.keys()].find(id => accounts.get(id)?.temple_id === values[1])))
      return {rows: valid ? [{exists: 1}] : [], rowCount: valid ? 1 : 0}
    }
    throw new Error(`Unexpected pool query: ${sql}`)
  }
  pool.connect = async () => {
    let unlock
    let snapshot
    let locked = false
    const client = {
      async query(sql, values = []) {
        if (sql === 'BEGIN') {
          const previous = tail
          tail = new Promise(resolve => { unlock = resolve })
          await previous
          locked = true
          snapshot = structuredClone(state)
          return {rows: [], rowCount: 0}
        }
        if (sql === 'COMMIT') { if (locked) unlock(); locked = false; return {rows: [], rowCount: 0} }
        if (sql === 'ROLLBACK') { if (snapshot) state = snapshot; if (locked) unlock(); locked = false; return {rows: [], rowCount: 0} }
        if (sql.includes('FROM public.communication_events') && sql.includes('FOR UPDATE')) return {rows: state.event.templeId === values[0] && state.event.id === values[1] ? [state.event] : [], rowCount: state.event.templeId === values[0] && state.event.id === values[1] ? 1 : 0}
        if (sql.includes('SELECT "id" FROM public.event_registrations')) {
          const row = state.registrations.find(item => item.templeId === values[0] && item.eventId === values[1] && item.userId === values[2] && ['registered', 'waitlisted'].includes(item.status))
          return {rows: row ? [{id: row.id}] : [], rowCount: row ? 1 : 0}
        }
        if (sql.includes("SET \"status\"='cancelled'")) {
          const row = state.registrations.find(item => item.templeId === values[0] && item.eventId === values[1] && item.userId === values[2] && ['registered', 'waitlisted'].includes(item.status))
          if (row) { row.status = 'cancelled'; return {rows: [row], rowCount: 1} }
          return {rows: [], rowCount: 0}
        }
        if (sql.includes('SELECT COUNT(*)::int AS count FROM public.event_registrations')) {
          return {rows: [{count: state.registrations.filter(item => item.templeId === values[0] && item.eventId === values[1] && item.status === 'registered').length}], rowCount: 1}
        }
        if (sql.includes('SELECT "id", "userId" FROM public.event_registrations')) {
          const row = state.registrations.filter(item => item.templeId === values[0] && item.eventId === values[1] && item.status === 'waitlisted').sort((a, b) => a.createdAt.localeCompare(b.createdAt) || a.id.localeCompare(b.id))[0]
          return {rows: row ? [{id: row.id, userId: row.userId}] : [], rowCount: row ? 1 : 0}
        }
        if (sql.includes("SET \"status\"='registered'")) {
          const row = state.registrations.find(item => item.templeId === values[0] && item.eventId === values[1] && item.id === values[2] && item.status === 'waitlisted')
          if (row) { row.status = 'registered'; return {rows: [{id: row.id}], rowCount: 1} }
          return {rows: [], rowCount: 0}
        }
        if (sql.includes('INSERT INTO public.event_history')) {
          const action = sql.includes("'registration_promoted'") ? 'registration_promoted' : 'registration_cancelled'
          state.history.push({action, userId: values[3]})
          return {rows: [], rowCount: 1}
        }
        if (sql.includes('INSERT INTO public.communication_notifications')) {
          const isPromotion = sql.includes('Event registration confirmed')
          if (isPromotion && failPromotionNotification) throw new Error('promotion notification failed')
          state.notifications.push({recipientUserId: values[2], promoted: isPromotion})
          return {rows: [], rowCount: 1}
        }
        throw new Error(`Unexpected transactional query: ${sql}`)
      },
      release() {},
    }
    return client
  }
  const {server, base} = await responseApp(eventRoutes)
  return {
    base,
    state: () => state,
    close: async () => {
      pool.query = originalQuery
      pool.connect = originalConnect
      await new Promise(resolve => server.close(resolve))
    },
    headers: userId => ({Authorization: `Bearer ${jwt.sign({sub: userId, email: accounts.get(userId).email, role: 'family-user'}, process.env.JWT_SECRET)}`}),
  }
}

test('withdrawal and promotion roll back together when promotion notification insertion fails', async () => {
  const registrations = [
    {id: 'registered-1', templeId: 'temple-1', eventId: 'event-1', userId: 'family-1', status: 'registered', createdAt: '2029-01-01'},
    {id: 'waitlisted-1', templeId: 'temple-1', eventId: 'event-1', userId: 'family-2', status: 'waitlisted', createdAt: '2029-01-02'},
  ]
  const harness = await makeWaitlistHarness({event: eventRecord({capacity: 1}), registrations, failPromotionNotification: true})
  try {
    const response = await fetch(`${harness.base}/temples/temple-1/events/event-1/registrations/me`, {method: 'DELETE', headers: harness.headers('family-1')})
    assert.equal(response.status, 500)
    assert.deepEqual(harness.state().registrations.map(row => row.status), ['registered', 'waitlisted'])
    assert.equal(harness.state().history.length, 0)
    assert.equal(harness.state().notifications.length, 0)
  } finally {
    await harness.close()
  }
})

test('concurrent withdrawals promote distinct waitlisted participants without exceeding capacity or duplicating notices', async () => {
  const registrations = [
    {id: 'registered-1', templeId: 'temple-1', eventId: 'event-1', userId: 'family-1', status: 'registered', createdAt: '2029-01-01'},
    {id: 'registered-2', templeId: 'temple-1', eventId: 'event-1', userId: 'family-2', status: 'registered', createdAt: '2029-01-02'},
    {id: 'waitlisted-1', templeId: 'temple-1', eventId: 'event-1', userId: 'family-3', status: 'waitlisted', createdAt: '2029-01-03'},
    {id: 'waitlisted-2', templeId: 'temple-1', eventId: 'event-1', userId: 'family-4', status: 'waitlisted', createdAt: '2029-01-04'},
  ]
  const harness = await makeWaitlistHarness({event: eventRecord({capacity: 2}), registrations})
  try {
    const [first, second] = await Promise.all(['family-1', 'family-2'].map(userId => fetch(`${harness.base}/temples/temple-1/events/event-1/registrations/me`, {method: 'DELETE', headers: harness.headers(userId)})))
    assert.equal(first.status, 200)
    assert.equal(second.status, 200)
    const state = harness.state()
    const registered = state.registrations.filter(row => row.status === 'registered')
    assert.equal(registered.length, 2)
    assert.deepEqual(registered.map(row => row.userId).sort(), ['family-3', 'family-4'])
    const promotionNotices = state.notifications.filter(row => row.promoted)
    assert.equal(promotionNotices.length, 2)
    assert.deepEqual(promotionNotices.map(row => row.recipientUserId).sort(), ['family-3', 'family-4'])
    assert.equal(state.history.filter(row => row.action === 'registration_promoted').length, 2)
  } finally {
    await harness.close()
  }
})
