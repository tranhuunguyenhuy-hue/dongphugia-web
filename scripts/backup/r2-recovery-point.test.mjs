import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'
import { publishRecoveryPoint, retrieveRecoveryPoint } from './r2-recovery-point.mjs'

const bucket = 'dongphugia-backup'
const key = 'r03/test/17.tar.age'
const sealed = Buffer.from('age-encryption.org/v1\nsynthetic ciphertext fixture')
const sha256 = createHash('sha256').update(sealed).digest('hex')
const content = (size, Key = 'r03/monthly/11.tar.age') => ({ Key, Size: size, StorageClass: 'STANDARD' })
const lifecycle = [['monthly', 35], ['pre-change', 35], ['test', 14]].map(([type, days]) => ({
  enabled: true,
  conditions: { prefix: `r03/${type}/` },
  deleteObjectsTransition: { condition: { type: 'Age', maxAge: days * 86400 } },
}))
const metadata = {
  [`/r2/buckets/${bucket}`]: { name: bucket, storage_class: 'Standard', jurisdiction: 'default', location: 'APAC' },
  [`/r2/buckets/${bucket}/domains/managed`]: { enabled: false },
  [`/r2/buckets/${bucket}/domains/custom`]: { domains: [] },
  [`/r2/buckets/${bucket}/lifecycle`]: { rules: lifecycle },
}

let work, path, request, s3

beforeEach(async () => {
  work = await mkdtemp(join(tmpdir(), 'r03-r2-'))
  path = join(work, 'recovery.tar.age')
  await writeFile(path, sealed)
  request = vi.fn(async (endpoint, jurisdiction) => {
    if (endpoint !== '/r2/buckets') return { result: metadata[endpoint] }
    if (jurisdiction === 'fedramp') return null
    const buckets = jurisdiction === 'default' ? [{ name: bucket }] : []
    return { result: { buckets }, result_info: { total_count: buckets.length } }
  })
  s3 = vi.fn(async operation => {
    if (operation === 'list-multipart-uploads') return { IsTruncated: false }
    if (operation === 'list-objects-v2') return { IsTruncated: false, KeyCount: 0 }
    return { ETag: 'fixture' }
  })
})
afterEach(async () => { await rm(work, { recursive: true, force: true }) })

const publish = (extra = {}) => publishRecoveryPoint({ key, path, request, s3, exclusive: true, ...extra })
const operations = () => s3.mock.calls.map(([name]) => name)

describe('R2 recovery point', () => {
  it('uploads with one conditional write at exactly the 8 GB projected cap', async () => {
    const existingPayload = 8_000_000_000 - sealed.length - 2 * 8192
    s3.mockImplementationOnce(async () => ({ IsTruncated: false }))
      .mockImplementationOnce(async () => ({ IsTruncated: false, KeyCount: 1, Contents: [content(existingPayload)] }))
    await expect(publish()).resolves.toEqual({ bytes: sealed.length, sha256, used: existingPayload + 8192, projected: 8_000_000_000 })
    expect(operations()).toEqual(['list-multipart-uploads', 'list-objects-v2', 'put-object'])
    expect(s3.mock.calls[2][1]).toContain('--if-none-match')
    expect(s3.mock.calls[2][1]).toContain('*')
  })

  it('stops one byte over the cap before uploading', async () => {
    s3.mockImplementationOnce(async () => ({ IsTruncated: false }))
      .mockImplementationOnce(async () => ({
        IsTruncated: false, KeyCount: 1, Contents: [content(8_000_000_001 - sealed.length - 2 * 8192)],
      }))
    await expect(publish()).rejects.toThrow('R2_ACCOUNT_CAP_EXCEEDED')
    expect(operations()).not.toContain('put-object')
  })

  it.each([
    ['unfinished multipart', { IsTruncated: false, Uploads: [{}] }, {}, 'R2_MULTIPART_USAGE_UNVERIFIED'],
    ['truncated object inventory', { IsTruncated: false }, { IsTruncated: true }, 'R2_OBJECT_USAGE_UNVERIFIED'],
    ['unknown object size', { IsTruncated: false },
      { IsTruncated: false, KeyCount: 1, Contents: [content(null)] }, 'R2_OBJECT_USAGE_UNVERIFIED'],
    ['duplicate recovery key', { IsTruncated: false },
      { IsTruncated: false, KeyCount: 1, Contents: [content(80, key)] }, 'R2_RECOVERY_POINT_EXISTS'],
  ])('stops on %s', async (_case, uploads, objects, error) => {
    s3.mockResolvedValueOnce(uploads).mockResolvedValueOnce(objects)
    await expect(publish()).rejects.toThrow(error)
    expect(operations()).not.toContain('put-object')
  })

  it('fails closed if another bucket exists or account metadata is denied', async () => {
    request.mockResolvedValueOnce({ result: { buckets: [{ name: bucket }, { name: 'other' }] }, result_info: { total_count: 2 } })
    await expect(publish()).rejects.toThrow('R2_ACCOUNT_INVENTORY_UNVERIFIED')
    request.mockRejectedValueOnce(new Error('R2_METADATA_REQUEST_DENIED'))
    await expect(publish()).rejects.toThrow('R2_METADATA_REQUEST_DENIED')
    expect(s3).not.toHaveBeenCalled()
  })

  it('stops when exclusivity is missing, when the archive is not age, or when public access or short expiry is detected', async () => {
    await expect(publish({ exclusive: false })).rejects.toThrow('R2_EXCLUSIVE_ACCOUNT_UNVERIFIED')
    const plain = join(work, 'plaintext')
    await writeFile(plain, 'Unencrypted content with sufficient length')
    await expect(publish({ path: plain })).rejects.toThrow('R2_ARCHIVE_NOT_AGE')
    const override = (suffix, result) => async (endpoint, jurisdiction) =>
      endpoint.endsWith(suffix) ? { result } : request(endpoint, jurisdiction)
    await expect(publish({ request: override('/domains/managed', { enabled: true }) }))
      .rejects.toThrow('R2_BUCKET_CONTRACT_INVALID')
    await expect(publish({ request: override('/lifecycle', { rules: lifecycle.slice(1) }) }))
      .rejects.toThrow('R2_LIFECYCLE_UNVERIFIED')
    expect(s3).not.toHaveBeenCalled()
  })

  it('propagates object permission and upload failures without retries', async () => {
    s3.mockRejectedValueOnce(new Error('R2_S3_LIST_MULTIPART_UPLOADS_FAILED'))
    await expect(publish()).rejects.toThrow('R2_S3_LIST_MULTIPART_UPLOADS_FAILED')
    s3.mockResolvedValueOnce({ IsTruncated: false }).mockResolvedValueOnce({ IsTruncated: false, KeyCount: 0 })
      .mockRejectedValueOnce(new Error('R2_S3_PUT_OBJECT_FAILED'))
    await expect(publish()).rejects.toThrow('R2_S3_PUT_OBJECT_FAILED')
    expect(operations().filter(value => value === 'put-object')).toHaveLength(1)
  })

  it('releases the downloaded file only after size, age format and SHA-256 agree', async () => {
    const output = join(work, 'download.tar.age')
    const retrieve = () => retrieveRecoveryPoint({ key, path: output, bytes: sealed.length, sha256, s3 })
    s3.mockImplementationOnce(async (_operation, args) => {
      expect(args).toContain(`bytes=0-${sealed.length}`)
      await writeFile(args.at(-1), Buffer.from(sealed).fill(1, sealed.length - 1))
    })
    await expect(retrieve()).rejects.toThrow('R2_READBACK_INTEGRITY_MISMATCH')
    await expect(readFile(output + '.partial')).rejects.toMatchObject({ code: 'ENOENT' })
    await expect(readFile(output)).rejects.toMatchObject({ code: 'ENOENT' })
    s3.mockImplementationOnce(async (_operation, args) => { await writeFile(args.at(-1), sealed) })
    await retrieve()
    expect(await readFile(output)).toEqual(sealed)
  })
})
