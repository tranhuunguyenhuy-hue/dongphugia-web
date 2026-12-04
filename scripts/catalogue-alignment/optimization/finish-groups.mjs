// D16: only exact colour siblings with corroborating signals. A legacy
// configuration, seat-type or size group must stay a separate Card.
const codeParts = (brand, code) => {
  const expression = brand === 'TOTO' ? /^(.*)#(BN|PN|BBR|BFG|PFG|PBR|MBL|XW|W|NW1|SS)$/u
    : brand === 'INAX' ? /^(.*)\/(BW1|SG9|BKG)$/u : null
  return expression?.exec(code)
}
const hash = /^[a-f0-9]{64}$/
const identity = ({ brand, market, code }) => `${brand}|${market}|${code}`
const byKey = (a, b) => a < b ? -1 : a > b ? 1 : 0

export function assessFinishGroup(options) {
  if (options.length < 2) return { state: 'held', reason: 'too_few_options' }
  const first = options[0]
  if (!['TOTO', 'INAX'].includes(first.brand) || first.market !== 'VN' || !['item', 'set'].includes(first.kind)
      || !/^T(?:0[1-9])(?:\.\d{2})?$/u.test(first.type48 ?? '')) return { state: 'held', reason: 'out_of_scope' }
  if (options.some((o) => o.brand !== first.brand || o.market !== first.market || o.kind !== first.kind || o.type48 !== first.type48
      || o.lifecycle !== 'current' || !['held', 'active'].includes(o.status) || o.exact_link !== true || o.identity_conflict !== false)) {
    return { state: 'held', reason: 'identity_type_or_lifecycle' }
  }
  const parts = options.map((o) => codeParts(o.brand, o.code))
  if (parts.some((p) => !p) || new Set(parts.map((p) => p[1])).size !== 1
      || new Set(parts.map((p) => p[2])).size !== options.length) return { state: 'held', reason: 'ambiguous_exact_finish' }
  if (options.some((o) => o.legacy_variant_type && o.legacy_variant_type !== 'color')) return { state: 'held', reason: 'separate_configuration' }
  const official = hash.test(first.official_group_digest ?? '') &&
    options.every((o) => o.official_group_digest === first.official_group_digest)
  const legacy = Boolean(first.legacy_variant_group && first.normalized_model_title && first.structure_digest) &&
    options.every((o) => o.legacy_variant_type === 'color' && o.legacy_variant_group === first.legacy_variant_group
      && o.normalized_model_title === first.normalized_model_title && o.structure_digest === first.structure_digest)
  if (!official && !legacy) return { state: 'held', reason: 'insufficient_corroboration' }
  if (options.some((o) => !o.product_key || !o.exact_image || !o.has_commercial_action || !o.finish_label)) {
    return { state: 'held', reason: 'option_display_or_commerce' }
  }
  const canonical = [...options].sort((a, b) =>
    Number(b.card_public === true) - Number(a.card_public === true) ||
    byKey(a.product_key, b.product_key) || byKey(identity(a), identity(b)))[0]
  const moving = options.filter((o) => o.product_key !== canonical.product_key)
  const result = {
    origin: official ? 'official' : 'DPG-derived', confidence: 'high',
    reason: official ? 'official finish evidence plus corroborating exact SKU keys' : 'legacy colour family, shared exact base, normalized model title and matching structure',
    canonical: canonical.product_key,
    options: options.map(identity).sort(),
  }
  if (!moving.length) return { ...result, state: 'already_grouped' }
  if (moving.some((o) => o.route_qa?.canonical !== canonical.product_key || o.route_qa?.exact_code !== o.code
      || !hash.test(o.route_qa?.evidence_sha256 ?? '') || o.source_card_option_count !== 1)) {
    return { ...result, state: 'held', reason: 'route_or_source_card_unverified' }
  }
  return { ...result, state: 'candidate', moving: moving.map((o) => ({ code: o.code, from: o.product_key })) }
}
