import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import express from 'express'
import notificationRoutes from '../../dist/routes/notification.routes.js'

const sourceRoot = new URL('.', import.meta.url)

test('each actual notification route is limited once before authentication', async () => {
    const source = await readFile(new URL('./notification.routes.ts', sourceRoot), 'utf8')
    assert.doesNotMatch(source, /router\.use\(notificationLimiter\)/)
    const routeBlocks = source.match(/router\.(?:get|patch)\([\s\S]*?\);/g) ?? []
    assert.equal(routeBlocks.length, 10)
    for (const block of routeBlocks) {
        assert.match(block, /"\/temples\/:templeId\/notifications/)
        assert.equal((block.match(/notificationLimiter/g) ?? []).length, 1)
        const limiterIndex = block.indexOf('notificationLimiter')
        const authIndex = block.indexOf('auth', limiterIndex)
        assert.ok(limiterIndex < authIndex, 'limiter must run before auth')
    }
})

test('the notification limiter does not count unrelated routes and still limits a notification endpoint', async () => {
    const app = express()
    let registrationRequests = 0
    app.use('/api', notificationRoutes)
    app.use('/api', (request, response, next) => {
        if (request.path === '/auth/fixture' || request.path === '/temples/fixture/registration') {
            registrationRequests++
            response.sendStatus(204)
            return
        }
        next()
    })
    const server = app.listen(0, '127.0.0.1')
    await new Promise(resolve => server.once('listening', resolve))
    const address = server.address()
    const base = `http://127.0.0.1:${address.port}`

    try {
        for (let index = 0; index < 301; index++) {
            const path = index % 2 ? '/api/auth/fixture' : '/api/temples/fixture/registration'
            const response = await fetch(`${base}${path}`)
            assert.equal(response.status, 204)
        }
        assert.equal(registrationRequests, 301)

        let unauthenticatedResponses = 0
        for (let index = 0; index < 300; index++) {
            const response = await fetch(`${base}/api/temples/fixture/notifications/unread-count`)
            assert.equal(response.status, 401)
            unauthenticatedResponses++
        }
        const limited = await fetch(`${base}/api/temples/fixture/notifications/unread-count`)
        assert.equal(limited.status, 429)
        assert.equal(unauthenticatedResponses, 300)
    } finally {
        await new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))
    }
})