import { cloudflare } from '@cloudflare/vite-plugin'
import { fileURLToPath } from 'node:url'
import { defineConfig, type Plugin } from 'vite'
import vinext from 'vinext'

const sourceCommit = process.env.BUILD_SOURCE_SHA?.trim()
const catalogueCheckpoint = process.env.PUBLIC_CATALOGUE_CHECKPOINT?.trim() || null
if (catalogueCheckpoint && !/^[0-9a-f]{40}$/.test(catalogueCheckpoint)) throw new Error('PUBLIC_CATALOGUE_CHECKPOINT_INVALID')

if (!sourceCommit || !/^[0-9a-f]{40}$/.test(sourceCommit)) {
  throw new Error('PUBLIC_WORKER_SOURCE_SHA_REQUIRED')
}

// React is CommonJS. Load its exports directly in vinext navigation so Rolldown
// does not generate a variable ESM interop wrapper for this React object. The
// two interop modes otherwise cascade into different SSR chunk hashes.
function stableNavigationReactImport(): Plugin {
  return {
    name: 'dpg:stable-navigation-react-import',
    enforce: 'pre',
    transform(code, id) {
      if (!id.replaceAll('\\', '/').includes('/vinext/dist/shims/navigation.js')) return
      const source = 'import * as React$1 from "react";'
      if (!code.includes(source)) throw new Error('VINEXT_NAVIGATION_REACT_IMPORT_CHANGED')
      return code.replace(source, 'const React$1 = require("react");')
    },
  }
}

const publicDesignV1 = process.env.APP_ENV === 'staging'

function stagingGallery(): Plugin {
  const legacy = fileURLToPath(new URL('../../src/components/product/product-image-gallery.tsx', import.meta.url))
  const approved = fileURLToPath(new URL('./src/design-v1/product-image-gallery.tsx', import.meta.url))
  return {
    name: 'dpg:staging-approved-product-gallery',
    enforce: 'pre',
    transform(_source, id) {
      if (id.split('?', 1)[0] !== legacy) return
      return `'use client'; export { ProductImageGallery } from ${JSON.stringify(approved)};`
    },
  }
}

export default defineConfig({
  resolve: {
    // RSC discovers client references before tree-shaking. Point these
    // fallback imports at the Staging entrypoints in every Vite phase.
    alias: publicDesignV1 ? [
      { find: '../src/design-v1/legacy-layout', replacement: fileURLToPath(new URL('./src/design-v1/layout.tsx', import.meta.url)) },
      { find: '../src/design-v1/legacy-home', replacement: fileURLToPath(new URL('./src/design-v1/home.tsx', import.meta.url)) },
    ] : [],
  },
  publicDir: '../../public',
  define: {
    __DPG_BUILD_SOURCE_SHA__: JSON.stringify(sourceCommit),
    __DPG_PUBLIC_DESIGN_V1__: publicDesignV1,
    __DPG_PUBLIC_CATALOGUE_CHECKPOINT__: JSON.stringify(catalogueCheckpoint),
  },
  plugins: [
    publicDesignV1 && stagingGallery(),
    stableNavigationReactImport(),
    vinext(),
    cloudflare({
      viteEnvironment: {
        name: 'rsc',
        childEnvironments: ['ssr'],
      },
    }),
  ],
})
