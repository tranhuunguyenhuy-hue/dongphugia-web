import { z } from 'zod'
import { testRef } from './catalogue.mjs'

const quoteCodes = ['BBR', 'BFG', 'BN', 'PBR', 'PFG', 'PN'].map(suffix => 'TLG01309BB#' + suffix)
const buyCodes = ['TLG03308BB', 'TLG03308BB#MBL']
const price = z.number().int().positive().nullable()
const option = z.object({
  product: z.enum(['704', '716']),
  sku: z.enum([...quoteCodes, ...buyCodes]),
  brand: z.literal('TOTO'),
  market: z.literal('VN'),
  name: z.string().trim().min(1).max(400),
  type: z.literal('T04.01'),
  finish: z.string().trim().min(1).max(200).nullable(),
  price,
  old: price,
  buy: z.boolean(),
  quote: z.literal(true),
  media: z.string().max(500).regex(/^https:\/\/(?:dpg-products|dpg-media-staging)\.b-cdn\.net\/[a-z0-9/_\-.]+$/i),
  image_state: z.enum(['live_cdn', 'delivered']),
  aliases: z.tuple([z.string()]),
}).strict()

const receipt = z.object({
  ref: z.literal(testRef),
  role: z.literal('postgres'),
  readOnly: z.literal('on'),
  capturedAt: z.string().datetime(),
  heldHits: z.literal(0),
  options: z.array(option).length(8),
}).strict()

export function readTestSample(json) {
  const sample = receipt.parse(JSON.parse(json))
  const { options, capturedAt } = sample
  const quoteRows = options.filter(row => quoteCodes.includes(row.sku))
  if (Date.parse(capturedAt) > Date.now() || new Set(options.map(row => row.sku)).size !== 8 ||
      options.some(row => {
        const buyable = buyCodes.includes(row.sku)
        return row.product !== (buyable ? '716' : '704') || row.aliases[0] !== row.sku ||
          row.buy !== buyable || (row.price !== null) !== buyable || (!buyable && row.old !== null) ||
          (row.finish === null) !== (row.sku === 'TLG03308BB')
      }) || new Set(quoteRows.map(row => row.media)).size !== 1) {
    throw new Error('Invalid or ambiguous CA TEST sample')
  }
  return {
    capturedAt,
    options: options.map(({ image_state, ...row }) => ({
      ...row, imageState: image_state, generic: quoteCodes.includes(row.sku), provenance: 'test-snapshot',
    })),
  }
}
