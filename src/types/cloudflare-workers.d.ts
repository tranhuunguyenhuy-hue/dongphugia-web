// The root typecheck follows the Public layout through the design-v1 dynamic
// imports into Worker-only runtime modules. The real types come from
// @cloudflare/workers-types in apps/public; this stub only satisfies the
// root program and is not part of any build output.
declare module 'cloudflare:workers' {
  export const env: Record<string, unknown>
}
