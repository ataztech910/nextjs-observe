// "Pin to board": an evidence card from the chat becomes a block that keeps asking the same question. A card is an
// answer at one moment; the block is its live query. Findings about one trace (an N+1, a hot spot) have no live query
// and become a note that links to the trace.
import { z } from 'zod'
import type { NewBlock } from './spec.js'

// Only the fields a block is made of — the rest of a card (numbers of the moment) is not needed. Names are bounded as a
// block's names are, so a card that passes here makes a valid block.
const name = z.string().trim().min(1).max(200)
const traceId = z.string().regex(/^[0-9a-f]{32}$/)
export const pinnableCard = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('regression'), service: name, operation: name }),
  z.object({ kind: z.literal('wrong-data'), service: name, operation: name }),
  z.object({ kind: z.literal('errors'), service: name, operation: name }),
  z.object({ kind: z.literal('silent'), service: name }),
  z.object({ kind: z.literal('traces'), label: name }),
  z.object({ kind: z.literal('n-plus-one'), traceId, parent: name, operation: name, count: z.number(), totalMs: z.number() }),
  z.object({ kind: z.literal('hotspot'), traceId, operation: name, selfMs: z.number(), traceMs: z.number(), codeFile: name }),
])
export type PinnableCard = z.infer<typeof pinnableCard>

/** A block title from a long name: cut to the 200 characters a title may have. */
const title = (text: string) => (text.length > 200 ? `${text.slice(0, 199)}…` : text)

export function blockFromCard(card: PinnableCard): NewBlock {
  switch (card.kind) {
    case 'regression':
    case 'wrong-data':
      // A line per version comes with time series (stage 2); until then the comparison table of the operation.
      return { title: title(`${card.operation} · versions`), source: { kind: 'versions', service: card.service, operation: card.operation }, view: 'table' }
    case 'errors':
      return { title: title(`${card.operation} · errors`), source: { kind: 'errors', service: card.service, operation: card.operation, window: '24h', limit: 10 }, view: 'list' }
    case 'silent':
      return { title: 'Services', source: { kind: 'services' }, view: 'status' }
    case 'traces':
      return { title: card.label, source: { kind: 'traces', window: '24h', limit: 10 }, view: 'table' }
    case 'n-plus-one':
      return { title: title(`N+1 · ${card.operation}`), source: { kind: 'note', text: `${card.count} × ${card.operation} under ${card.parent} (${Math.round(card.totalMs)} ms) — /traces/${card.traceId}` }, view: 'text' }
    case 'hotspot':
      return { title: title(`Hot spot · ${card.operation}`), source: { kind: 'note', text: `${card.operation} took ${Math.round(card.selfMs)} of ${Math.round(card.traceMs)} ms in ${card.codeFile} — /traces/${card.traceId}` }, view: 'text' }
  }
}
