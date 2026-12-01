// Workflow file QA (#535). GitHub refuses a workflow that is not valid YAML or breaks its structure, and then creates a failed run with no job
// instead of running it. PR #537 shipped such a file for the Production release lane and no check noticed. This lint parses every workflow and
// checks the structural rules that produce that failure. It does not replace GitHub's own validation of expressions.
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import yaml from 'js-yaml'

const isMap = (v) => v !== null && typeof v === 'object' && !Array.isArray(v)

/** Returns a list of problems for one workflow file's text (empty = OK). */
export function lintWorkflow(name, text) {
  let doc
  try { doc = yaml.load(text) } catch (e) { return [`${name}: YAML ${String(e.message).split('\n')[0]}`] }
  const out = []
  const bad = (m) => out.push(`${name}: ${m}`)
  if (!isMap(doc)) return [`${name}: top level is not a mapping`]
  if (!isMap(doc.on) && typeof doc.on !== 'string' && !Array.isArray(doc.on)) bad('missing or invalid `on`')
  if (!isMap(doc.jobs) || Object.keys(doc.jobs).length === 0) { bad('missing or empty `jobs`'); return out }
  for (const [jobId, job] of Object.entries(doc.jobs)) {
    if (!isMap(job)) { bad(`job ${jobId} is not a mapping`); continue }
    const calls = job.uses !== undefined
    if (calls === (job['runs-on'] !== undefined)) bad(`job ${jobId} needs exactly one of \`runs-on\` and \`uses\``)
    for (const need of [].concat(job.needs ?? [])) if (!(need in doc.jobs)) bad(`job ${jobId} needs unknown job ${need}`)
    if (job.if !== undefined && !['string', 'boolean'].includes(typeof job.if)) bad(`job ${jobId} \`if\` is not a string`)
    if (job.env !== undefined && !isMap(job.env)) bad(`job ${jobId} \`env\` is not a mapping`)
    if (calls) continue
    if (!Array.isArray(job.steps) || job.steps.length === 0) { bad(`job ${jobId} has no steps`); continue }
    const ids = new Set()
    job.steps.forEach((step, i) => {
      const where = `job ${jobId} step ${i + 1}`
      if (!isMap(step)) return bad(`${where} is not a mapping`)
      const hasUses = step.uses !== undefined
      const hasRun = step.run !== undefined
      if (hasUses === hasRun) bad(`${where} needs exactly one of \`uses\` and \`run\``)
      if (step.with !== undefined && !hasUses) bad(`${where} has \`with\` without \`uses\``)
      if (step.with !== undefined && !isMap(step.with)) bad(`${where} \`with\` is not a mapping`)
      if (step.env !== undefined && !isMap(step.env)) bad(`${where} \`env\` is not a mapping`)
      if ((step.shell !== undefined || step['working-directory'] !== undefined) && !hasRun) bad(`${where} has shell/working-directory without \`run\``)
      if (step.id !== undefined) { if (ids.has(step.id)) bad(`${where} duplicates id ${step.id}`); ids.add(step.id) }
    })
  }
  return out
}

export function lintAll(root = '.') {
  const dir = join(root, '.github/workflows')
  return readdirSync(dir).filter((f) => f.endsWith('.yml') || f.endsWith('.yaml')).sort().flatMap((f) => lintWorkflow(f, readFileSync(join(dir, f), 'utf8')))
}
