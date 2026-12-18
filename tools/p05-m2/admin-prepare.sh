#!/usr/bin/env bash
set -euo pipefail
repo=$(cd "$(dirname "$0")/../.." && pwd)
design=${P05_DESIGN_DIR:-"$repo/../dongphugia-design"}
work=$(mktemp -d /tmp/dpg-p05-admin.XXXXXX)
pin=f47f8fee9f12f2130e3d264e192c3d3b8310e108
accepted=a1db4ad6eb7a0ac0a8cec1d3894bd5fd6a1a8b96
runtime="$work/docs/project-04-1/s4/cl06/v1/runtime"

git -C "$design" archive "$pin" | tar -x -C "$work"
mkdir -p "$work/build/g02/fonts"
for name in Lato-Regular.ttf Lato-Medium.ttf Lato-Semibold.ttf Lato-Bold.ttf Lato-OFL.txt; do
  git -C "$design" show "$accepted:site/components/cl05-r02/fonts/$name" > "$work/build/g02/fonts/$name"
done
git -C "$design" show "$accepted:site/patterns/admin/index.html" > "$work/accepted-admin.html"
git -C "$design" show "$accepted:site/patterns/admin/admin-tokens-v1.css" > "$runtime/app/admin/generated-tokens.css"
(cd "$work" && node scripts/build-foundations-v1.mjs build/g02-foundations-v11 --color-v1.1 >&2)
cd "$runtime"
npm run generate >&2
cp "$repo/src/app/admin/layout.tsx" app/admin/web-layout.tsx
cp "$repo/supabase/functions/admin-api/permissions.ts" app/admin/permissions.ts
cp "$repo/tools/p05-m2/admin-workspace.jsx" app/admin/workspace.jsx
cp "$repo/tools/p05-m2/admin-operations.mjs" app/admin/operations.mjs
node --input-type=module - "$work/accepted-admin.html" <<'NODE'
import { readFileSync, writeFileSync } from 'node:fs'
const html = readFileSync(process.argv[2], 'utf8')
const styles = [...html.matchAll(/<style>([\s\S]*?)<\/style>/g)].map(match => match[1])
if (!styles.length) throw new Error('Accepted Admin CSS unavailable')
writeFileSync('app/admin/workspace.css', styles.join('\n') + '\n')
NODE
cat >app/admin/page.jsx <<'PAGE'
import React from 'react'
import WebAdminLayout from './web-layout'
import AdminWorkspace from './workspace'
import './workspace.css'
import './generated-tokens.css'

export const dynamic = 'force-dynamic'
export default function AdminPage() {
  return <WebAdminLayout><AdminWorkspace /></WebAdminLayout>
}
PAGE
sed -i 's/<body>/<body data-dpg-admin>/' app/layout.jsx
npm ci --ignore-scripts --no-audit --no-fund >&2
CLOUDFLARE_CF_FETCH_ENABLED=false CI=1 npm run build:worker >&2
printf '%s\n' "$runtime"
