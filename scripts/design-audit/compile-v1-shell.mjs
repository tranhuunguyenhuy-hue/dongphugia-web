import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { load } from 'cheerio'
import { approvedReferences, cssAssets, cssImports, DESIGN, HANDOFF } from './staging-design-v1.mjs'

const source = (root, file) => execFileSync('git', ['-C', root, 'show', `${DESIGN}:${file}`], { maxBuffer: 16 * 1024 * 1024 })
const sha256 = bytes => createHash('sha256').update(bytes).digest('hex')
const publicAssetPrefix = '/_design-v1/'
const cleanText = text => text.replaceAll('\r\n', '\n').replace(/[\t ]+$/gm, '')

const existingPublicRoutes = new Map([
  ['home', '/'],
  ['articles', '/blog'],
  ['brand', '/thuong-hieu'],
  ['shopping-cart', '/gio-hang'],
  ['unified-listing-uh02-r02', '/danh-muc'],
])

function publicHref(referenceHref) {
  if (referenceHref.startsWith('#')) return referenceHref
  const match = /^\.\.\/([a-z0-9-]+)\/index\.html(?:\?([^#]*))?$/.exec(referenceHref)
  if (!match) throw new Error('UNEXPECTED_APPROVED_SHELL_LINK')
  const [, screen, search] = match
  const route = existingPublicRoutes.get(screen)
  if (!route) return null
  if (!search) return route
  const params = new URLSearchParams(search)
  if (params.size === 1) {
    const group = params.get('gn')
    if (screen === 'unified-listing-uh02-r02' && /^T(?:0[1-9]|10)$/.test(group ?? '')) {
      return route + '?' + new URLSearchParams({ type: group })
    }
    const brand = params.get('brand')
    if (screen === 'brand' && (brand === 'TOTO' || brand === 'INAX')) {
      return route + '?' + new URLSearchParams({ brand })
    }
  }
  throw new Error(`UNMAPPED_APPROVED_SHELL_QUERY:${screen}`)
}

function localPath(input, base) {
  if (!input || input.startsWith('data:') || input.startsWith('#')) return null
  if (/^[a-z][a-z\d+.-]*:|^\/\//i.test(input)) throw new Error(`Nonlocal shell visual asset in ${base}`)
  const name = input.split(/[?#]/, 1)[0]
  const result = name.startsWith('/') ? 'site' + name : path.posix.normalize(path.posix.join(path.posix.dirname(base), name))
  if (!result.startsWith('site/') || !/^[a-z\d_./-]+$/i.test(result)) throw new Error(`Unsupported visual asset in ${base}`)
  return result
}

export function compilePublicShell(designRoot) {
  const refs = approvedReferences(designRoot)
  const home = refs.find(ref => ref.name === 'home')
  const header = refs.find(ref => ref.name === 'header')
  const assets = new Map()

  function add(file) {
    if (assets.has(file)) return
    const original = source(designRoot, file)
    const bytes = file.endsWith('.txt') ? Buffer.from(cleanText(original.toString())) : original
    assets.set(file, bytes)
    if (file.endsWith('.css')) {
      for (const url of [...cssImports(bytes.toString()), ...cssAssets(bytes.toString())]) {
        const dependency = localPath(url, file)
        if (dependency) add(dependency)
      }
    }
  }

  const $home = load(source(designRoot, home.file).toString())
  const $header = load(source(designRoot, header.file).toString())
  const sharedStyles = new Set([
    'fonts.css', 'foundations.css', 'editorial-signature.css', 'selection-compact.css',
    'header.css', 'commerce.css', 'home-closing-v1.css', 'shell.css',
  ])
  const stylesheets = []
  $home('link[rel=stylesheet]').each((_, node) => {
    const file = localPath($home(node).attr('href'), home.file)
    if (!file || !sharedStyles.has(path.posix.basename(file))) return
    add(file)
    stylesheets.push(publicAssetPrefix + file.slice(5))
  })

  // Older design references keep the approved base Header rules inline,
  // even though the latest overrides are shared via header.css.
  const baseStyle = $header('style').first().text()
  if (!baseStyle.includes('.review-header')) throw new Error('APPROVED_HEADER_BASE_STYLE_MISSING')
  let shellBase = baseStyle
  for (const url of cssAssets(baseStyle)) {
    const file = localPath(url, header.file)
    if (!file) continue
    add(file)
    shellBase = shellBase.replaceAll(url, publicAssetPrefix + file.slice(5))
  }

  const parts = {}
  const unboundLinks = new Set()
  for (const [name, selector] of [
    ['header', '#review-header'], ['footer', '#hp-closing'], ['menuDialog', '#layer'], ['miniCart', '#cx-mini'],
    ['homeHero', '#hp-hero'], ['homeCategories', '[aria-labelledby="hp-category-title"]'], ['homeAssurance', '#hp-assurance'],
  ]) {
    const fragment = $home(selector)
    if (fragment.length !== 1) throw new Error(`APPROVED_SHELL_ANCHOR_MISSING:${name}`)
    if (fragment.find('script,style,iframe,object,embed').length) throw new Error(`EXECUTABLE_SHELL_FRAGMENT:${name}`)
    fragment.find('*').addBack().each((_, node) => {
      for (const [attr, value] of Object.entries(node.attribs ?? {})) {
        if (/^on/i.test(attr)) throw new Error(`EXECUTABLE_SHELL_ATTRIBUTE:${name}`)
        if (attr === 'href' && node.tagName === 'a') {
          const target = publicHref(value)
          if (target) $home(node).attr(attr, target)
          else unboundLinks.add(value)
        }
        if (attr !== 'src' && attr !== 'srcset') continue
        if (value.startsWith('data:image/')) continue
        if (name.startsWith('home') && value.startsWith('https://images.pexels.com/')) continue
        const rewritten = value.split(',').map(entry => {
          const [url, ...rest] = entry.trim().split(/\s+/)
          const file = localPath(url, home.file)
          if (!file) throw new Error(`INVALID_VISUAL_ASSET:${name}`)
          add(file)
          return [publicAssetPrefix + file.slice(5), ...rest].join(' ')
        })
        $home(node).attr(attr, rewritten.join(', '))
      }
    })
    if (name === 'header') {
      fragment.find('#hp-header-consult').attr('href', '/lien-he').removeAttr('aria-controls')
      fragment.find('#cx-cart-trigger').attr({ 'aria-controls': 'cx-mini', 'aria-haspopup': 'dialog' })
      fragment.find('[data-search],[data-menu]').attr('aria-controls', 'layer')
    }
    if (name === 'footer') {
      fragment.addClass('dpg-shared-footer')
      // Reuse the approved shape and bind only actions the site already supports.
      fragment.find('[data-hp-consult]').replaceWith('<a class="cf-nav-link" href="/lien-he">Liên hệ</a>')
      const intake = fragment.find('#cf-intake')
      const intakeLabel = intake.find('summary').html()
      intake.replaceWith(`<a class="hp-cta cf-primary" href="/lien-he">${intakeLabel}</a>`)
      fragment.find('a[href="../quotation/index.html"],a[href="../order-tracking/index.html"]').remove()
      fragment.find('.hp-legal span').last().remove()
      fragment.find('[data-hp-policy="2"]').replaceWith('<a class="cf-link" href="/van-chuyen-giao-nhan">Giao hàng</a>')
      fragment.find('[data-hp-policy="5"]').replaceWith('<a class="cf-link" href="/lien-he">Tư vấn</a>')
      fragment.find('[data-hp-policy]').remove()
    }
    parts[name] = $home.html(fragment)
  }

  const licences = [
    'site/components/cl05-r02/fonts/GentiumPlus-OFL.txt',
    'site/components/cl05-r02/fonts/Lato-OFL.txt',
  ]
  for (const file of licences) add(file)
  const pageStylesheets = {
    editorial: ['site/patterns/discovery-editorial/discovery-v1.css'],
    listing: [
      'site/patterns/unified-listing-uh02-r02/listing-v1-tokens.css',
      'site/patterns/shared-product-card/product-card-v1.css',
      'site/patterns/shared-product-card/product-card-polish-v1.css',
    ],
    home: [
      'site/patterns/home/home-reference.css',
      'site/patterns/unified-listing-uh02-r02/listing-v1-tokens.css',
      'site/patterns/shared-product-card/product-card-v1.css',
      'site/patterns/shared-product-card/product-card-polish-v1.css',
      'site/patterns/home/home-article-v1.css',
      'site/patterns/home/home-assurance-v1.css',
      'site/patterns/home/home-viewport-v1.css',
      'site/patterns/home/category-mini-listing-v1-12.css',
    ],
  }
  const homeCss = $home('style').map((_, style) => $home(style).text()).get().join('\n')
  assets.set(pageStylesheets.home[0], Buffer.from(homeCss))
  for (const url of [...cssAssets(homeCss), ...cssImports(homeCss)]) {
    if (url.startsWith('https://images.pexels.com/')) continue
    const dependency = localPath(url, home.file)
    if (dependency) add(dependency)
  }
  for (const sheets of Object.values(pageStylesheets)) for (const file of sheets) add(file)
  for (const name of ['listing', 'pdp']) {
    const reference = refs.find(ref => ref.name === name)
    const $ = load(source(designRoot, reference.file).toString())
    const inlineCss = $('style').map((_, style) => $(style).text()).get().join('\n')
    if (cssAssets(inlineCss).length || cssImports(inlineCss).length) throw new Error(`UNRESOLVED_INLINE_CSS:${name}`)
    const file = `site/${name}-reference.css`
    assets.set(file, Buffer.from(cleanText(inlineCss)))
    if (name === 'listing') pageStylesheets.listing.unshift(file)
    else pageStylesheets.pdp = [file, 'site/patterns/unified-listing-uh02-r02/listing-v1-tokens.css']
  }

  return {
    manifest: {
      design: DESIGN, handoff: HANDOFF, headerBlob: header.blob, homeBlob: home.blob,
      stylesheets, unboundLinks: [...unboundLinks].sort(),
      pageStylesheets: Object.fromEntries(Object.entries(pageStylesheets).map(([page, sheets]) =>
        [page, sheets.map(file => publicAssetPrefix + file.slice(5))])),
      baseSha256: sha256(shellBase),
      fragments: Object.fromEntries(Object.entries(parts).map(([key, html]) => [key, sha256(html)])),
      assets: [...assets].map(([file, bytes]) => ({ file, sha256: sha256(bytes) })),
    },
    parts, shellBase, assets,
  }
}

if (process.argv[1] && fileURLToPath(import.meta.url) === path.resolve(process.argv[1])) {
  const [designRoot, output] = process.argv.slice(2)
  if (!designRoot || !output) throw new Error('Usage: node scripts/design-audit/compile-v1-shell.mjs <design-checkout> <output-directory>')
  const { manifest, parts, shellBase, assets } = compilePublicShell(designRoot)
  mkdirSync(output, { recursive: true })
  for (const [file, bytes] of assets) {
    const target = path.join(output, '_design-v1', file.slice(5))
    mkdirSync(path.dirname(target), { recursive: true })
    writeFileSync(target, bytes)
  }
  // Store fragments as integration input rather than exposing a second site or publishing reference fixtures.
  writeFileSync(path.join(output, 'shell-fragments.json'), JSON.stringify(parts, null, 2) + '\n')
  writeFileSync(path.join(output, '_design-v1', 'shell-base.css'), shellBase)
  writeFileSync(path.join(output, 'source-manifest.json'), JSON.stringify(manifest, null, 2) + '\n')
}
