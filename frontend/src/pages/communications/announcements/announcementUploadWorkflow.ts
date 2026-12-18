export type UploadQueueItem = {key: string; status: 'queued' | 'uploading' | 'uploaded' | 'failed'}
export type UploadQueueStatus = 'uploading' | 'uploaded' | 'failed'

/** An existing persisted record is always updated, never recreated on a retry. */
export const persistAnnouncementRecord = async <TRecord, TPayload>(
  existing: TRecord | null,
  payload: TPayload,
  create: (payload: TPayload) => Promise<TRecord>,
  update: (record: TRecord, payload: TPayload) => Promise<TRecord>,
): Promise<TRecord> => existing ? update(existing, payload) : create(payload)

/** Uploads one file at a time so completed items remain complete across retries. */
export const uploadPendingAnnouncementFiles = async <T extends UploadQueueItem>(
  items: T[],
  upload: (item: T) => Promise<unknown>,
  update: (key: string, status: UploadQueueStatus, error?: string, result?: unknown) => void,
): Promise<number> => {
  let failed = 0
  for (const item of items.filter(candidate => candidate.status !== 'uploaded')) {
    update(item.key, 'uploading')
    try {
      const result = await upload(item)
      update(item.key, 'uploaded', undefined, result)
    } catch (error) {
      failed += 1
      update(item.key, 'failed', error instanceof Error ? error.message : 'Upload failed. Retry this attachment.')
    }
  }
  return failed
}
