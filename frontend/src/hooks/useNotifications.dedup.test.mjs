import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('AppShell and DashboardHeader consume one shared notification hook', async () => {
    const [hook, shell, header] = await Promise.all([
        read('./useNotifications.ts'),
        read('../layouts/AppShell.tsx'),
        read('../components/temple-admin/DashboardHeader.tsx'),
    ])
    assert.match(shell, /useNotifications\(\)/)
    assert.match(header, /useNotifications\(\)/)
    assert.match(hook, /useSyncExternalStore\(subscribe, getSnapshot, getSnapshot\)/)
    assert.match(hook, /if \(subscribers\.size === 1\) startLifecycle\(\)/)
    assert.equal((hook.match(/window\.setInterval\(/g) ?? []).length, 1)
})

test('simultaneous refresh triggers share one in-flight request and respect cooldown', async () => {
    const hook = await read('./useNotifications.ts')
    assert.match(hook, /if \(pendingRefresh\?\.key === contextKey\) return pendingRefresh\.promise/)
    assert.match(hook, /if \(Date\.now\(\) - lastRefreshAt < 2000\) return Promise\.resolve\(\)/)
    assert.match(hook, /const wait = Math\.max\(300, 2000 - \(Date\.now\(\) - lastRefreshAt\)\)/)
    assert.match(hook, /window\.addEventListener\('focus', onFocus\)/)
    assert.match(hook, /window\.addEventListener\(NOTIFICATIONS_CHANGED_EVENT, onNotificationsChanged\)/)
})

test('read updates publish one state synchronization event without polling refresh', async () => {
    const [hook, page] = await Promise.all([
        read('./useNotifications.ts'),
        read('../pages/communications/notifications/NotificationsPage.tsx'),
    ])
    assert.match(hook, /export const dispatchNotificationsChanged =/)
    assert.equal((page.match(/dispatchNotificationsChanged\(/g) ?? []).length, 3)
    assert.match(hook, /if \(detail\?\.templeId && \(detail\.notifications \|\| detail\.unread !== undefined\)\) \{\s*applyChange\(detail\)\s*return/)
    assert.match(page, /setItems\(current => current\.map\(item => byId\.get\(item\.id\) \?\? item\)\)/)
})

test('notification list filter and pagination request dependencies remain intact', async () => {
    const page = await read('../pages/communications/notifications/NotificationsPage.tsx')
    assert.match(page, /page: userPage, pageSize: 12, search: query, status: readFilter/)
    assert.match(page, /\[templeId, userPage, query, readFilter, category, sort, t\]/)
    assert.match(page, /page, pageSize: 20, search: query, category, status: adminStatus/)
    assert.match(page, /\[templeId, page, query, category, adminStatus, fromDate, toDate, sort, adminQueryKey, t\]/)
})