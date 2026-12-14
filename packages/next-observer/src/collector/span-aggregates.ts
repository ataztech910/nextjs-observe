// What every StorageAdapter computes the same way, whatever keeps the spans: a trace's summary, the waterfall order,
// operation statistics and the key of a route's first request. One implementation, so the in-memory store and the
// SQLite store cannot drift apart.
import type { NormalizedSpan, OperationFilter, OperationStats, SeriesFilter, SeriesPoint, StorageAdapter, TraceSummary } from './types.js'
import { spanLabel } from './span-label.js'

// Nearest-rank percentile over an ascending array.
export function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0
  return sorted[Math.min(sorted.length - 1, Math.ceil((p / 100) * sorted.length) - 1)]
}

export const round = (n: number) => Math.round(n * 1000) / 1000

// Case-insensitive: agents and people type "payment", spans say "chargePayment".
export const nameMatches = (name: string, query: string) => name.toLowerCase().includes(query.toLowerCase())

export function summarize(traceId: string, spans: NormalizedSpan[]): TraceSummary {
  const ids = new Set(spans.map((s) => s.spanId))
  // Root = span whose parent isn't in this trace (true root, or the earliest orphan while spans still arrive).
  const roots = spans.filter((s) => !s.parentSpanId || !ids.has(s.parentSpanId))
  const root = roots.reduce((a, b) => (b.startTimeMs < a.startTimeMs ? b : a), roots[0] ?? spans[0])
  const start = Math.min(...spans.map((s) => s.startTimeMs))
  const end = Math.max(...spans.map((s) => s.startTimeMs + s.durationMs))
  return {
    traceId,
    rootName: spanLabel(root),
    rootService: root.service,
    services: [...new Set(spans.map((s) => s.service))].sort(),
    startTimeMs: start,
    durationMs: round(end - start),
    spanCount: spans.length,
    errorCount: spans.filter((s) => s.status === 'error').length,
  }
}

/**
 * A route's server span in one process: the first one is a cold start (see StorageAdapter.isColdStart). JSON, not a
 * NUL-separated string: the key is stored, and SQLite cuts text at the first NUL.
 */
export function firstRequestKey(span: NormalizedSpan): string | undefined {
  const instance = span.resource['service.instance.id']
  if (span.kind !== 'server' || typeof instance !== 'string') return undefined
  return JSON.stringify([span.service, instance, span.name])
}

// Waterfall order: by start time; on equal start a parent comes before its children (depth tie-break).
export function waterfall(spans: NormalizedSpan[]): NormalizedSpan[] {
  const byId = new Map(spans.map((s) => [s.spanId, s]))
  const depth = (s: NormalizedSpan) => {
    let d = 0
    for (let p = s.parentSpanId && byId.get(s.parentSpanId); p && d < spans.length; p = p.parentSpanId && byId.get(p.parentSpanId)) d++
    return d
  }
  return [...spans].sort((a, b) => a.startTimeMs - b.startTimeMs || depth(a) - depth(b))
}

export function operationKey(span: Pick<NormalizedSpan, 'service' | 'serviceVersion' | 'name'>, byVersion?: boolean): string {
  return byVersion ? `${span.service}\u0000${span.serviceVersion}\u0000${span.name}` : `${span.service}\u0000${span.name}`
}

/** The fields operation statistics read: a store can hand over just these instead of whole spans. */
export type StatSpan = Pick<NormalizedSpan, 'service' | 'serviceVersion' | 'name' | 'durationMs' | 'status'>

/** Statistics per group of spans (one operation, or one operation in one version), slowest p95 first. */
export function operationStats<S extends StatSpan>(groups: Iterable<S[]>, filter: OperationFilter, isColdStart: (span: S) => boolean): OperationStats[] {
  const stats: OperationStats[] = []
  for (const group of groups) {
    const warm = filter.hideColdStarts ? group.filter((s) => !isColdStart(s)) : group
    const spans = warm.length > 0 ? warm : group
    const coldStarts = group.length - warm.length
    const durations = spans.map((s) => s.durationMs).sort((a, b) => a - b)
    const errorCount = spans.filter((s) => s.status === 'error').length
    stats.push({
      service: spans[0].service,
      ...(filter.byVersion ? { serviceVersion: spans[0].serviceVersion } : {}),
      operation: spans[0].name,
      count: spans.length,
      errorCount,
      errorRate: round(errorCount / spans.length),
      avgMs: round(durations.reduce((a, b) => a + b, 0) / durations.length),
      p50Ms: round(percentile(durations, 50)),
      p95Ms: round(percentile(durations, 95)),
      p99Ms: round(percentile(durations, 99)),
      maxMs: round(durations[durations.length - 1]),
      ...(coldStarts > 0 ? { coldStarts, ...(warm.length === 0 ? { onlyColdStarts: true } : {}) } : {}),
    })
  }
  return stats.sort((a, b) => b.p95Ms - a.p95Ms)
}

/** Spans of one operation into buckets (and versions): count, errors and percentiles per bucket. */
export function seriesOf(spans: Iterable<Pick<NormalizedSpan, 'startTimeMs' | 'durationMs' | 'status' | 'serviceVersion'>>, filter: { fromMs: number; bucketMs: number; byVersion?: boolean }): SeriesPoint[] {
  const groups = new Map<string, { t: number; version: string | null; durations: number[]; errors: number }>()
  for (const span of spans) {
    const t = filter.fromMs + Math.floor((span.startTimeMs - filter.fromMs) / filter.bucketMs) * filter.bucketMs
    const version = filter.byVersion ? span.serviceVersion : null
    const key = `${t}\u0000${version}`
    const group = groups.get(key) ?? { t, version, durations: [], errors: 0 }
    group.durations.push(span.durationMs)
    if (span.status === 'error') group.errors++
    groups.set(key, group)
  }
  return [...groups.values()].sort((a, b) => a.t - b.t || String(a.version).localeCompare(String(b.version))).map((g) => {
    const sorted = g.durations.sort((a, b) => a - b)
    return { t: g.t, ...(filter.byVersion ? { version: g.version } : {}), count: sorted.length, errors: g.errors, p50Ms: round(percentile(sorted, 50)), p95Ms: round(percentile(sorted, 95)) }
  })
}

/** A series from any adapter: its own getOperationSeries, or the spans of the window bucketed here. */
export async function operationSeries(storage: StorageAdapter, filter: SeriesFilter): Promise<SeriesPoint[]> {
  if (storage.getOperationSeries) return storage.getOperationSeries(filter)
  const spans = await storage.querySpans({ service: filter.service, operation: filter.operation, fromMs: filter.fromMs, toMs: filter.toMs, limit: Number.MAX_SAFE_INTEGER })
  return seriesOf(spans.filter((s) => s.name === filter.operation && s.startTimeMs < filter.toMs), filter)
}
