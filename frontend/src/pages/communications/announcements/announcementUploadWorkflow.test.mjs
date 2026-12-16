import test from 'node:test'
import assert from 'node:assert/strict'
import {persistAnnouncementRecord, uploadPendingAnnouncementFiles} from './announcementUploadWorkflow.ts'

test('create retry reuses the saved announcement and edit retries never create', async () => {
  const calls = {create: 0, update: 0}
  const create = async input => {calls.create++;return {id: 'announcement-1', ...input}}
  const update = async (record, input) => {calls.update++;return {...record, ...input}}
  const firstPayload = {title: 'Created once'}
  const created = await persistAnnouncementRecord(null, firstPayload, create, update)
  const retried = await persistAnnouncementRecord(created, firstPayload, create, update)
  const edited = await persistAnnouncementRecord({id: 'existing'}, {title: 'Edited'}, create, update)
  assert.equal(retried.id, created.id)
  assert.equal(edited.title, 'Edited')
  assert.deepEqual(calls, {create: 1, update: 2})
})

test('attachment retries preserve completed files and retry only failures', async () => {
  const queue = [
    {key: 'upload-a', file: 'a.pdf', status: 'queued'},
    {key: 'upload-b', file: 'b.pdf', status: 'queued'},
  ]
  const attempts = new Map()
  const apply = (key, status, error) => {
    const item = queue.find(candidate => candidate.key === key)
    Object.assign(item, {status, error})
  }
  const upload = async item => {
    attempts.set(item.key, (attempts.get(item.key) ?? 0) + 1)
    if (item.key === 'upload-b' && attempts.get(item.key) === 1) throw new Error('Connection lost')
    return {id: `attachment-${item.key}`}
  }

  assert.equal(await uploadPendingAnnouncementFiles(queue, upload, apply), 1)
  assert.deepEqual(queue.map(item => item.status), ['uploaded', 'failed'])
  assert.equal(queue[0].error, undefined)
  assert.equal(queue[1].error, 'Connection lost')

  assert.equal(await uploadPendingAnnouncementFiles(queue, upload, apply), 0)
  assert.deepEqual(queue.map(item => item.status), ['uploaded', 'uploaded'])
  assert.equal(attempts.get('upload-a'), 1)
  assert.equal(attempts.get('upload-b'), 2)
})

test('failed attachment retries retain the same idempotency key', async () => {
  const queue = [{key: 'stable-upload-id', file: 'notice.pdf', status: 'failed'}]
  const sentKeys = []
  await uploadPendingAnnouncementFiles(queue, async item => {sentKeys.push(item.key)}, (key, status) => {queue[0].status = status})
  assert.deepEqual(sentKeys, ['stable-upload-id'])
  assert.equal(queue[0].status, 'uploaded')
})
