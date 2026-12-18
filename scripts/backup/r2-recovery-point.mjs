import { execFile } from 'node:child_process'
import { createHash } from 'node:crypto'
import { createReadStream } from 'node:fs'
import { open, rename, rm, stat } from 'node:fs/promises'
import { promisify } from 'node:util'
import { isMain, writeOutputs } from '../release/lib.mjs'

const exec = promisify(execFile)
const account = 'd54f3402b9d112ab64d6135e0e3f1fb1'
const bucket = 'dongphugia-backup'
const endpoint = `https://${account}.r2.cloudflarestorage.com`
const bucketPath = `/r2/buckets/${bucket}`
const limit = 8_000_000_000
const objectMetadataLimit = 8_192 // R2 platform limit per object
const maxObjectBytes = 1_000_000_000 // single PUT; larger recovery points need a reviewed budget
const retention = { monthly: 35, 'pre-change': 35, test: 14 }
const keyPattern = /^r03\/(monthly|pre-change|test)\/[1-9][0-9]{0,19}\.tar\.age$/
const digestPattern = /^[a-f0-9]{64}$/
const ageHeader = Buffer.from('age-encryption.org/v1\n')

function requireContract(condition, reason) {
  if (!condition) throw new Error(reason)
}

function checkedKey(key) {
  requireContract(keyPattern.test(key), 'R2_INVALID_RECOVERY_KEY')
  return key
}

function validBytes(bytes) {
  return Number.isSafeInteger(bytes) && bytes > ageHeader.length && bytes <= maxObjectBytes
}

async function inspectArchive(path) {
  const info = await stat(path)
  requireContract(info.isFile() && validBytes(info.size), 'R2_ARCHIVE_SIZE_INVALID')
  const file = await open(path, 'r')
  try {
    const header = Buffer.alloc(ageHeader.length)
    await file.read(header, 0, header.length, 0)
    requireContract(header.equals(ageHeader), 'R2_ARCHIVE_NOT_AGE')
  } finally {
    await file.close()
  }
  const hasher = createHash('sha256')
  for await (const chunk of createReadStream(path)) hasher.update(chunk)
  return { bytes: info.size, sha256: hasher.digest('hex') }
}

async function checkAccount(request) {
  for (const jurisdiction of ['default', 'eu', 'us', 'fedramp']) {
    const inventory = await request('/r2/buckets', jurisdiction)
    // FedRAMP is separately provisioned. The activation variable attests it is absent;
    // the generic permission error is accepted only for this jurisdiction.
    if (jurisdiction === 'fedramp' && inventory === null) continue
    const expected = jurisdiction === 'default' ? 1 : 0
    const { result, result_info: page } = inventory
    requireContract(page?.total_count === expected && !page.cursor && page.is_truncated !== true &&
      result?.buckets?.length === expected &&
      (expected === 0 || result.buckets[0]?.name === bucket), 'R2_ACCOUNT_INVENTORY_UNVERIFIED')
  }
  const [settings, managed, custom, lifecycle] = await Promise.all([
    request(bucketPath), request(bucketPath + '/domains/managed'),
    request(bucketPath + '/domains/custom'), request(bucketPath + '/lifecycle'),
  ])
  requireContract(settings.result?.name === bucket && settings.result.storage_class === 'Standard' &&
    settings.result.jurisdiction === 'default' && settings.result.location === 'APAC' && managed.result?.enabled === false &&
    Array.isArray(custom.result?.domains) && !custom.result.domains.length, 'R2_BUCKET_CONTRACT_INVALID')
  const rules = lifecycle.result?.rules
  const expiry = rules?.filter(rule => rule.enabled && rule.deleteObjectsTransition)
  requireContract(expiry?.length === Object.keys(retention).length &&
    rules.every(rule => !rule.enabled || !rule.storageClassTransitions?.length) &&
    Object.entries(retention).every(([type, days]) => expiry.some(rule =>
      rule.conditions?.prefix === `r03/${type}/` && rule.deleteObjectsTransition.condition?.type === 'Age' &&
      rule.deleteObjectsTransition.condition.maxAge === days * 86400)), 'R2_LIFECYCLE_UNVERIFIED')
}

export async function publishRecoveryPoint({ key, path, request, s3, exclusive }) {
  checkedKey(key)
  requireContract(exclusive, 'R2_EXCLUSIVE_ACCOUNT_UNVERIFIED')
  const archive = await inspectArchive(path)
  await checkAccount(request)
  const bucketArgs = ['--bucket', bucket, '--no-paginate']
  const pending = await s3('list-multipart-uploads', bucketArgs)
  requireContract(pending.IsTruncated === false &&
    (pending.Uploads === undefined || (Array.isArray(pending.Uploads) && !pending.Uploads.length)), 'R2_MULTIPART_USAGE_UNVERIFIED')
  const objects = await s3('list-objects-v2', bucketArgs)
  const entries = objects.Contents ?? []
  requireContract(objects.IsTruncated === false && Array.isArray(entries) &&
    entries.length === objects.KeyCount &&
    entries.every(entry => typeof entry.Key === 'string' && entry.StorageClass === 'STANDARD' &&
      Number.isSafeInteger(entry.Size) && entry.Size >= 0), 'R2_OBJECT_USAGE_UNVERIFIED')
  requireContract(!entries.some(entry => entry.Key === key), 'R2_RECOVERY_POINT_EXISTS')
  const used = entries.reduce((total, entry) => total + entry.Size + objectMetadataLimit, 0)
  const projected = used + archive.bytes + objectMetadataLimit
  requireContract(Number.isSafeInteger(projected) && projected <= limit, 'R2_ACCOUNT_CAP_EXCEEDED')
  await s3('put-object', ['--bucket', bucket, '--key', key, '--body', path, '--if-none-match', '*',
    '--storage-class', 'STANDARD', '--content-type', 'application/octet-stream'])
  return { ...archive, used, projected }
}

export async function retrieveRecoveryPoint({ key, path, bytes, sha256, s3 }) {
  checkedKey(key)
  requireContract(validBytes(bytes) && digestPattern.test(sha256), 'R2_EXPECTED_INTEGRITY_INVALID')
  const partial = path + '.partial'
  try {
    await s3('get-object', ['--bucket', bucket, '--key', key, '--range', `bytes=0-${bytes}`, partial])
    const archive = await inspectArchive(partial)
    requireContract(archive.bytes === bytes && archive.sha256 === sha256, 'R2_READBACK_INTEGRITY_MISMATCH')
    await rename(partial, path)
  } finally {
    await rm(partial, { force: true })
  }
}

function cloudflareMetadata(token) {
  requireContract(token, 'R2_METADATA_CREDENTIAL_MISSING')
  return async (path, jurisdiction = 'default') => {
    let response, envelope
    try {
      response = await fetch(`https://api.cloudflare.com/client/v4/accounts/${account}${path}`, {
        headers: { authorization: `Bearer ${token}`, 'cf-r2-jurisdiction': jurisdiction },
        redirect: 'error',
        signal: AbortSignal.timeout(15_000),
      })
      envelope = await response.json()
    } catch {
      throw new Error('R2_METADATA_REQUEST_FAILED')
    }
    if (jurisdiction === 'fedramp' && response.status === 403 &&
        envelope.errors?.length === 1 && envelope.errors[0]?.code === 10003) return null
    requireContract(response.ok && envelope.success === true, 'R2_METADATA_REQUEST_DENIED')
    return envelope
  }
}

function s3Client(env) {
  const { BACKUP_R2_ACCESS_KEY_ID, BACKUP_R2_SECRET_ACCESS_KEY, BACKUP_R2_SESSION_TOKEN } = env
  requireContract(BACKUP_R2_ACCESS_KEY_ID && BACKUP_R2_SECRET_ACCESS_KEY, 'R2_OBJECT_CREDENTIAL_MISSING')
  const childEnv = {
    PATH: env.PATH,
    HTTPS_PROXY: env.HTTPS_PROXY,
    HTTP_PROXY: env.HTTP_PROXY,
    NO_PROXY: env.NO_PROXY,
    AWS_CA_BUNDLE: env.AWS_CA_BUNDLE,
    AWS_ACCESS_KEY_ID: BACKUP_R2_ACCESS_KEY_ID,
    AWS_SECRET_ACCESS_KEY: BACKUP_R2_SECRET_ACCESS_KEY,
    AWS_SESSION_TOKEN: BACKUP_R2_SESSION_TOKEN ?? '',
    AWS_SECURITY_TOKEN: '',
    AWS_CONFIG_FILE: '/dev/null',
    AWS_SHARED_CREDENTIALS_FILE: '/dev/null',
    AWS_MAX_ATTEMPTS: '1',
    AWS_EC2_METADATA_DISABLED: 'true',
    AWS_REQUEST_CHECKSUM_CALCULATION: 'WHEN_REQUIRED',
    AWS_RESPONSE_CHECKSUM_VALIDATION: 'WHEN_REQUIRED',
  }
  return async (operation, args) => {
    try {
      const { stdout } = await exec('aws', ['--no-cli-pager', '--region', 'auto', '--endpoint-url', endpoint,
        '--output', 'json', 's3api', operation, ...args], { env: childEnv, timeout: 300_000, maxBuffer: 4 * 1024 * 1024 })
      return stdout.trim() ? JSON.parse(stdout) : {}
    } catch {
      // Never include AWS stderr. It can contain server-supplied object metadata.
      throw new Error('R2_S3_' + operation.replaceAll('-', '_').toUpperCase() + '_FAILED')
    }
  }
}

if (isMain(import.meta.url)) {
  try {
    const [operation, key, path, bytes, sha256] = process.argv.slice(2)
    if (operation === 'check-metadata') {
      await checkAccount(cloudflareMetadata(process.env.BACKUP_R2_METADATA_TOKEN))
      console.log('R2_TEST status=PASS check=metadata_read')
    } else if (operation === 'check-access') {
      await s3Client(process.env)('list-objects-v2', ['--bucket', bucket, '--max-keys', '1', '--no-paginate'])
      console.log('R2_TEST status=PASS check=bucket_list')
    } else if (operation === 'publish') {
      const point = await publishRecoveryPoint({ key, path, s3: s3Client(process.env),
        request: cloudflareMetadata(process.env.BACKUP_R2_METADATA_TOKEN),
        exclusive: process.env.BACKUP_R2_ACCOUNT_EXCLUSIVE === 'true',
      })
      writeOutputs({ key, sha256: point.sha256, bytes: point.bytes })
      console.log(`R2_BACKUP status=PASS key=${key} sha256=${point.sha256} bytes=${point.bytes} used_bytes_upper_bound=${point.used} projected_bytes_upper_bound=${point.projected}`)
    } else if (operation === 'retrieve') {
      await retrieveRecoveryPoint({ key, path, bytes: Number(bytes), sha256, s3: s3Client(process.env) })
      console.log(`R2_READBACK status=PASS key=${key} sha256=${sha256} bytes=${bytes}`)
    } else throw new Error('R2_OPERATION_INVALID')
  } catch (error) {
    const code = /^R2_[A-Z_]+$/.test(error?.message) ? error.message : 'R2_UNKNOWN_FAILURE'
    console.error(`R2_RECOVERY_POINT status=FAIL reason=${code}`)
    process.exitCode = 1
  }
}
