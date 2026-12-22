// A board is a spec: blocks that each keep a query (source), how to show it (view), where it sits (layout) and style
// tokens. The UI only draws the spec; chat and mouse only change it. docs/specs/boards.md is the design.
import { z } from 'zod'
import { COLUMNS, MAX_HEIGHT, MAX_ROW, type Layout } from './layout.js'
export { COLUMNS, type Layout } from './layout.js'

export const WINDOWS = { '15m': 15, '1h': 60, '6h': 360, '24h': 1440, '7d': 10_080, '14d': 20_160 } as const
export type WindowKey = keyof typeof WINDOWS
const windowKey = z.enum(Object.keys(WINDOWS) as [WindowKey, ...WindowKey[]])
export const windowMinutes = (window: WindowKey) => WINDOWS[window]

/** The width of one point of a chart over a window: about 60 points, whatever the window. */
export const SERIES_BUCKET_MS: Record<WindowKey, number> = { '15m': 15_000, '1h': 60_000, '6h': 300_000, '24h': 900_000, '7d': 3_600_000, '14d': 7_200_000 }

/** How often a block's data is asked for again: a short window changes fast, a week does not. */
export function refreshMs(window: WindowKey | undefined): number {
  if (window === undefined || window === '15m' || window === '1h') return 15_000
  if (window === '6h' || window === '24h') return 60_000
  return 300_000
}

const name = z.string().trim().min(1).max(200)
const service = name.optional()
const flowTarget = { sourceId: z.uuid(), workflowId: z.string().min(1).max(128), days: z.union([z.literal(1), z.literal(7), z.literal(30)]).default(7) }
const limit = z.number().int().min(1).max(50).default(10)

export const sourceSchema = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('flow'), ...flowTarget, metric: z.enum(['runs', 'failures', 'failureRate', 'p95']) }),
  z.strictObject({ kind: z.literal('flow-trend'), ...flowTarget, metric: z.enum(['runs', 'failures']) }),
  z.strictObject({ kind: z.literal('operation'), service, operation: name, window: windowKey, metric: z.enum(['p50', 'p95', 'p99', 'avg', 'count', 'errorRate']) }),
  z.strictObject({ kind: z.literal('operations'), service, window: windowKey, sort: z.enum(['p95', 'errorRate', 'count']).default('p95'), limit }),
  z.strictObject({ kind: z.literal('errors'), service, operation: name.optional(), window: windowKey, limit }),
  z.strictObject({ kind: z.literal('versions'), service, operation: name.optional() }),
  z.strictObject({ kind: z.literal('traces'), service, operation: name.optional(), hasError: z.boolean().optional(), minDurationMs: z.number().min(0).optional(), window: windowKey, traffic: z.enum(['real', 'checks']).optional(), limit }),
  z.strictObject({ kind: z.literal('checks'), names: z.array(name).max(50).optional() }),
  z.strictObject({ kind: z.literal('services') }),
  z.strictObject({ kind: z.literal('note'), text: z.string().trim().min(1).max(2000) }),
  // Product goals (src/collector/semantic-goals.ts): one goal's number, or the Conversions report of an application.
  z.strictObject({ kind: z.literal('goal'), goalId: z.string().regex(/^[0-9a-f]{16}$/), window: windowKey, metric: z.enum(['conversion', 'reaches', 'converted', 'visits']).default('conversion') }),
  z.strictObject({ kind: z.literal('goals'), app: name, window: windowKey }),
  // A funnel goal (kind "steps"): how many visits took each step, and the drop-off.
  z.strictObject({ kind: z.literal('funnel'), goalId: z.string().regex(/^[0-9a-f]{16}$/), window: windowKey }),
  // Over time: one operation (a line per version when asked), or a goal.
  z.strictObject({ kind: z.literal('series'), service, operation: name, window: windowKey, metric: z.enum(['p50', 'p95', 'count', 'errorRate']).default('p95'), byVersion: z.boolean().optional() }),
  z.strictObject({ kind: z.literal('trend'), goalId: z.string().regex(/^[0-9a-f]{16}$/), window: windowKey, metric: z.enum(['conversion', 'converted', 'visits']).default('conversion') }),
  // A goal next to the traces of its visits: cohorts by failures met, and conversion by version with p95 and failures.
  z.strictObject({ kind: z.literal('cohorts'), goalId: z.string().regex(/^[0-9a-f]{16}$/), window: windowKey }),
])
export type Source = z.infer<typeof sourceSchema>
export type SourceKind = Source['kind']

export function sourceRefreshMs(source: Source): number {
  if (source.kind === 'flow' || source.kind === 'flow-trend') return refreshMs(source.days === 1 ? '24h' : '7d')
  return refreshMs('window' in source ? source.window : undefined)
}

export const VIEWS = ['stat', 'table', 'list', 'status', 'text', 'funnel', 'line', 'bar'] as const
export type View = (typeof VIEWS)[number]

/** Which views can show which source; the first one is the default. */
export const SOURCE_VIEWS: Record<SourceKind, readonly View[]> = {
  flow: ['stat'],
  'flow-trend': ['line', 'bar'],
  operation: ['stat'],
  operations: ['table', 'list'],
  errors: ['list', 'table'],
  versions: ['table'],
  traces: ['table', 'list'],
  checks: ['status', 'table'],
  services: ['status', 'table'],
  note: ['text'],
  goal: ['stat'],
  goals: ['table'],
  funnel: ['funnel'],
  series: ['line', 'bar'],
  trend: ['line', 'bar'],
  cohorts: ['table'],
}

const SIZES = ['S', 'M', 'L', 'XL'] as const
export const ACCENTS = ['signal', 'blue', 'violet', 'amber', 'red', 'green'] as const

export const MAX_BLOCKS = 24

export const layoutSchema = z.strictObject({
  x: z.number().int().min(0).max(COLUMNS - 1),
  y: z.number().int().min(0).max(MAX_ROW),
  w: z.number().int().min(1).max(COLUMNS),
  h: z.number().int().min(1).max(MAX_HEIGHT),
}).refine((l) => l.x + l.w <= COLUMNS, { message: `a block must fit in ${COLUMNS} columns (x + w ≤ ${COLUMNS})` })

const styleSchema = z.strictObject({
  size: z.enum(SIZES).optional(),
  accent: z.enum(ACCENTS).optional(),
  emphasis: z.enum(['normal', 'highlight']).optional(),
})

export const blockSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9-]{1,40}$/),
  title: name,
  source: sourceSchema,
  view: z.enum(VIEWS),
  layout: layoutSchema,
  style: styleSchema.optional(),
}).superRefine((b, ctx) => {
  const views = SOURCE_VIEWS[b.source.kind]
  if (!views.includes(b.view)) ctx.addIssue({ code: 'custom', path: ['view'], message: `a ${b.source.kind} block is shown as ${views.join(' or ')}, not ${b.view}` })
})
export type Block = z.infer<typeof blockSchema>

export const themeSchema = z.strictObject({
  mode: z.enum(['auto', 'light', 'dark']),
  density: z.enum(['compact', 'comfortable']),
  scale: z.enum(SIZES),
})

export const boardSchema = z.strictObject({
  id: z.string().regex(/^[a-z0-9]{12}$/),
  title: name,
  description: z.string().trim().max(500).optional(),
  theme: themeSchema,
  blocks: z.array(blockSchema).max(MAX_BLOCKS),
  /** Bumped by every change; a write names the version it was made on, so two editors do not overwrite each other. */
  version: z.number().int().min(1),
  updatedAt: z.number(),
}).refine((b) => new Set(b.blocks.map((block) => block.id)).size === b.blocks.length, { message: 'block ids must be unique' })
export type Board = z.infer<typeof boardSchema>

/** A block as it is asked for: the store gives it an id, and a place when none is given. */
export const newBlockSchema = z.strictObject({
  title: name,
  source: sourceSchema,
  view: z.enum(VIEWS).optional(),
  layout: layoutSchema.optional(),
  style: styleSchema.optional(),
})
export type NewBlock = z.input<typeof newBlockSchema>

/** A view's size when the block is placed without one: numbers are small, lists and tables take half the width. */
export const DEFAULT_SIZE: Record<View, { w: number; h: number }> = {
  stat: { w: 3, h: 2 },
  table: { w: 6, h: 5 },
  list: { w: 6, h: 5 },
  status: { w: 6, h: 3 },
  text: { w: 4, h: 2 },
  funnel: { w: 6, h: 5 },
  line: { w: 6, h: 4 },
  bar: { w: 6, h: 4 },
}

/** First free place, left to right, top to bottom, for a block of this size. */
export function place(blocks: Pick<Block, 'layout'>[], size: { w: number; h: number }): Layout {
  const taken = (x: number, y: number) => blocks.some(({ layout: l }) => x < l.x + l.w && x + size.w > l.x && y < l.y + l.h && y + size.h > l.y)
  for (let y = 0; y <= MAX_ROW; y++) {
    for (let x = 0; x + size.w <= COLUMNS; x++) if (!taken(x, y)) return { x, y, ...size }
  }
  throw new BoardError(400, 'the board is full: no free place for a block of this size')
}

/** Turns a requested block into a stored one: validated, with an id, a view and a place. */
export function makeBlock(input: unknown, blocks: Block[], id: string): Block {
  const parsed = newBlockSchema.safeParse(input)
  if (!parsed.success) throw new BoardError(400, z.prettifyError(parsed.error))
  const { source, title, style } = parsed.data
  const view = parsed.data.view ?? SOURCE_VIEWS[source.kind][0]
  const layout = parsed.data.layout ?? place(blocks, DEFAULT_SIZE[view])
  return validBlock({ id, title, source, view, layout, ...(style ? { style } : {}) })
}

export function validBlock(block: unknown): Block {
  const parsed = blockSchema.safeParse(block)
  if (!parsed.success) throw new BoardError(400, z.prettifyError(parsed.error))
  return parsed.data
}

export function validBoard(board: unknown): Board {
  const parsed = boardSchema.safeParse(board)
  if (!parsed.success) throw new BoardError(400, z.prettifyError(parsed.error))
  return parsed.data
}

export class BoardError extends Error {
  readonly status: number
  constructor(status: number, message: string) {
    super(message)
    this.status = status
  }
}

export const DEFAULT_THEME: Board['theme'] = { mode: 'auto', density: 'comfortable', scale: 'M' }
