import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import {notificationAccessState} from './notificationAccessState.mjs'

const read = path => readFile(new URL(path, import.meta.url), 'utf8')

test('Co-Admins with announcement access share the existing notification management page and route', async () => {
    const [navigation, routes, page, access] = await Promise.all([
        read('../../../data/navigation.ts'),
        read('../../../routes/AppRoutes.tsx'),
        read('./NotificationsPage.tsx'),
        read('../../../hooks/useAnnouncementAccess.ts'),
    ])

    assert.match(navigation, /coAdmin:\s*\[[\s\S]*?\{label: 'Notifications', icon: 'notifications', to: '\/notifications', permission: 'manageAnnouncements'\}/)
    assert.match(routes, /const NotificationsPage = lazy\(\(\) => import\('\.\.\/pages\/communications\/notifications\/NotificationsPage'\)\)/)
    assert.match(routes, /path=\{adminRoutes\.notifications\}[\s\S]{0,220}<RequireAnnouncementPermissionShell>[\s\S]{0,300}<AppShell><Suspense[\s\S]{0,180}<NotificationsPage\/><\/Suspense><\/AppShell>/)
    assert.match(access, /role === 'committeeRepresentative'[\s\S]{0,180}item\.isCoAdmin/)
    assert.match(access, /assignedCoAdmin \? currentAccess\?\.canView === true/)
    assert.match(access, /assignedCoAdmin \? currentAccess\?\.canManage === true/)
    assert.match(page, /communicationsApi\.notifications\.management\(templeId/)
    assert.match(page, /if \(manager\) \{[\s\S]*?t\('communications\.notifications\.adminEyebrow'\)/)
    assert.match(page, /role === 'committeeRepresentative' && assignmentState === 'error'[\s\S]*?templeApi\.mine\(\{limit: 50\}\)[\s\S]*?row\.access\?\.isCoAdmin === true[\s\S]*?communicationsApi\.notifications\.management\(assigned\.id/)
    assert.doesNotMatch(page, /role\s*===\s*['"]coAdmin['"][\s\S]{0,160}adminEyebrow/)
    assert.match(page, /const \{role\} = usePermissions\(\)/)
    assert.match(page, /if \(accessState === 'personal'\) \{[\s\S]*?setManager\(false\)/)
    assert.match(page, /setManager\(null\)[\s\S]*?setError\(failure instanceof Error/)
})

test('authenticated temple assignment lookup bypasses browser cache revalidation', async () => {
    const [templeApi, api] = await Promise.all([read('../../../services/templeApi.ts'), read('../../../services/api.ts')])
    assert.match(templeApi, /mine:[\s\S]{0,180}signedIn:\s*true,\s*cache:\s*'no-store'/)
    assert.match(templeApi, /get:\s*\(id: string\)[\s\S]{0,180}signedIn:\s*true,\s*cache:\s*'no-store'/)
    assert.match(api, /getById:[\s\S]{0,180}cache:\s*'no-store'/)
    assert.match(api, /getMyTemples:[\s\S]{0,300}cache:\s*'no-store'/)
})

test('user notification details use a centered dismissible modal while preserving read actions', async () => {
    const page = await read('./NotificationsPage.tsx')
    assert.match(page, /const userDetailModal = userDetail &&/)
    assert.match(page, /fixed inset-0 z-50 flex items-center justify-center[\s\S]{0,200}bg-slate-950\/45/)
    assert.match(page, /if \(event\.target === event\.currentTarget\) closeUserDetail\(\)/)
    assert.match(page, /if \(event\.key === 'Escape'\) closeUserDetail\(\)/)
    assert.match(page, /userDialogRef\.current\?\.querySelectorAll/)
    assert.match(page, /communicationsApi\.notifications\.markRead\(templeId, item\.id\)/)
    assert.match(page, /communications\.notifications\.markUnread/)
    assert.match(page, /userDetail\.message \|\| t\('communications\.notifications\.noMessage'\)/)
    assert.doesNotMatch(page, /userDetailPanel|sticky top-4 flex max-h/)
})

test('notification lists show read state and explain unavailable related content', async () => {
    const page = await read('./NotificationsPage.tsx')
    assert.match(page, /role="table" aria-label=\{t\('communications\.notifications\.mine'\)/)
    assert.match(page, /isRead \? t\('communications\.notifications\.read'\) : t\('communications\.notifications\.unread'\)/)
    assert.match(page, /communicationsApi\.announcements\.list\(templeId\)/)
    assert.match(page, /communicationsApi\.events\.list\(templeId\)/)
    assert.match(page, /userSourceUnavailable && <p role="status"/)
    assert.match(page, /line-clamp-2 min-h-8 break-words text-xs leading-4/)
    assert.match(page, /openUserNotification\(item,event\.currentTarget\)/)
    assert.match(page, /ChevronRight size=\{14\}/)
})

test('admin and user notification lists keep delivery/read states distinct and rows compact', async () => {
    const page = await read('./NotificationsPage.tsx')
    assert.match(page, /<ul className="divide-y divide-slate-100">\{items\.map\(item =>/)
    assert.match(page, /statusTone\(item\.status\)/)
    assert.match(page, /statusLabel\(item\.status\)/)
    const adminTable = page.slice(page.indexOf('<ul className="divide-y divide-slate-100">'), page.indexOf('aria-labelledby="admin-notification-title"'))
    assert.doesNotMatch(adminTable, /communications\.notifications\.(?:read|unread)/)
    assert.match(page, /isRead \? 'bg-emerald-50 text-emerald-800' : 'bg-sky-100 text-sky-800'/)
    assert.match(page, /title=\{item\.title \|\| undefined\}/)
    assert.match(page, /line-clamp-2 min-h-8 break-words text-xs leading-4/)
    assert.match(page, /xl:grid-cols-\[minmax\(240px,2\.2fr\)_minmax\(110px,\.95fr\)_minmax\(132px,1\.1fr\)_minmax\(100px,\.85fr\)_minmax\(120px,\.9fr\)\]/)
    assert.match(page, /selectAdminNotification\(item,\s*event\.currentTarget\)/)
    assert.match(page, /openUserNotification\(item,event\.currentTarget\)/)
})

test('notification probe selects the shared manager UI for an authorized Co-Admin represented by committee-member', () => {
    assert.equal(notificationAccessState({
        role: 'committeeRepresentative',
        apiStatus: 200,
        templeLookupState: 'ready'
    }), 'manager')
    assert.equal(notificationAccessState({
        role: 'committeeRepresentative',
        apiStatus: 403,
        templeLookupState: 'ready',
        assignedCoAdmin: true
    }), 'error')
})

test('notification probe preserves the personal UI for a committee representative without a Co-Admin assignment', () => {
    assert.equal(notificationAccessState({
        role: 'committeeRepresentative',
        apiStatus: 403,
        templeLookupState: 'ready',
        assignedCoAdmin: false
    }), 'personal')
})

test('notification probe waits for or retries authoritative temple assignment instead of using seeded temple ids', async () => {
    assert.equal(notificationAccessState({role: 'committeeRepresentative', templeLookupState: 'idle'}), 'waiting')
    assert.equal(notificationAccessState({role: 'committeeRepresentative', templeLookupState: 'loading'}), 'waiting')
    assert.equal(notificationAccessState({role: 'committeeRepresentative', templeLookupState: 'error'}), 'error')
    const [hook, page] = await Promise.all([read('../../../hooks/useActiveTemple.ts'), read('./NotificationsPage.tsx')])
    assert.match(hook, /isCoAdmin: row\.access\?\.isCoAdmin === true/)
    assert.match(page, /refreshMyTemples\(\)/)
    assert.match(page, /if \(assignmentState === 'waiting'\)/)
})

test('a 403 or network failure stays visible for Temple Admins, Co-Admins and assigned Co-Admins', () => {
    assert.equal(notificationAccessState({role: 'templeAdmin', apiStatus: 403, templeLookupState: 'ready'}), 'error')
    assert.equal(notificationAccessState({role: 'coAdmin', apiStatus: 403, templeLookupState: 'ready'}), 'error')
    assert.equal(notificationAccessState({
        role: 'committeeRepresentative',
        apiStatus: 0,
        templeLookupState: 'ready',
        assignedCoAdmin: true
    }), 'error')
})

test('Family Member and unauthorized committee accounts keep their existing personal notification view', () => {
    assert.equal(notificationAccessState({role: 'family', apiStatus: 403, templeLookupState: 'ready'}), 'personal')
    assert.equal(notificationAccessState({
        role: 'committeeRepresentative',
        apiStatus: 403,
        templeLookupState: 'ready'
    }), 'personal')
})