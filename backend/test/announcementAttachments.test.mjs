import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, rm, writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import path from 'node:path'
import {
  ANNOUNCEMENT_MAX_FILES,
  ANNOUNCEMENT_MAX_FILE_SIZE_BYTES,
  hasAllowedAnnouncementFileSignature,
} from '../src/services/announcementFileValidation.ts'
import {
  announcementUploadFilename,
  isValidAnnouncementUploadIdentity,
} from '../src/services/announcementUploadIdempotency.ts'
import {
  resolveAnnouncementAttachmentPath,
  resolveAnnouncementUploadedFilePath,
} from '../dist/services/announcementAttachmentPath.js'
import {uploadDirFor} from '../dist/config/paths.js'

test('announcement upload limits are five files at five MiB each', () => {
  assert.equal(ANNOUNCEMENT_MAX_FILES, 5)
  assert.equal(ANNOUNCEMENT_MAX_FILE_SIZE_BYTES, 5 * 1024 * 1024)
})

test('retry tokens produce stable, announcement-scoped attachment paths', () => {
  const identity = {
    templeId: 'temple-a',
    announcementId: 'announcement-a',
    userId: 'admin-a',
    uploadId: '3f45ea5c-0905-4b86-8e42-91c2ac86bede',
    contentHash: 'a'.repeat(64),
    originalName: 'notice.pdf',
  }
  assert.equal(isValidAnnouncementUploadIdentity(identity), true)
  assert.equal(announcementUploadFilename(identity), announcementUploadFilename(identity))
  assert.notEqual(announcementUploadFilename(identity), announcementUploadFilename({...identity, announcementId: 'announcement-b'}))
  assert.notEqual(announcementUploadFilename(identity), announcementUploadFilename({...identity, userId: 'admin-b'}))
  assert.equal(isValidAnnouncementUploadIdentity({...identity, uploadId: 'invalid'}), false)
  assert.throws(() => announcementUploadFilename({...identity, contentHash: 'bad'}))
})

test('attachment paths stay inside the announcement upload directory', () => {
  const expected = path.join(uploadDirFor('announcements'), 'notice.pdf')
  assert.equal(resolveAnnouncementAttachmentPath('/uploads/announcements/notice.pdf'), expected)
  assert.equal(resolveAnnouncementUploadedFilePath('/tmp/uploads/announcements/notice.pdf'), expected)
  assert.throws(() => resolveAnnouncementAttachmentPath('/uploads/announcements/../../etc/passwd'))
  assert.throws(() => resolveAnnouncementAttachmentPath('/uploads/announcements/..'))
  assert.throws(() => resolveAnnouncementAttachmentPath('/uploads/announcements/notice.exe'))
  assert.throws(() => resolveAnnouncementUploadedFilePath('/tmp/uploads/announcements/../../etc/passwd'))
  assert.throws(() => resolveAnnouncementUploadedFilePath('/tmp/uploads/announcements/notice.exe'))
})

test('attachment content signatures accept supported formats and reject MIME spoofing', async () => {
  const directory = await mkdtemp(path.join(tmpdir(), 'tms-announcement-upload-'))
  try {
    const samples = [
      ['image/jpeg', Buffer.from([0xff, 0xd8, 0xff, 0x00])],
      ['image/png', Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])],
      ['image/webp', Buffer.from('RIFF0000WEBP')],
      ['application/pdf', Buffer.from('%PDF-1.7')],
    ]

    for (const [mimeType, content] of samples) {
      const filePath = path.join(directory, `${mimeType.replace('/', '-')}.bin`)
      await writeFile(filePath, content)
      assert.equal(await hasAllowedAnnouncementFileSignature({path: filePath, mimetype: mimeType}), true)
    }

    const spoofedPath = path.join(directory, 'spoofed.png')
    await writeFile(spoofedPath, Buffer.from('%PDF-1.7'))
    assert.equal(await hasAllowedAnnouncementFileSignature({path: spoofedPath, mimetype: 'image/png'}), false)
    assert.equal(await hasAllowedAnnouncementFileSignature({path: spoofedPath, mimetype: 'text/plain'}), false)
  } finally {
    await rm(directory, {recursive: true, force: true})
  }
})
