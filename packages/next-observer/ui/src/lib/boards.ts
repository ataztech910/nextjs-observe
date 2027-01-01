import type { CSSProperties } from 'react'
import type { Block, Board } from '../../../src/boards/spec.js'
import type { BlockData as SourceData } from '../../../src/boards/sources.js'
import { formatDuration } from './waterfall.js'
import { MIN_COMPARABLE_VISITS } from './goals.js'

type OperationData = Extract<SourceData, { kind: 'operation' }>

/**
 * A duration short enough for a board cell: ms and s as everywhere, then minutes and hours — a long-lived stream
 * (an SSE route) is "16.8 min", not "1005.23s".
 */
export function formatMs(ms: number): string {
  if (ms < 60_000) return formatDuration(ms)
  if (ms < 3_600_000) return `${(ms / 60_000).toFixed(1)} min`
  return `${(ms / 3_600_000).toFixed(1)} h`
}

/** How long a step took, in words: "right at the start" rather than "0µs" when a visit begins with the first step. */
export function stepTime(ms: number, first: boolean): string {
  if (ms < 1000) return first ? 'usually right at the start of the visit' : 'usually right after the step before'
  return `median ${formatMs(ms)} ${first ? 'into the visit' : 'from the step before'}`
}

export function formatValue(unit: OperationData['unit'], value: number | null): string {
  if (value === null) return '—'
  if (unit === 'ms') return formatMs(value)
  if (unit === 'ratio') return `${Math.round(value * 1000) / 10}%`
  return value.toLocaleString('en-US')
}

/** Which way is good: lower for latency and errors, higher for conversions, none for a plain count of calls. */
export type Better = 'lower' | 'higher' | 'none'

/**
 * The change against the window before, with a verdict when the direction means something: for an operation slower and
 * more errors are worse and a call count has no verdict; for a goal more is better. No previous window → no delta.
 */
export function delta(data: Pick<OperationData, 'unit' | 'value' | 'previous'>, better: Better = data.unit === 'count' ? 'none' : 'lower'): { text: string; worse: boolean | null } | null {
  if (data.value === null || data.previous === null) return null
  const verdict = (up: boolean) => (better === 'none' ? null : better === 'lower' ? up : !up)
  if (data.unit === 'ratio') {
    const points = Math.round((data.value - data.previous) * 1000) / 10
    if (points === 0) return { text: '±0 pp', worse: null }
    return { text: `${points > 0 ? '+' : ''}${points} pp`, worse: verdict(points > 0) }
  }
  if (data.previous === 0) return null
  const change = Math.round(((data.value - data.previous) / data.previous) * 100)
  if (change === 0) return { text: '±0%', worse: null }
  return { text: `${change > 0 ? '+' : ''}${change}%`, worse: verdict(change > 0) }
}

/**
 * A goal's change against the window before: more is better — but against a handful of visits it is mostly chance, so
 * then it says how many and gets no verdict (the same rule as the Goals pages).
 */
export function goalDelta(data: Pick<OperationData, 'unit' | 'value' | 'previous'>, previousVisits: number): { text: string; worse: boolean | null } | null {
  const change = delta(data, 'higher')
  if (!change || previousVisits >= MIN_COMPARABLE_VISITS) return change
  return { text: `${change.text} (vs ${previousVisits} visit${previousVisits === 1 ? '' : 's'})`, worse: null }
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

/** What people usually start a board with — shown under the prompt, one click sends it. */
export const SUGGESTIONS = [
  'App health: checks, services and errors in the last 24 hours',
  'What changed with the last deploy?',
  'The slowest pages and API routes in the last hour',
  'Requests that failed for real users today',
]

/** While the builder works: what it is doing, in words. */
export function stepWords(tool: string): string {
  return ({
    list_sources: 'Reading what can be shown…',
    preview_source: 'Looking at the data…',
    add_blocks: 'Adding blocks…',
    update_blocks: 'Changing blocks…',
    remove_blocks: 'Removing blocks…',
    set_board: 'Restyling the board…',
  } as Record<string, string>)[tool] ?? 'Working…'
}

/** A board title from the first request: its first line, cut at a word near 60 characters. */
export function titleFrom(prompt: string): string {
  const line = prompt.trim().split('\n')[0]
  if (line.length <= 60) return line
  const cut = line.slice(0, 60)
  return `${cut.slice(0, cut.lastIndexOf(' ') > 30 ? cut.lastIndexOf(' ') : 60)}…`
}

/**
 * What a chat turn's alert says: its failure, unless the turn added an assistant message. The builder writes a failed
 * turn into the history ("Could not finish: …"), and the history already shows it. The turn's messages are the ones
 * after `last`, the newest message before the turn: by identity, as a full history drops its oldest lines.
 */
type Line = { role: string; text: string; atMs: number }
export function turnAlert(failure: string | undefined, last: Line | undefined, after: readonly Line[]): string | undefined {
  const start = last ? after.findIndex((m) => m.atMs === last.atMs && m.role === last.role && m.text === last.text) + 1 : 0
  return failure && !after.slice(start).some((message) => message.role === 'assistant') ? failure : undefined
}

/** A note split into text and trace paths (/traces/<id>, as a pinned finding writes it), which the board links. */
export function noteParts(text: string): ({ text: string } | { traceId: string })[] {
  return text.split(/(\/traces\/[0-9a-f]{32})/g).filter(Boolean).map((part) => {
    const traceId = /^\/traces\/([0-9a-f]{32})$/.exec(part)?.[1]
    return traceId ? { traceId } : { text: part }
  })
}



/**
 * Where a chart point goes: x across the window, y from 0 at the bottom to a little above the largest value. A ratio
 * stays within 0–100 %.
 */
export function chartScale(data: { unit: 'ms' | 'ratio' | 'count'; fromMs: number; toMs: number; lines: { points: { v: number }[] }[] }, size: { width: number; height: number }) {
  const largest = Math.max(0, ...data.lines.flatMap((l) => l.points.map((p) => p.v)))
  const headroom = largest * 1.15 || 1
  // Counts are whole: the top of the axis is too.
  const max = data.unit === 'ratio' ? Math.min(1, headroom) : data.unit === 'count' ? Math.ceil(headroom) : headroom
  const span = Math.max(1, data.toMs - data.fromMs)
  return {
    max,
    x: (t: number) => ((t - data.fromMs) / span) * size.width,
    y: (v: number) => size.height - (Math.min(v, max) / max) * size.height,
  }
}

/** How many boards the Overview tab holds — the server's MAX_HOME_BOARDS (src/boards/store.ts; a test keeps them equal). */
export const MAX_HOME_BOARDS = 10
