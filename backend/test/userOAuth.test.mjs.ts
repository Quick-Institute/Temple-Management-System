import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../dist/config/database.js'
import * as User from '../dist/models/User.js'
import {loginPolicy} from '../dist/utils/loginPolicy.js'

/*
 * These tests describe the schema this repository actually ships: ONE public schema, with the
 * `users` table in db/schema.sql - snake_case columns, a UUID primary key. They used to assert the
 * opposite (camelCase columns and an integer id), which is how a build that reads `"firstName"` from
 * a table that has `first_name` was able to look correct and fail on the first sign-in.
 *
 * No database is touched: `pool.query` is swapped for a recorder for the length of one test, so the
 * only thing asserted is the statement the model builds. The recorder is deliberately loose (`any`
 * on the returned functions) - a stand-in for `Pool.query` cannot satisfy every overload of it, and
 * the tests never read the parts of pg's QueryResult (`command`, `rowCount`, `oid`, `fields`) that
 * a real connection adds.
 */

/** @typedef {{sql: string, params: unknown[] | undefined}} Statement */

/**
 * @param {(sql: string) => Record<string, unknown>[]} rowsFor
 * @returns {{query: any, statements: Statement[]}}
 */
const stubQuery = (rowsFor) => {
    /** @type {Statement[]} */
    const statements = []
    /** @type {any} */
    const query = async (/** @type {unknown} */ sql, /** @type {unknown[] | undefined} */ params) => {
        statements.push({sql: String(sql), params})
        return {rows: rowsFor(String(sql))}
    }
    return {query, statements}
}

const providerInput = {
    role: 'family-user',
    firstName: 'Asha',
    lastName: 'Perera',
    email: 'asha@example.test',
    displayName: 'Asha Perera',
    passwordHash: `$2b$12$${'a'.repeat(53)}`
}

test('provider account creation writes the public.users columns the schema has', async () => {
    const originalQuery = pool.query
    const stub = stubQuery(() => [{
        id: '8ea42fc9-f90e-4e3b-9020-5515511fe15e',
        role: 'family-user',
        first_name: 'Asha',
        last_name: 'Perera',
        phone: null,
        password_hash: 'hash',
        temple_id: null,
        email: 'asha@example.test',
        status: 'pending'
    }])
    pool.query = stub.query
    try {
        const created = await User.createFromProvider(providerInput)
        const sql = stub.statements[0]?.sql ?? ''
        assert.match(sql, /INSERT INTO public\.users/)
        assert.match(sql, /first_name/)
        assert.match(sql, /password_hash/)
        assert.doesNotMatch(sql, /registration\./)
        assert.equal(created.first_name, 'Asha')
    } finally {
        pool.query = originalQuery
    }
})

test('profile completion updates the stored public.users profile columns', async () => {
    const originalQuery = pool.query
    const stub = stubQuery(() => [{
        id: '8ea42fc9-f90e-4e3b-9020-5515511fe15e',
        role: 'family-user',
        first_name: 'Asha',
        last_name: 'Perera',
        phone: '0771234567',
        password_hash: 'hash',
        temple_id: 'tpl-1',
        village: 'Colombo',
        district: 'Colombo',
        postal_code: '00100',
        address: '12 Main Road',
        nic: '123456789V',
        status: 'active'
    }])
    pool.query = stub.query
    try {
        await User.saveProfileCompletion('8ea42fc9-f90e-4e3b-9020-5515511fe15e', {
            role: 'family-user', phone: '0771234567', templeId: 'tpl-1', templeName: 'Temple', templeCode: 'T1',
            designation: null, designationOther: null, committee: null, committeeOther: null, nic: '123456789V',
            address: '12 Main Road', village: 'Colombo', district: 'Colombo', postalCode: '00100', status: undefined,
            profileCompleted: true,
        })
        const sql = stub.statements[0]?.sql ?? ''
        assert.match(sql, /UPDATE public\.users/)
        assert.match(sql, /address\s+=/)
        assert.match(sql, /village\s+=/)
        assert.match(sql, /postal_code\s+=/)
        assert.doesNotMatch(sql, /registration\./)
    } finally {
        pool.query = originalQuery
    }
})

test('NIC lookup uses the existing public.users nic column', async () => {
    const originalQuery = pool.query
    const stub = stubQuery(() => [])
    pool.query = stub.query
    try {
        await User.findByNic('123456789V')
        const sql = stub.statements[0]?.sql ?? ''
        assert.match(sql, /FROM public\.users/)
        assert.match(sql, /UPPER\("?nic"?\)/)
        assert.doesNotMatch(sql, /registration\./)
    } finally {
        pool.query = originalQuery
    }
})

test('findById uses the UUID primary key and reads the snake_case public columns', async () => {
    const originalQuery = pool.query
    const stub = stubQuery(() => [{
        id: '8ea42fc9-f90e-4e3b-9020-5515511fe15e',
        role: 'family-user',
        first_name: 'Asha',
        last_name: 'Perera',
        phone: '0771234567',
        password_hash: 'hash',
        temple_id: null
    }])
    pool.query = stub.query
    try {
        await User.findById('123e4567-e89b-42d3-a456-426614174000')
        assert.equal(stub.statements.length, 1)
        const statement = stub.statements[0]
        assert.match(statement?.sql ?? '', /FROM public\.users/)
        assert.match(statement?.sql ?? '', /first_name/)
        assert.match(statement?.sql ?? '', /password_hash/)
        assert.doesNotMatch(statement?.sql ?? '', /"firstName"/)
        assert.doesNotMatch(statement?.sql ?? '', /registration\./)
        assert.deepEqual(statement?.params, ['123e4567-e89b-42d3-a456-426614174000'])
    } finally {
        pool.query = originalQuery
    }
})

test('profile completion state is derived from the stored account fields', () => {
    assert.equal(User.publicUser({
        role: 'temple-admin',
        phone: '0771234567',
        designation: 'Administrator'
    })?.profileCompleted, true)
    assert.equal(User.publicUser({
        role: 'temple-admin',
        phone: '',
        designation: 'Administrator'
    })?.profileCompleted, false)
})

test('public accounts without an email verification column can authenticate without claiming verification state', () => {
    assert.deepEqual(loginPolicy({
        role: 'family-user',
        status: 'active',
        email_verified: null
    }), {pendingApproval: false})
    assert.throws(() => loginPolicy({role: 'family-user', status: 'active', email_verified: false}), {
        status: 403,
        code: 'EMAIL_NOT_VERIFIED'
    })
})