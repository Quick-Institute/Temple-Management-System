import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../dist/config/database.js'
import * as User from '../dist/models/User.js'
import {loginPolicy} from '../dist/utils/loginPolicy.js'

const providerInput = {role:'family-user',firstName:'Asha',lastName:'Perera',email:'asha@example.test',displayName:'Asha Perera',passwordHash:`$2b$12$${'a'.repeat(53)}`}

test('provider account creation is disabled when public OAuth storage is unavailable', async () => {
  await assert.rejects(User.createFromProvider(providerInput), error => error.status === 503 && error.code === 'OAUTH_STORAGE_UNAVAILABLE')
})

test('profile completion is disabled when requested fields do not exist in public.users', async () => {
  await assert.rejects(User.saveProfileCompletion('42', {
    role:'family-user',phone:'0771234567',templeId:'temple-id',templeName:'Temple',templeCode:'T1',
    designation:null,designationOther:null,committee:null,committeeOther:null,nic:'123456789V',
    address:'12 Main Road',village:'Colombo',district:'Colombo',postalCode:'00100',status:undefined,
    profileCompleted:true,
  }), error => error.status === 503 && error.code === 'PROFILE_STORAGE_UNAVAILABLE')
})

test('NIC lookup uses the existing public.users nic column', async () => {
  const originalQuery = pool.query
  let capturedSql = ''
  pool.query = async sql => { capturedSql = String(sql); return {rows:[]} }
  try {
    await User.findByNic('123456789V')
    assert.match(capturedSql,/FROM public\.users/)
    assert.match(capturedSql,/UPPER\("nic"\)/)
    assert.doesNotMatch(capturedSql,/registration\./)
  } finally { pool.query = originalQuery }
})

test('findById accepts only existing integer public user IDs and selects actual public columns', async () => {
  const originalQuery = pool.query
  const statements = []
  pool.query = async sql => { statements.push(String(sql)); return {rows:[{id:'42',role:'family-user',first_name:'Asha',last_name:'Perera',phone:'0771234567',password_hash:'hash',temple_id:null}] } }
  try {
    assert.equal((await User.findById('123e4567-e89b-42d3-a456-426614174000')), undefined)
    const publicRow = await User.findById('42')
    assert.equal(publicRow?.first_name,'Asha')
    assert.equal(statements.length,1)
    assert.match(statements[0],/FROM public\.users/)
    assert.match(statements[0],/"firstName" AS first_name/)
    assert.doesNotMatch(statements[0],/registration\./)
  } finally { pool.query = originalQuery }
})

test('profile completion state is derived from supported account fields', () => {
  assert.equal(User.publicUser({role:'temple-admin',phone:'0771234567',designation:'Administrator'}).profileCompleted,true)
  assert.equal(User.publicUser({role:'temple-admin',phone:'',designation:'Administrator'}).profileCompleted,false)
})

test('public accounts without an email verification column can authenticate without claiming verification state', () => {
  assert.deepEqual(loginPolicy({role:'family-user',status:'active',email_verified:null}), {pendingApproval:false})
  assert.throws(() => loginPolicy({role:'family-user',status:'active',email_verified:false}), {status:403,code:'EMAIL_NOT_VERIFIED'})
})
