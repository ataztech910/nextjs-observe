// What each kind of block shows: one function per source, over the queries the observer already has. A block keeps the
// source, so its data is fetched again on every refresh — a board stays live.
import type { CheckStatus } from '../checks/types.js'
import type { StorageAdapter, TraceSummary } from '../collector/types.js'
import { nameMatches } from '../collector/span-aggregates.js'
import { createAgentQueries } from '../debug/queries.js'
import { windowMinutes, type Source } from './spec.js'

export interface SourceContext {
  storage: StorageAdapter
  now: () => number
  /** The scheduled checks (observe.checks.*), when there are any. */
  checks?: () => CheckStatus[]
  /** The check a trace belongs to: synthetic traffic, not a user. */
  checkOf?: (traceId: string) => string | undefined
}

/** A service that sent nothing for this long is shown as silent — the same threshold as the agents' card. */
export const SILENT_AFTER_MS = 120_000

export type BlockData =
  | { kind: 'operation'; metric: Extract<Source, { kind: 'operation' }>['metric']; unit: 'ms' | 'ratio' | 'count'; value: number | null; previous: number | null; count: number }
  | { kind: 'operations'; rows: { service: string; operation: string; count: number; errorRate: number; p50Ms: number; p95Ms: number }[] }
  | { kind: 'errors'; rows: { service: string; operation: string; errors: number; errorRate: number | null; message: string; traceIds: string[] }[] }
  | { kind: 'versions'; rows: { service: string; operation: string; from: VersionCell; to: VersionCell; p95Ratio: number | null; errorRateDelta: number }[] }
  | { kind: 'traces'; rows: (TraceSummary & { check?: string })[] }
  | { kind: 'checks'; rows: { name: string; ok: boolean | null; failures: number; running: boolean; lastAtMs: number | null; history: boolean[] }[] }
  | { kind: 'services'; rows: { name: string; versions: string[]; spanCount: number; lastSeenMs: number; silent: boolean }[] }
  | { kind: 'note'; text: string }

type VersionCell = { version: string; count: number; p50Ms: number; p95Ms: number; errorRate: number }

const METRIC_FIELD = { p50: 'p50Ms', p95: 'p95Ms', p99: 'p99Ms', avg: 'avgMs', count: 'count', errorRate: 'errorRate' } as const

export async function fetchSource(source: Source, ctx: SourceContext): Promise<BlockData> {
  const nowMs = ctx.now()
  switch (source.kind) {
    case 'operation': {
      const windowMs = windowMinutes(source.window) * 60_000
      // The block names one operation: "GET /api/markets" must not bring "GET /api/markets/[slug]" into its number.
      const statsIn = async (fromMs: number, toMs: number) => (await ctx.storage.getOperationStats({ service: source.service, operation: source.operation, hideFramework: true, fromMs, toMs }))
        .filter((s) => s.operation === source.operation)
      const [current, previous] = await Promise.all([statsIn(nowMs - windowMs, nowMs), statsIn(nowMs - 2 * windowMs, nowMs - windowMs)])
      const field = METRIC_FIELD[source.metric]
      // More than one service may run the operation: then the busiest one is the block's number.
      const pick = (stats: typeof current) => [...stats].sort((a, b) => b.count - a.count)[0]
      const now = pick(current)
      const before = pick(previous)
      return {
        kind: 'operation', metric: source.metric,
        unit: source.metric === 'count' ? 'count' : source.metric === 'errorRate' ? 'ratio' : 'ms',
        value: now ? now[field] : null, previous: before ? before[field] : null, count: now?.count ?? 0,
      }
    }
    case 'operations': {
      const stats = await ctx.storage.getOperationStats({ service: source.service, hideFramework: true, fromMs: nowMs - windowMinutes(source.window) * 60_000, toMs: nowMs })
      const key = source.sort === 'p95' ? 'p95Ms' : source.sort
      return {
        kind: 'operations',
        rows: [...stats].sort((a, b) => b[key] - a[key]).slice(0, source.limit)
          .map(({ service, operation, count, errorRate, p50Ms, p95Ms }) => ({ service, operation, count, errorRate, p50Ms, p95Ms })),
      }
    }
    case 'errors': {
      const queries = createAgentQueries(ctx.storage, { now: ctx.now })
      const { errors } = await queries.getErrors({ service: source.service, operation: source.operation, sinceMinutes: windowMinutes(source.window), limit: source.limit })
      // The agents' query shows other failing operations when the asked one has none; a block about one operation must not.
      const own = source.operation ? errors.filter((e) => nameMatches(e.operation, source.operation!)) : errors
      return {
        kind: 'errors',
        rows: own.map((e) => ({ service: e.service, operation: e.operation, errors: e.errors, errorRate: e.errorRate, message: e.topMessages[0]?.message ?? '(no message)', traceIds: e.exampleTraceIds })),
      }
    }
    case 'versions': {
      const queries = createAgentQueries(ctx.storage, { now: ctx.now })
      const { changes } = await queries.compareVersions({ service: source.service, operation: source.operation, sinceMinutes: windowMinutes('24h'), integrity: false })
      const own = source.operation ? changes.filter((c) => nameMatches(c.operation, source.operation!)) : changes
      return {
        kind: 'versions',
        rows: own.map(({ service, operation, from, to, p95Ratio, errorRateDelta }) => ({
          service, operation, p95Ratio, errorRateDelta,
          from: { version: from.version, count: from.count, p50Ms: from.p50Ms, p95Ms: from.p95Ms, errorRate: from.errorRate },
          to: { version: to.version, count: to.count, p50Ms: to.p50Ms, p95Ms: to.p95Ms, errorRate: to.errorRate },
        })),
      }
    }
    case 'traces': {
      const traffic = source.traffic
      const checkOf = (traceId: string) => ctx.checkOf?.(traceId)
      const traces = await ctx.storage.queryTraces({
        service: source.service, operation: source.operation, hasError: source.hasError, minDurationMs: source.minDurationMs,
        fromMs: nowMs - windowMinutes(source.window) * 60_000, toMs: nowMs, limit: source.limit,
        keep: traffic === undefined ? undefined : (traceId) => (checkOf(traceId) !== undefined) === (traffic === 'checks'),
      })
      return { kind: 'traces', rows: traces.map((t) => { const check = checkOf(t.traceId); return check === undefined ? t : { ...t, check } }) }
    }
    case 'checks': {
      const all = ctx.checks?.() ?? []
      const chosen = source.names ? all.filter((c) => source.names!.includes(c.name)) : all
      return {
        kind: 'checks',
        rows: chosen.map((c) => ({
          name: c.name, ok: c.last ? c.last.ok : null, failures: c.failures, running: Boolean(c.running),
          lastAtMs: c.last?.atMs ?? null, history: c.history.slice(-20).map((r) => r.ok),
        })),
      }
    }
    case 'services': {
      const services = await ctx.storage.getServices()
      return {
        kind: 'services',
        rows: services.map((s) => ({ name: s.name, versions: s.versions.slice(-3), spanCount: s.spanCount, lastSeenMs: s.lastSeenMs, silent: nowMs - s.lastSeenMs > SILENT_AFTER_MS })),
      }
    }
    case 'note':
      return { kind: 'note', text: source.text }
  }
}
