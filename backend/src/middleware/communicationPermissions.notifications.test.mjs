import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile} from 'node:fs/promises'
import pool from '../../dist/config/database.js'
import {
    requireAnnouncementManage,
    requireNotificationManagementView,
    resolveCommunicationPermissions
} from '../../dist/middleware/communicationPermissions.js'

const permissions = (role, manageAnnouncements) => ({
    role,
    manageAnnouncements,
    templeId: 'authorized-temple',
    village: null,
})

test('notification management view is available to Temple Admins and assigned Co-Admins', () => {
    assert.doesNotThrow(() => requireNotificationManagementView(permissions('templeAdmin', 'ownTemple')))
    assert.doesNotThrow(() => requireNotificationManagementView(permissions('coAdmin', 'limited')))
    assert.doesNotThrow(() => requireNotificationManagementView(permissions('coAdmin', 'ownTemple')))
})

test('notification management view denies roles outside temple management and Co-Admins without an active assignment', () => {
    assert.throws(() => requireNotificationManagementView(permissions('coAdmin', 'none')), {status: 403})
    assert.throws(() => requireNotificationManagementView(permissions('family', 'limited')), {status: 403})
    assert.throws(() => requireNotificationManagementView(permissions('committeeRepresentative', 'limited')), {status: 403})
    assert.throws(() => requireNotificationManagementView(permissions('superAdmin', 'none')), {status: 403})
})

test('notification management endpoints use the grant and active temple assignment is checked server-side', async () => {
    const [middleware, controller] = await Promise.all([
        readFile(new URL('./communicationPermissions.ts', import.meta.url), 'utf8'),
        readFile(new URL('../controllers/notification.controller.ts', import.meta.url), 'utf8'),
    ])

    assert.match(middleware, /FROM public\."temple_co_admins"[\s\S]*?WHERE "templeId" = \$1[\s\S]*?LOWER\("email"\) = LOWER\(\$2\)[\s\S]*?"status" = 'Active'/)
    assert.match(middleware, /manageAnnouncements: "ownTemple"/)
    assert.equal((controller.match(/requireNotificationManagementView\(permissions\)/g) ?? []).length, 4)
    assert.match(controller, /n\."templeId" = \$1/)
})

test('notification recipient reports read public user names and retain tenant filters', async () => {
    const controller = await readFile(new URL('../controllers/notification.controller.ts', import.meta.url), 'utf8')
    assert.ok(controller.includes('WITH accounts AS ('))
    assert.ok(controller.includes('u."firstName", u."lastName"'))
    assert.ok(controller.includes('FROM public.users u'))
    assert.doesNotMatch(controller, /registration\./)
    assert.match(controller, /LEFT JOIN accounts u ON u\.user_id = n\."recipientUserId"/)
    assert.match(controller, /n\."templeId" = \$1 AND n\."channel" = 'in_app'[\s\S]{0,140}n\."relatedEntityId" = \$3/)
})

test('communication dispatch persists only tenant-scoped in-app notifications', async () => {
    const [dispatch, controller] = await Promise.all([
        readFile(new URL('../services/announcementNotification.service.ts', import.meta.url), 'utf8'),
        readFile(new URL('../controllers/notification.controller.ts', import.meta.url), 'utf8'),
    ])
    assert.match(dispatch, /FROM public\.users u[\s\S]*?WHERE u\."templeId" = \$1 AND u\."status" = 'active'/)
    assert.doesNotMatch(dispatch, /registration\./)
    assert.match(dispatch, /channel: "in_app"/)
    assert.match(dispatch, /Notification\.createOnce\(/)
    assert.doesNotMatch(dispatch, /mailConfigured|claimEmailNotification|deliverEmailNotice|channel: "email"/)
    assert.match(controller, /WHERE "templeId" = \$1\s+AND "channel" = 'in_app'\s+GROUP BY "channel"/)
    assert.match(controller, /email: false,\s+sms: false,\s+whatsapp: false,\s+push: false/)
    assert.match(controller, /deliveryRecent: \[\]/)
})

test('announcement create and update workflows use the same verified communication permission resolver', async () => {
    const [controller, readController, attachmentController] = await Promise.all([
        readFile(new URL('../controllers/announcement.controller.ts', import.meta.url), 'utf8'),
        readFile(new URL('../controllers/announcementRead.controller.ts', import.meta.url), 'utf8'),
        readFile(new URL('../controllers/announcementAttachment.controller.ts', import.meta.url), 'utf8'),
    ])
    assert.ok((controller.match(/requireAnnouncementManage\(permissions\)/g) ?? []).length >= 5)
    assert.match(controller, /resolveCommunicationPermissions\(req as AuthedRequest, templeId\)[\s\S]{0,100}requireAnnouncementManage\(permissions\)/)
    assert.match(readController, /requireAnnouncementManage\(permissions\)/)
    assert.match(attachmentController, /requireAnnouncementManage\(permissions\)/)
})

const coAdminQueryHarness = async ({
                                       assignmentTemple = 'authorized-temple',
                                       status = 'Active',
                                       permission = 'view'
                                   } = {}, callback) => {
    const original = pool.query
    pool.query = async (sql, values = []) => {
        const query = String(sql)
        if (query.includes('FROM public.users') && query.includes('::integer')) {
            return {
                rows: [{
                    id: '27',
                    role: 'committee-member',
                    designation: null,
                    temple_id: 'reg-temple',
                    village: 'Colombo'
                }]
            }
        }
        if (query.includes('FROM public."temple_co_admins"')) {
            const matches = values[0] === assignmentTemple && status === 'Active'
            return {rows: matches ? [{permissions: permission === 'empty' ? {} : {announcements: permission}}] : []}
        }
        if (query.includes('FROM public."temples" pt')) {
            return {rows: values[0] === 'authorized-temple' ? [{present: true}] : []}
        }
        throw new Error(`Unexpected query in authorization test: ${query}`)
    }
    try {
        return await callback()
    } finally {
        pool.query = original
    }
}

const request = templeId => ({
    user: {id: '27', email: 'sunil@example.test', role: 'committee-member'},
    params: {templeId}
})

test('an active Co-Admin with an empty module permission map resolves the tenant-scoped manager workflow', async () => {
    await coAdminQueryHarness({permission: 'empty'}, async () => {
        const resolved = await resolveCommunicationPermissions(request('authorized-temple'), 'authorized-temple')
        assert.equal(resolved.role, 'coAdmin')
        assert.equal(resolved.manageAnnouncements, 'ownTemple')
        assert.doesNotThrow(() => requireAnnouncementManage(resolved))
        assert.doesNotThrow(() => requireNotificationManagementView(resolved))
    })
})

test('an active Co-Admin with announcement view permission resolves through the account assignment', async () => {
    await coAdminQueryHarness({permission: 'view'}, async () => {
        const resolved = await resolveCommunicationPermissions(request('authorized-temple'), 'authorized-temple')
        assert.equal(resolved.role, 'coAdmin')
        assert.equal(resolved.manageAnnouncements, 'ownTemple')
        assert.doesNotThrow(() => requireNotificationManagementView(resolved))
        assert.doesNotThrow(() => requireAnnouncementManage(resolved))
    })
})

test('an active Co-Admin with announcement full permission resolves to manager access', async () => {
    await coAdminQueryHarness({permission: 'full'}, async () => {
        const resolved = await resolveCommunicationPermissions(request('authorized-temple'), 'authorized-temple')
        assert.equal(resolved.role, 'coAdmin')
        assert.equal(resolved.manageAnnouncements, 'ownTemple')
        assert.doesNotThrow(() => requireNotificationManagementView(resolved))
    })
})

test('a Co-Admin without an active appointment does not resolve as a manager', async () => {
    await coAdminQueryHarness({status: 'Suspended'}, async () => {
        const resolved = await resolveCommunicationPermissions(request('authorized-temple'), 'authorized-temple')
        assert.equal(resolved.role, 'committeeRepresentative')
        assert.throws(() => requireNotificationManagementView(resolved), {status: 403})
    })
})

test('an active Co-Admin with an explicit none value still receives only this temple manager workflow', async () => {
    await coAdminQueryHarness({permission: 'none'}, async () => {
        const resolved = await resolveCommunicationPermissions(request('authorized-temple'), 'authorized-temple')
        assert.equal(resolved.role, 'coAdmin')
        assert.equal(resolved.manageAnnouncements, 'ownTemple')
        assert.doesNotThrow(() => requireNotificationManagementView(resolved))
        assert.doesNotThrow(() => requireAnnouncementManage(resolved))
    })
})

test('an active assignment for another temple cannot authorize this temple', async () => {
    await coAdminQueryHarness({}, async () => {
        await assert.rejects(resolveCommunicationPermissions(request('other-temple'), 'other-temple'), {status: 403})
    })
})

test('legacy announcement permission values do not narrow the active Co-Admin tenant workflow', async () => {
    await coAdminQueryHarness({permission: 'view'}, async () => {
        const resolved = await resolveCommunicationPermissions(request('authorized-temple'), 'authorized-temple')
        assert.doesNotThrow(() => requireAnnouncementManage(resolved))
    })
})