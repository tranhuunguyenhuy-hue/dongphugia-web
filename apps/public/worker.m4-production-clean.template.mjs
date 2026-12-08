import { createProductionAdminWorker, CLEAN_PUBLIC_ENV_KEYS } from './m4-production-dispatch.mjs'

// Production entry for the Clean Public renderer (#670 cutover; release flag public_renderer=clean). Same dispatch as the legacy entry (Admin surfaces,
// upload, legacy /admin redirect, Admin cookie stripping, whitelisted Public environment); only the Public handler differs: the vendored Clean Public
// bundle, loaded lazily on the first Public request, with DATA_SOURCE=production added to the whitelist and the exact build SHA stamped on every
// Public response (the release lane identifies the live version by x-dpg-source-sha).
function lazyWorker(load) {
  let loading = null
  return {
    async fetch(request, environment, context) {
      loading ??= load().then((module) => module.default, (error) => { loading = null; throw error })
      return (await loading).fetch(request, environment, context)
    },
  }
}
const publicWorker = lazyWorker(() => import('./public.js'))

export default createProductionAdminWorker({ publicWorker, sourceSha: '__M4_BUILD_SOURCE_SHA__', publicEnvKeys: CLEAN_PUBLIC_ENV_KEYS, stampPublicSourceSha: true, enforceCleanHosts: true })
