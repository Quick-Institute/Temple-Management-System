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
  assert.match(page, /canManageEvents\s*=\s*canEdit\('manageEvents'\)/)
  assert.match(page, /canManageEvents\?<[\s\S]{0,350}onClick=\{openCreate\}[\s\S]{0,80}Create Event/)
  assert.match(page, /const openCreate=\(\)=>\{[\s\S]{0,180}setFormOpen\(true\)/)
  assert.doesNotMatch(page, /role\s*===\s*['"]coAdmin['"][\s\S]{0,120}canManageEvents/)
})
