// What each kind of block shows: one function per source, over the queries the observer already has. A block keeps the
// source, so its data is fetched again on every refresh — a board stays live.
import type { FlowBoardQueries } from '../settings/n8n-flow-types.js'
import type { CheckStatus } from '../checks/types.js'
import type { StorageAdapter, TraceSummary } from '../collector/types.js'
import { nameMatches } from '../collector/span-aggregates.js'
import { createAgentQueries } from '../debug/queries.js'
import type { FunnelStep, SemanticGoals } from '../collector/semantic-goals.js'
import { BoardError, SERIES_BUCKET_MS, windowMinutes, type Source } from './spec.js'
import { operationSeries } from '../collector/span-aggregates.js'
import { goalTraces, type GoalTraces } from '../collector/goal-traces.js'

export interface SourceContext {
  storage: StorageAdapter
  now: () => number
  /** The scheduled checks (observe.checks.*), when there are any. */
  checks?: () => CheckStatus[]
  /** The check a trace belongs to: synthetic traffic, not a user. */
  checkOf?: (traceId: string) => string | undefined
  /** Product goals, when the observer records sessions (--semantic-db). */
  goals?: SemanticGoals
  recordedApplications?: () => Promise<string[]>
  flows?: FlowBoardQueries
}

/** A service that sent nothing for this long is shown as silent — the same threshold as the agents' card. */
export const SILENT_AFTER_MS = 120_000

export type BlockData =
  | { kind: 'flow'; name: string; unit: 'ms' | 'ratio' | 'count'; value: number | null; days: number }
  | { kind: 'operation'; metric: Extract<Source, { kind: 'operation' }>['metric']; unit: 'ms' | 'ratio' | 'count'; value: number | null; previous: number | null; count: number }
  | { kind: 'operations'; rows: { service: string; operation: string; count: number; errorRate: number; p50Ms: number; p95Ms: number }[] }
  | { kind: 'errors'; rows: { service: string; operation: string; errors: number; errorRate: number | null; message: string; traceIds: string[] }[] }
  | { kind: 'versions'; rows: { service: string; operation: string; from: VersionCell; to: VersionCell; p95Ratio: number | null; errorRateDelta: number }[] }
  | { kind: 'traces'; rows: (TraceSummary & { check?: string })[] }
  | { kind: 'checks'; rows: { name: string; ok: boolean | null; failures: number; running: boolean; lastAtMs: number | null; history: boolean[] }[] }
  | { kind: 'services'; rows: { name: string; versions: string[]; spanCount: number; lastSeenMs: number; silent: boolean }[] }
  | { kind: 'note'; text: string }
  | { kind: 'goal'; goalId: string; name: string; metric: Extract<Source, { kind: 'goal' }>['metric']; unit: 'ratio' | 'count'; value: number | null; previous: number | null; visits: number; previousVisits: number }
  | { kind: 'funnel'; goalId: string; name: string; visits: number; steps: Omit<FunnelStep, 'droppedVisits'>[] }
  | ({ kind: 'series' | 'trend' | 'flow-trend' } & ChartData)
  | { kind: 'cohorts'; goalId: string; name: string; visits: number; cohorts: GoalTraces['cohorts']; byVersion: GoalTraces['byVersion'] }
  | { kind: 'goals'; rows: { goalId: string; name: string; conversion: number | null; previous: number | null; previousSessions: number; convertedSessions: number; sessions: number; reaches: number }[] }

/** Lines over time: one per version (or one), a point per bucket; a bucket without data has no point. */
export interface ChartData {
  unit: 'ms' | 'ratio' | 'count'
  fromMs: number
  toMs: number
  bucketMs: number
  lines: { name: string; points: { t: number; v: number }[] }[]
}

type VersionCell = { version: string; count: number; p50Ms: number; p95Ms: number; errorRate: number }

const METRIC_FIELD = { p50: 'p50Ms', p95: 'p95Ms', p99: 'p99Ms', avg: 'avgMs', count: 'count', errorRate: 'errorRate' } as const

export async function fetchSource(source: Source, ctx: SourceContext): Promise<BlockData> {
  const nowMs = ctx.now()
  switch (source.kind) {
    case 'flow':
    case 'flow-trend': {
      const connected = (await ctx.flows?.sources())?.find(item => item.id === source.sourceId)
      const workflow = connected?.workflows.find(item => item.id === source.workflowId)
      if (!ctx.flows || !connected || !workflow) throw new BoardError(404, 'The monitored n8n workflow is unavailable.')
      const days = source.days <= connected.historyDays ? source.days : connected.historyDays
      const search = { source: source.sourceId, workflow: source.workflowId, days }
      if (source.kind === 'flow-trend') {
        const { series, fromMs, toMs } = await ctx.flows.trend(search)
        return {
          kind: 'flow-trend', unit: 'count', fromMs, toMs, bucketMs: (toMs - fromMs) / series.length,
          lines: [{ name: workflow.name, points: series.map(point => ({ t: point.startMs, v: point[source.metric] })) }],
        }
      }
      const totals = await ctx.flows.metrics(search)
      const value = source.metric === 'p95' ? totals.p95Ms : source.metric === 'failureRate'
        ? totals.completed ? totals.failures / totals.completed : null
        : totals[source.metric]
      return {
        kind: 'flow', name: workflow.name, days, value,
        unit: source.metric === 'p95' ? 'ms' : source.metric === 'failureRate' ? 'ratio' : 'count',
      }
    }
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
    case 'goal': {
      if (!ctx.goals) throw new BoardError(503, 'goals count recorded sessions: start the observer with --semantic-db')
      const windowMs = windowMinutes(source.window) * 60_000
      const { goal, result } = await ctx.goals.detail(source.goalId, nowMs - windowMs, nowMs, windowMs)
      const pick = { conversion: [result.conversion, result.previous.conversion], reaches: [result.reaches, null], converted: [result.convertedSessions, result.previous.convertedSessions], visits: [result.sessions, result.previous.sessions] } as const
      const [value, previous] = pick[source.metric]
      return { kind: 'goal', goalId: goal.id, name: goal.name, metric: source.metric, unit: source.metric === 'conversion' ? 'ratio' : 'count', value, previous, visits: result.sessions, previousVisits: result.previous.sessions }
    }
    case 'funnel': {
      if (!ctx.goals) throw new BoardError(503, 'goals count recorded sessions: start the observer with --semantic-db')
      const windowMs = windowMinutes(source.window) * 60_000
      const { goal, result, funnel } = await ctx.goals.detail(source.goalId, nowMs - windowMs, nowMs, windowMs)
      if (!funnel) throw new BoardError(400, `“${goal.name}” is not a funnel: show it as a goal number instead`)
      return { kind: 'funnel', goalId: goal.id, name: goal.name, visits: result.sessions, steps: funnel.map(({ droppedVisits: _, ...step }) => step) }
    }
    case 'cohorts': {
      if (!ctx.goals) throw new BoardError(503, 'goals count recorded sessions: start the observer with --semantic-db')
      const goal = await ctx.goals.get(source.goalId)
      const traced = await goalTraces(ctx.goals, ctx.storage, goal.id, nowMs - windowMinutes(source.window) * 60_000, nowMs)
      return { kind: 'cohorts', goalId: goal.id, name: goal.name, visits: traced.examined, cohorts: traced.cohorts, byVersion: traced.byVersion }
    }
    case 'series': {
      const bucketMs = SERIES_BUCKET_MS[source.window]
      const toMs = Math.ceil(nowMs / bucketMs) * bucketMs
      const fromMs = toMs - windowMinutes(source.window) * 60_000
      const points = await operationSeries(ctx.storage, { operation: source.operation, service: source.service, fromMs, toMs, bucketMs, byVersion: source.byVersion })
      const value = (p: typeof points[number]) => source.metric === 'p50' ? p.p50Ms : source.metric === 'p95' ? p.p95Ms : source.metric === 'count' ? p.count : Math.round((p.errors / p.count) * 10_000) / 10_000
      const lines = new Map<string, { t: number; v: number }[]>()
      for (const p of points) {
        const key = source.byVersion ? p.version ?? 'unknown' : source.metric
        lines.set(key, [...(lines.get(key) ?? []), { t: p.t, v: value(p) }])
      }
      return { kind: 'series', unit: source.metric === 'count' ? 'count' : source.metric === 'errorRate' ? 'ratio' : 'ms', fromMs, toMs, bucketMs, lines: [...lines].map(([name, pts]) => ({ name, points: pts })) }
    }
    case 'trend': {
      if (!ctx.goals) throw new BoardError(503, 'goals count recorded sessions: start the observer with --semantic-db')
      const bucketMs = SERIES_BUCKET_MS[source.window]
      const toMs = Math.ceil(nowMs / bucketMs) * bucketMs
      const fromMs = toMs - windowMinutes(source.window) * 60_000
      const { goal, result } = await ctx.goals.detail(source.goalId, fromMs, toMs, bucketMs)
      // A conversion needs visits: a bucket without any has no point rather than 0 %.
      const points = result.series.filter((b) => source.metric !== 'conversion' || b.sessions > 0).map((b) => ({
        t: b.startMs, v: source.metric === 'conversion' ? Math.round((b.convertedSessions / b.sessions) * 10_000) / 10_000 : source.metric === 'converted' ? b.convertedSessions : b.sessions,
      }))
      return { kind: 'trend', unit: source.metric === 'conversion' ? 'ratio' : 'count', fromMs, toMs, bucketMs, lines: [{ name: goal.name, points }] }
    }
    case 'goals': {
      if (!ctx.goals) throw new BoardError(503, 'goals count recorded sessions: start the observer with --semantic-db')
      const windowMs = windowMinutes(source.window) * 60_000
      return {
        kind: 'goals',
        rows: (await ctx.goals.conversions(source.app, nowMs - windowMs, nowMs, windowMs)).map((r) => ({
          goalId: r.goalId, name: r.name, conversion: r.conversion, previous: r.previous.conversion, previousSessions: r.previous.sessions, convertedSessions: r.convertedSessions, sessions: r.sessions, reaches: r.reaches,
        })),
      }
    }
  }
}
