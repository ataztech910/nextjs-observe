import { DAY_MS, MAX_OVERVIEW_WINDOW_MS } from '../../../src/collector/overview-window'
import { WINDOWS } from '../components/window-picker'

export const OVERVIEW_WINDOWS = { ...WINDOWS, '7d': 7 * DAY_MS, '30d': 30 * DAY_MS, '90d': 90 * DAY_MS, '1y': 365 * DAY_MS } as const
export type OverviewWindow = keyof typeof OVERVIEW_WINDOWS
export interface FixedPeriod { fromMs: number; toMs: number }

export function parseOverviewWindow(value: unknown): OverviewWindow | undefined {
  return typeof value === 'string' && Object.hasOwn(OVERVIEW_WINDOWS, value) ? value as OverviewWindow : undefined
}

function timestamp(value: unknown): number {
  return typeof value === 'number' ? value : typeof value === 'string' && /^\d+$/.test(value) ? Number(value) : NaN
}

export function parseFixedPeriod(from: unknown, to: unknown): FixedPeriod | undefined {
  const fromMs = timestamp(from)
  const toMs = timestamp(to)
  const duration = toMs - fromMs
  if (Number.isSafeInteger(fromMs) && fromMs >= 0 && Number.isSafeInteger(toMs) && toMs <= 8.64e15 &&
    duration >= 60_000 && duration <= MAX_OVERVIEW_WINDOW_MS) {
    return { fromMs, toMs }
  }
}

function localDay(value: string): Date | undefined {
  const parts = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value)
  if (!parts) return
  const [, year, month, day] = parts.map(Number)
  const date = new Date(year, month - 1, day)
  if (date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day) return date
}

/** Date inputs describe local calendar days. The end boundary is midnight after the last included day. */
export function calendarPeriod(first: string, last = first): FixedPeriod | undefined {
  const from = localDay(first)
  const to = localDay(last)
  if (!from || !to) return
  to.setDate(to.getDate() + 1)
  return parseFixedPeriod(from.getTime(), to.getTime())
}

export function dateInputValue(timestamp: number): string {
  const date = new Date(timestamp)
  return [String(date.getFullYear()).padStart(4, '0'), String(date.getMonth() + 1).padStart(2, '0'), String(date.getDate()).padStart(2, '0')].join('-')
}

export function formatOverviewTime(timestamp: number, windowMs: number, seconds = false): string {
  const date = new Date(timestamp)
  if (windowMs >= DAY_MS) {
    return date.toLocaleString([], {
      month: 'short', day: 'numeric', ...(windowMs >= 365 * DAY_MS ? { year: 'numeric' } : {}),
      ...(seconds ? { hour: '2-digit', minute: '2-digit' } : {}),
    })
  }
  return date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', ...(seconds ? { second: '2-digit' } : {}) })
}
