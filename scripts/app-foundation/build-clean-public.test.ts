import { cp, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import os from 'node:os'
import path from 'node:path'

import { afterEach, describe, expect, it } from 'vitest'

import { CLEAN_PUBLIC_ROOT, verifyCleanPublicProvenance } from './build-clean-public.mts'

const repositoryRoot = path.resolve(__dirname, '../..')
const temporary: string[] = []

async function copyOfVendoredTree() {
  const root = await mkdtemp(path.join(os.tmpdir(), 'dpg-clean-public-'))
  temporary.push(root)
  await cp(path.join(repositoryRoot, CLEAN_PUBLIC_ROOT), path.join(root, CLEAN_PUBLIC_ROOT), { recursive: true })
  return root
}

afterEach(async () => {
  await Promise.all(temporary.splice(0).map((directory) => rm(directory, { recursive: true, force: true })))
})

describe('vendored Clean Public provenance', () => {
  it('matches the recorded upstream commit digests', async () => {
    const provenance = await verifyCleanPublicProvenance(repositoryRoot)
    expect(provenance.commit).toMatch(/^[0-9a-f]{40}$/)
    expect(provenance.fileCount).toBeGreaterThan(200)
  })

  it('refuses an edited vendored file', async () => {
    const root = await copyOfVendoredTree()
    const file = path.join(root, CLEAN_PUBLIC_ROOT, 'src/worker.ts')
    await writeFile(file, `${await readFile(file, 'utf8')}\n// tamper\n`)
    await expect(verifyCleanPublicProvenance(root)).rejects.toThrow('CLEAN_PUBLIC_FILE_DIGEST_MISMATCH')
  })

  it('refuses an added source file', async () => {
    const root = await copyOfVendoredTree()
    await writeFile(path.join(root, CLEAN_PUBLIC_ROOT, 'src/extra.ts'), 'export {}\n')
    await expect(verifyCleanPublicProvenance(root)).rejects.toThrow('CLEAN_PUBLIC_FILE_SET_MISMATCH')
  })

  it('refuses a removed source file', async () => {
    const root = await copyOfVendoredTree()
    await rm(path.join(root, CLEAN_PUBLIC_ROOT, 'src/routes.ts'))
    await expect(verifyCleanPublicProvenance(root)).rejects.toThrow('CLEAN_PUBLIC_FILE_SET_MISMATCH')
  })

  it('has no secrets, local bindings or admin/commerce code paths in the vendored sources', async () => {
    const { files } = JSON.parse(await readFile(path.join(repositoryRoot, CLEAN_PUBLIC_ROOT, 'PROVENANCE.json'), 'utf8')) as { files: Record<string, string> }
    for (const file of Object.keys(files).filter((name) => /^src\/.*\.(?:ts|json)$/.test(name))) {
      const text = await readFile(path.join(repositoryRoot, CLEAN_PUBLIC_ROOT, file), 'utf8')
      expect(text, file).not.toMatch(/service_role|postgres(?:ql)?:\/\/[^\s'"`]+:[^\s'"`@]+@|BEGIN (?:RSA |EC )?PRIVATE KEY|ORDER_INTAKE_DB|HYPERDRIVE_ADMIN/)
    }
  })
})
