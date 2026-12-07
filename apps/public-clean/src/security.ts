// Fail-closed public surface: GET/HEAD only, noindex on every response, no cookies, no private routes.
import { BUILD_SHA } from './generated/build'

export const NOINDEX = 'noindex, nofollow, noarchive'

export function secure(res: Response, extra: Record<string, string> = {}, noindex = true): Response {
  const h = new Headers(res.headers)
  if (noindex) h.set('X-Robots-Tag', NOINDEX)
  else h.delete('X-Robots-Tag')
  h.set('X-DPG-Source-SHA', BUILD_SHA)
  h.set('X-Content-Type-Options', 'nosniff')
  h.set('Referrer-Policy', 'strict-origin-when-cross-origin')
  h.set('X-Frame-Options', 'SAMEORIGIN')
  h.set('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=()')
  h.delete('Set-Cookie')
  for (const [k, v] of Object.entries(extra)) h.set(k, v)
  return new Response(res.body, { status: res.status, statusText: res.statusText, headers: h })
}

export const ROBOTS_TXT = 'User-agent: *\nDisallow: /\n'
