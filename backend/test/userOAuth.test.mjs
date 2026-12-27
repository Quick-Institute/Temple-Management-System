import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../dist/config/database.js'
import * as OAuth from '../dist/models/OAuthAccount.js'

test('OAuth storage reports ready only when all existing OAuth tables are present', async () => {
    const originalQuery = pool.query
    const statements = []
    pool.query = async sql => {
        statements.push(String(sql))
        return {
            rows: [{
                accounts: 'oauth_accounts',
                states: 'oauth_states',
                exchangeCodes: null,
                userReferences: false
            }]
        }
    }
    try {
        assert.equal(await OAuth.storageAvailable(), false)
        assert.match(statements[0], /to_regclass/)
        assert.doesNotMatch(statements[0], /\b(?:CREATE|ALTER|DROP|DELETE|UPDATE|INSERT)\b/i)
    } finally {
        pool.query = originalQuery
    }
})

test('OAuth storage reports ready only when all OAuth user references target public.users', async () => {
    const originalQuery = pool.query
    pool.query = async () => ({
        rows: [{
            accounts: 'oauth_accounts',
            states: 'oauth_states',
            exchangeCodes: 'oauth_exchange_codes',
            userReferences: true
        }]
    })
    try {
        assert.equal(await OAuth.storageAvailable(), true)
    } finally {
        pool.query = originalQuery
    }
})