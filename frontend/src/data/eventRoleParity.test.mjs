import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {dirname, resolve} from 'node:path'

const here = dirname(fileURLToPath(import.meta.url))

test('Temple Admin and Co-Admin share Activities & Events navigation, permission and route guard', async () => {
    const [navigation, permissions, routes, page] = await Promise.all([
        readFile(resolve(here, 'navigation.ts'), 'utf8'),
        readFile(resolve(here, 'permissions.ts'), 'utf8'),
        readFile(resolve(here, '../routes/AppRoutes.tsx'), 'utf8'),
        readFile(resolve(here, '../pages/communications/activities/ActivitiesPage.tsx'), 'utf8'),
    ])

    for (const role of ['templeAdmin', 'coAdmin']) {
        assert.match(navigation, new RegExp(`${role}:\\s*\\[[\\s\\S]*?\\{label: 'Event Management', icon: 'events', to: '/event-management', permission: 'manageEvents'\\}`))
        assert.match(permissions, new RegExp(`${role}: O`))
    }
    assert.match(routes, /path=\{adminRoutes\.events\}[\s\S]{0,500}ActivitiesPage/)
    assert.match(page, /roleCanManageEvents\s*=\s*canEdit\('manageEvents'\)/)
    assert.match(page, /response\.permissions\?\.canManageEvents===true/)
    assert.match(page, /canManageEvents\s*&&\s*\([\s\S]{0,450}onClick=\{openCreate\}[\s\S]{0,100}Create Event/)
    assert.match(page, /const openCreate=\(\)=>\{[\s\S]{0,180}setFormOpen\(true\)/)
    assert.doesNotMatch(page, /role\s*===\s*['"]coAdmin['"][\s\S]{0,120}canManageEvents/)
})

test('event notification destinations open the matching event detail when it is available to the current user', async () => {
    const [destination, page] = await Promise.all([
        readFile(resolve(here, '../hooks/notificationDestination.mjs'), 'utf8'),
        readFile(resolve(here, '../pages/communications/activities/ActivitiesPage.tsx'), 'utf8'),
    ])
    assert.match(destination, /event-management\?eventId=\$\{encodeURIComponent\(relatedEntityId\)\}/)
    assert.match(page, /useSearchParams\(\)/)
    assert.match(page, /const requestedEventId=searchParams\.get\('eventId'\)/)
    assert.match(page, /if\(loading\|\|!requestedEventId\)return[\s\S]{0,150}events\.find\(event=>event\.id===requestedEventId\)[\s\S]{0,100}setSelected\(requestedEvent\)/)
})