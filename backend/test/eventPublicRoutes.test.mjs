import test from 'node:test'
import assert from 'node:assert/strict'

test('public event API exposes only published public events and a restricted detail shape', async () => {
  const [{default: eventRoutes}, express, {default: pool}] = await Promise.all([
    import('../dist/routes/event.routes.js'),
    import('express'),
    import('../dist/config/database.js'),
  ])
  const app = express.default()
  app.use(express.default.json())
  app.use('/api', eventRoutes)
  app.use((error, _req, res, _next) => res.status(error.status ?? 500).json({message: error.message}))
  const date = new Date('2030-02-03T10:00:00.000Z')
  const makeEvent = (id, status, audience) => ({
    id, templeId: 'temple-1', title: id, description: 'Public description', category: 'Ceremony',
    venue: 'Main hall', startAt: date, endAt: null, isRecurring: false, recurrenceRule: {}, audience,
    status, createdByUserId: 'private-actor-id', createdByRole: 'temple-admin', approvedByUserId: null,
    approvedAt: null, publishedAt: date, createdAt: date, updatedAt: date, notificationDispatchPending: false,
    notificationDispatchType: null, cancellationReason: null, publishAt: null, registrationRequired: true,
    capacity: 10, waitlistEnabled: true, registrationDeadline: null,
  })
  const rows = [
    makeEvent('public-live', 'published', {type: 'public'}),
    makeEvent('private-live', 'published', {type: 'all_families'}),
    makeEvent('public-draft', 'draft', {type: 'public'}),
  ]
  const originalQuery = pool.query
  const server = app.listen(0)
  try {
    pool.query = async (_sql, values) => ({rows: values?.[1] ? rows.filter(row => row.id === values[1] && row.templeId === values[0]) : rows.filter(row => row.templeId === values?.[0]), rowCount: 1})
    await new Promise(resolve => server.once('listening', resolve))
    const base = `http://127.0.0.1:${server.address().port}/api/public/temples/temple-1/events`
    const listing = await fetch(base)
    assert.equal(listing.status, 200)
    const listBody = await listing.json()
    assert.deepEqual(listBody.data.map(row => row.id), ['public-live'])
    assert.equal('createdByUserId' in listBody.data[0], false)
    assert.equal('templeId' in listBody.data[0], false)
    assert.equal('audience' in listBody.data[0], false)

    const detail = await fetch(`${base}/public-live`)
    assert.equal(detail.status, 200)
    const detailBody = await detail.json()
    assert.equal(detailBody.data.id, 'public-live')
    assert.equal('templeId' in detailBody.data, false)
    const privateDetail = await fetch(`${base}/private-live`)
    assert.equal(privateDetail.status, 404)
    const draftDetail = await fetch(`${base}/public-draft`)
    assert.equal(draftDetail.status, 404)
    const crossTempleDetail = await fetch(`http://127.0.0.1:${server.address().port}/api/public/temples/temple-2/events/public-live`)
    assert.equal(crossTempleDetail.status, 404)

    const adminRouteWithoutToken = await fetch(`http://127.0.0.1:${server.address().port}/api/temples/temple-1/events`)
    assert.equal(adminRouteWithoutToken.status, 401)
  } finally {
    pool.query = originalQuery
    await new Promise(resolve => server.close(resolve))
  }
})
