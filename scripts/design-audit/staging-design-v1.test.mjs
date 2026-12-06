import { describe, expect, it } from 'vitest'
import { load } from 'cheerio'
import { approvedReferences, audit, DESIGN } from './staging-design-v1.mjs'
import { compilePublicShell } from './compile-v1-shell.mjs'

const designRoot = process.env.DPG_APPROVED_DESIGN_CHECKOUT
const withReference = designRoot ? describe : describe.skip

withReference('pinned Staging Design System source', () => {
  it('verifies the exact eleven screen blobs and their literal local asset closure', () => {
    const references = approvedReferences(designRoot)
    expect(references).toHaveLength(11)
    expect(references.flatMap(reference => reference.missing)).toEqual([])
    expect(new Set(references.map(reference => reference.blob)).size).toBe(11)
  })

  it('extracts the approved shared visual fragments without copying the fixture application scripts', () => {
    const { manifest, parts, assets, shellBase } = compilePublicShell(designRoot)
    expect(manifest.design).toBe(DESIGN)
    expect(manifest.stylesheets.every(url => url.startsWith('/_design-v1/'))).toBe(true)
    expect(shellBase).toContain('.review-header')
    expect([...assets.keys()].some(path => path.endsWith('/GentiumPlus-Regular.woff2'))).toBe(true)
    expect([...assets.keys()].some(path => path.endsWith('/Lato-Regular.ttf'))).toBe(true)
    expect([...assets.keys()].some(path => path.endsWith('.js'))).toBe(false)
    const $ = load(Object.values(parts).join(''), null, false)
    expect($('script, iframe').length).toBe(0)
    expect($('#review-header').length).toBe(1)
    expect($('#review-header button[data-search]').length).toBe(2)
    expect($('#hp-closing picture').length).toBe(1)
    expect($('#cx-mini').length).toBe(1)
    expect($('#layer').length).toBe(1)
    expect($('#review-header a[href="/"]').length).toBe(1)
    expect($('#hp-closing a[href^="/danh-muc?type="]').length).toBe(10)
    expect($('#hp-closing a[href="/thuong-hieu?brand=INAX"]').length).toBe(1)
    expect(manifest.unboundLinks).toEqual(['../order-tracking/index.html', '../quotation/index.html'])
  })

  it('reports the existing Public and Admin routes without claiming a visual pass', () => {
    const result = audit(process.cwd(), designRoot)
    expect(result.public.entries).toContain('apps/public/app/danh-muc/page.tsx')
    expect(result.public.entries).toContain('apps/public/app/gio-hang/page.tsx')
    expect(result.admin.entries).toContain('apps/admin-spa/src/main.tsx')
    expect(result.status).not.toBe('PASS')
  })
})
