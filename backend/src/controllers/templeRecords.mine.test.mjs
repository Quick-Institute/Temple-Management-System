import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../../dist/config/database.js'
import {mine} from '../../dist/controllers/templeRecords.js'

const activeCoAdmin = {
    id: 'c1',
    templeId: 'temple-verified',
    templeName: 'Verified Temple',
    status: 'Active',
    permissions: {announcements: 'view'}
}

const runMine = async ({
                           assignment = activeCoAdmin,
                           registrationAssignment = null,
                           userId = '123e4567-e89b-42d3-a456-426614174000'
                       } = {}) => {
    const originalQuery = pool.query
    const queries = []
    pool.query = async (sql) => {
        const query = String(sql)
        queries.push(query)
        if (query.includes('FROM public."temple_co_admins" c') && query.includes('JOIN public."temples" t')) {
            return {
                rows: assignment?.status === 'Active' ? [{
                    templeId: assignment.templeId,
                    templeName: assignment.templeName
                }] : []
            }
        }
        if (query.includes('FROM information_schema.columns')) {
            return {rows: ['email', 'firstName', 'lastName', 'phone', 'designation'].map(column_name => ({column_name}))}
        }
        if (query.includes('SELECT COUNT(*) ::int AS total')) return {rows: [{total: assignment?.status === 'Active' ? 1 : 0}]}
        if (query.includes('SELECT SUM(CASE WHEN t.')) return {rows: [{s0: assignment?.status === 'Active' ? 1 : 0}]}
        if (query.includes('SELECT EXISTS (SELECT 1') && query.includes('public."temple_owners"')) {
            return {rows: [{isOwner: false, coAdminStatus: 'Active', permissions: {templeProfile: 'view'}}]}
        }
        if (query.includes('FROM public."temples" t') && query.includes('ORDER BY t."name" ASC')) {
            return {
                rows: assignment?.status === 'Active' ? [{
                    id: assignment.templeId,
                    registrationId: 'REG-TEST',
                    name: assignment.templeName,
                    type: 'Temple',
                    status: 'Active',
                    village: '',
                    district: '',
                    submittedOn: null,
                    approvedOn: null,
                    reviewNote: null,
                    deletionRequestedOn: null,
                    deleteAfter: null,
                    applicantName: null,
                    applicantEmail: null,
                    applicantPhone: null,
                    applicantDesignation: null,
                    coAdminCount: 1,
                    seats: 0,
                }] : []
            }
        }
        throw new Error(`Unexpected SQL in /mine test: ${query}`)
    }
    try {
        let payload
        const headers = {}
        const response = {
            setHeader(name, value) {
                headers[name] = value;
                return this
            }, json(value) {
                payload = value;
                return this
            }
        }
        await mine({
            user: {id: userId, email: 'assigned@example.test', role: 'committee-member'},
            query: {limit: '50'}
        }, response)
        return {payload, queries, headers}
    } finally {
        pool.query = originalQuery
    }
}

test('/temple-records/mine returns only the real active Co-Admin temple and server relationship', async () => {
    const {payload, queries, headers} = await runMine()
    assert.equal(payload.success, true)
    assert.equal(payload.count, 1)
    assert.deepEqual(payload.temples.map(row => row.id), ['temple-verified'])
    assert.equal(payload.temples[0].access.isCoAdmin, true)
    assert.ok(queries.some(query => query.includes('FROM public."temple_co_admins" c')))
    assert.equal(headers['Cache-Control'], 'private, no-store')
})

test('authenticated temple assignment and detail responses are not cached by the browser', async () => {
    const {headers} = await runMine()
    assert.equal(headers['Cache-Control'], 'private, no-store')
})

test('/temple-records/mine returns an empty list for an account without an active temple assignment', async () => {
    const {payload} = await runMine({assignment: null, registrationAssignment: null})
    assert.equal(payload.success, true)
    assert.equal(payload.count, 0)
    assert.deepEqual(payload.temples, [])
})

test('/temple-records/mine does not elevate an inactive Co-Admin assignment', async () => {
    const {payload} = await runMine({assignment: {...activeCoAdmin, status: 'Suspended'}, registrationAssignment: null})
    assert.equal(payload.success, true)
    assert.equal(payload.count, 0)
    assert.deepEqual(payload.temples, [])
})