import type { CSSProperties } from 'react'
import type { Block, Board, NewBlock } from '../../../src/boards/spec.js'
import type { BlockData as SourceData } from '../../../src/boards/sources.js'
import { formatDuration } from './waterfall.js'

type OperationData = Extract<SourceData, { kind: 'operation' }>

export function formatValue(unit: OperationData['unit'], value: number | null): string {
  if (value === null) return '—'
  if (unit === 'ms') return formatDuration(value)
  if (unit === 'ratio') return `${Math.round(value * 1000) / 10}%`
  return value.toLocaleString('en-US')
}

/**
 * The change against the window before. Slower and more errors are worse; for a count the direction says nothing by
 * itself, so it is shown without a verdict. No previous window → no delta.
 */
export function delta(data: OperationData): { text: string; worse: boolean | null } | null {
  if (data.value === null || data.previous === null) return null
  if (data.unit === 'ratio') {
    const points = Math.round((data.value - data.previous) * 1000) / 10
    if (points === 0) return { text: '±0 pp', worse: null }
    return { text: `${points > 0 ? '+' : ''}${points} pp`, worse: points > 0 }
  }
  if (data.previous === 0) return null
  const change = Math.round(((data.value - data.previous) / data.previous) * 100)
  if (change === 0) return { text: '±0%', worse: null }
  return { text: `${change > 0 ? '+' : ''}${change}%`, worse: data.unit === 'count' ? null : change > 0 }
}

/** The block's place on the 12-column grid; on a narrow screen blocks simply stack (see the board page). */
export function gridPlace(layout: Block['layout']): CSSProperties {
  return { '--col': `${layout.x + 1} / span ${layout.w}`, '--row': `${layout.y + 1} / span ${layout.h}` } as CSSProperties
}

const STAT_SIZE = { S: 'text-xl', M: 'text-3xl', L: 'text-4xl', XL: 'text-6xl' } as const
const TEXT_SIZE = { S: 'text-xs', M: 'text-sm', L: 'text-base', XL: 'text-lg' } as const
const SCALE_STEP = { S: -1, M: 0, L: 1, XL: 2 } as const
const SIZES = ['S', 'M', 'L', 'XL'] as const

/** The block's own size, shifted by the board's scale: a board at L makes every block one step larger. */
export function effectiveSize(block: Pick<Block, 'style'>, scale: Board['theme']['scale']): (typeof SIZES)[number] {
  const own = SIZES.indexOf(block.style?.size ?? 'M')
  return SIZES[Math.max(0, Math.min(SIZES.length - 1, own + SCALE_STEP[scale]))]
}
export const statSize = (size: (typeof SIZES)[number]) => STAT_SIZE[size]
export const textSize = (size: (typeof SIZES)[number]) => TEXT_SIZE[size]

/** Accent tokens → theme colours: the observer's own signal, warning and destructive; the rest from the palette. */
export const ACCENT: Record<NonNullable<NonNullable<Block['style']>['accent']>, { border: string; text: string }> = {
  signal: { border: 'border-signal/60', text: 'text-signal' },
  blue: { border: 'border-sky-500/60', text: 'text-sky-500' },
  violet: { border: 'border-violet-500/60', text: 'text-violet-500' },
  amber: { border: 'border-warning/60', text: 'text-warning' },
  red: { border: 'border-destructive/60', text: 'text-destructive' },
  green: { border: 'border-emerald-500/60', text: 'text-emerald-500' },
}

export const ROW_HEIGHT = { compact: '3.25rem', comfortable: '4.25rem' } as const

/** Ready-made blocks for "Add block": the common questions, with the defaults a person would pick. */
export const PRESETS: { label: string; block: NewBlock }[] = [
  { label: 'Checks', block: { title: 'Checks', source: { kind: 'checks' } } },
  { label: 'Services', block: { title: 'Services', source: { kind: 'services' } } },
  { label: 'Slowest operations · 1 h', block: { title: 'Slowest operations · 1 h', source: { kind: 'operations', window: '1h', sort: 'p95', limit: 10 } } },
  { label: 'Errors · 24 h', block: { title: 'Errors · 24 h', source: { kind: 'errors', window: '24h', limit: 10 } } },
  { label: 'Failed requests · 1 h', block: { title: 'Failed requests · 1 h', source: { kind: 'traces', window: '1h', hasError: true, traffic: 'real', limit: 10 } } },
  { label: 'Deploys: version against version', block: { title: 'Versions', source: { kind: 'versions' } } },
]

/** "p95 of GET /api/markets, last hour" as a block — the one preset that needs the operation's name. */
export function operationBlock(operation: string, metric: 'p95' | 'errorRate' | 'count'): NewBlock {
  const label = { p95: 'p95', errorRate: 'Error rate', count: 'Calls' }[metric]
  return { title: `${label} · ${operation}`, source: { kind: 'operation', operation, window: '1h', metric } }
}

/** A note split into text and trace paths (/traces/<id>, as a pinned finding writes it), which the board links. */
export function noteParts(text: string): ({ text: string } | { traceId: string })[] {
  return text.split(/(\/traces\/[0-9a-f]{32})/g).filter(Boolean).map((part) => {
    const traceId = /^\/traces\/([0-9a-f]{32})$/.exec(part)?.[1]
    return traceId ? { traceId } : { text: part }
  })
}

export function noteBlock(text: string): NewBlock {
  return { title: 'Note', source: { kind: 'note', text } }
}

