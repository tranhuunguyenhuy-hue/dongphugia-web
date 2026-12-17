import { spawnSync } from 'node:child_process'
import { existsSync, readFileSync } from 'node:fs'

const worker = 'apps/environment-worker'
const cli = `${worker}/node_modules/wrangler/bin/wrangler.js`
const packageFile = `${worker}/node_modules/wrangler/package.json`
const lock = JSON.parse(readFileSync(`${worker}/package-lock.json`, 'utf8'))
const installedVersion = existsSync(packageFile) && JSON.parse(readFileSync(packageFile, 'utf8')).version

if (!existsSync(cli) || installedVersion !== lock.packages['node_modules/wrangler'].version) {
  const install = spawnSync('npm', ['ci', '--prefix', worker], { stdio: 'inherit', shell: process.platform === 'win32' })
  if (install.error) throw install.error
  if (install.status !== 0) process.exit(install.status ?? 1)
}
