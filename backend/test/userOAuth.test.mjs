import test from 'node:test'
import assert from 'node:assert/strict'
import pool from '../dist/config/database.js'
import * as User from '../dist/models/User.js'

const providerInput = {role:'family-user',firstName:'Asha',lastName:'Perera',email:'asha@example.test',displayName:'Asha Perera',passwordHash:`$2b$12$${'a'.repeat(53)}`}

test('provider account creation refuses to invent the required registration phone', async () => {
  const originalQuery = pool.query
  let queryCount = 0
  pool.query = async () => { queryCount += 1; return {rows:[]} }
  try {
    await assert.rejects(User.createFromProvider(providerInput), error => error.status === 400 && /phone number is required/i.test(error.message))
    assert.equal(queryCount, 0)
  } finally {
    pool.query = originalQuery
  }
})

test('provider account creation rejects an invalid phone or password hash before SQL', async () => {
  const originalQuery = pool.query
  let queryCount = 0
  pool.query = async () => { queryCount += 1; return {rows:[]} }
  try {
    await assert.rejects(User.createFromProvider({...providerInput,phone:'not-a-phone'}), error => error.status === 400)
    await assert.rejects(User.createFromProvider({...providerInput,phone:'0771234567',passwordHash:''}), error => error.status === 400 && /password hash/i.test(error.message))
    assert.equal(queryCount, 0)
  } finally {
    pool.query = originalQuery
  }
})

test('provider account creation uses registration columns and the supplied password hash when a real phone is present', async () => {
  const originalQuery = pool.query
  let capturedSql = ''
  let capturedValues = []
  pool.query = async (sql, values) => {
    capturedSql = String(sql)
    capturedValues = values
    return {rows:[{id:'123e4567-e89b-42d3-a456-426614174000',role:'family-user',phone:'0771234567'}]}
  }
  try {
    const created = await User.createFromProvider({...providerInput,phone:' 0771234567 '})
    assert.equal(created.id,'123e4567-e89b-42d3-a456-426614174000')
    assert.match(capturedSql,/INSERT INTO registration\.users/)
    assert.match(capturedSql,/password_hash/)
    assert.doesNotMatch(capturedSql,/profile_completed/)
    assert.equal(capturedValues[4],'0771234567')
    assert.equal(capturedValues[5],providerInput.passwordHash)
  } finally {
    pool.query = originalQuery
  }
})

test('profile completion updates supported registration columns without profile completion columns', async () => {
  const originalQuery = pool.query
  let capturedSql = ''
  let capturedValues = []
  pool.query = async (sql, values) => {
    capturedSql = String(sql)
    capturedValues = values
    return {rows:[{id:'123e4567-e89b-42d3-a456-426614174000',role:'family-user',phone:'0771234567'}]}
  }
  try {
    const updated = await User.saveProfileCompletion('123e4567-e89b-42d3-a456-426614174000', {
      role:'family-user',phone:'0771234567',templeId:'temple-id',templeName:'Temple',templeCode:'T1',
      designation:null,designationOther:null,committee:null,committeeOther:null,nic:'123456789V',
      address:'12 Main Road',village:'Colombo',district:'Colombo',postalCode:'00100',status:undefined,
      profileCompleted:true,
    })
    assert.ok(updated)
    assert.match(capturedSql,/UPDATE registration\.users/)
    assert.match(capturedSql,/committee = \$10/)
    assert.match(capturedSql,/postal_code = \$16/)
    assert.match(capturedSql,/WHERE id = \$1::uuid/)
    assert.doesNotMatch(capturedSql,/profile_completed/)
    assert.equal(capturedValues[4],'temple-id')
  } finally {
    pool.query = originalQuery
  }
})

test('profile completion state is derived from existing account fields', () => {
  assert.equal(User.publicUser({role:'temple-admin',phone:'0771234567',designation:'Administrator'}).profileCompleted,true)
  assert.equal(User.publicUser({role:'temple-admin',phone:'',designation:'Administrator'}).profileCompleted,false)
})

test('NIC lookup uses the registration schema and existing NIC field', async () => {
  const originalQuery = pool.query
  let capturedSql = ''
  pool.query = async sql => {
    capturedSql = String(sql)
    return {rows:[]}
  }
  try {
    await User.findByNic('123456789V')
    assert.match(capturedSql,/FROM registration\.users/)
    assert.match(capturedSql,/UPPER\(nic\)/)
    assert.doesNotMatch(capturedSql,/profile_completed/)
  } finally {
    pool.query = originalQuery
  }
})

test('findById maps UUID registration rows and integer public rows to UserRow', async () => {
  const originalQuery = pool.query
  const statements = []
  pool.query = async sql => {
    const statement = String(sql)
    statements.push(statement)
    return {rows:[{id:statement.includes('registration.users')?'123e4567-e89b-42d3-a456-426614174000':'42',role:'family-user',first_name:'Asha',last_name:'Perera',phone:'0771234567',password_hash:'hash',temple_id:null,designation:null,village:null,district:null,postal_code:null,address:null,nic:null,committee_name:null}]}
  }
  try {
    const registration = await User.findById('123e4567-e89b-42d3-a456-426614174000')
    const legacyPublic = await User.findById('42')
    assert.equal(registration?.first_name,'Asha')
    assert.equal(legacyPublic?.first_name,'Asha')
    assert.match(statements[0],/FROM registration\.users/)
    assert.match(statements[1],/FROM public\.users/)
    assert.match(statements[1],/"firstName" AS first_name/)
  } finally {
    pool.query = originalQuery
  }
})
