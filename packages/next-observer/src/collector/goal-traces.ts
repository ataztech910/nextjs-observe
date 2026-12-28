// The technical side of a goal (docs/specs/product-analytics.md, section 8): the visits a goal counts, joined to the
// server's spans through the traceId of each checkpoint. Conversion by app version next to the p95 and failures of the
// requests those visits made; cohorts of visits with and without failures; and, for a funnel, what the traces of the
// visits that dropped off at a step show. A link, not proof of a cause — the UI says so.
import { percentile, round } from './span-aggregates.js'
import { reachEvents, stepsTaken, type Goal, type SemanticGoals, type SessionEvents } from './semantic-goals.js'
import type { NormalizedSpan, StorageAdapter } from './types.js'

/** The newest visits whose traces are read: enough for a period's picture, bounded for a 14-day window of a busy site. */
export const MAX_TRACED_VISITS = 1000
const TOP = 5

export type Cohort = 'errors' | 'clean' | 'unknown'

export interface GoalTraces {
  /** Visits in the period, and how many of the newest were looked at (all of them up to MAX_TRACED_VISITS). */
  visits: number
  examined: number
  /** Per app version: conversion, and the requests of those visits — how many, their p95, the share that failed. */
  byVersion: { version: string; sessions: number; convertedSessions: number; conversion: number | null; requests: number; p95Ms: number | null; errorRate: number | null }[]
  /**
   * Every examined visit in exactly one cohort, before counting: a failure in its traces before it reached the goal (the whole visit when it did not), none, or nothing to tell
   * (the app sent no trace ids, or the traces are past retention).
   */
  cohorts: { cohort: Cohort; sessions: number; convertedSessions: number; conversion: number | null }[]
  /** For a funnel, per step after the first: the visits that stopped right before it, and their traces from the last step they took. */
  steps?: StepTraces[]
}

export interface StepTraces {
  /** Index of the step the visits did not take (1 = the second step). */
  step: number
  name: string
  dropped: number
  /** Dropped visits with any trace found. */
  traced: number
  /** The most common failures in those traces: the request and its cause, in how many dropped visits. */
  errors: { name: string; message: string | null; visits: number }[]
  /** Requests of the dropped visits, slowest p95 first, next to the same request in the visits that went on. */
  slow: { name: string; p95Ms: number; visits: number; continuedP95Ms: number | null }[]
}

/** A span failed: its status says so, or it answered 5xx. */
export function failed(span: Pick<NormalizedSpan, 'status' | 'attributes'>): boolean {
  if (span.status === 'error') return true
  const code = Number(span.attributes['http.response.status_code'] ?? span.attributes['http.status_code'])
  return Number.isFinite(code) && code >= 500
}

/** The requests of a trace: spans whose parent is not in it (a browser's traceparent makes several roots of one trace). */
function requestsOf(trace: NormalizedSpan[]): NormalizedSpan[] {
  const ids = new Set(trace.map((s) => s.spanId))
  return trace.filter((s) => s.parentSpanId === null || !ids.has(s.parentSpanId))
}

const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 10_000) / 10_000 : null)
const p95 = (values: number[]) => (values.length ? round(percentile([...values].sort((a, b) => a - b), 95)) : null)

/** A visit with the traces found for its checkpoints, and when it first reached the goal (null: it did not). */
type Traced = { session: SessionEvents; converted: boolean; reachedAt: number | null; traces: Map<string, NormalizedSpan[]> }

export async function goalTraces(goals: SemanticGoals, storage: StorageAdapter, goalId: string, fromMs: number, toMs: number): Promise<GoalTraces> {
  const goal = await goals.get(goalId)
  const sessions = await goals.sessions(goal.app, fromMs, toMs)
  const examined = [...sessions].sort((a, b) => b.startMs - a.startMs).slice(0, MAX_TRACED_VISITS)
  const cache = new Map<string, NormalizedSpan[]>()
  const visits: Traced[] = []
  for (const session of examined) {
    const traces = new Map<string, NormalizedSpan[]>()
    for (const id of new Set(session.events.map((e) => e.traceId).filter((t): t is string => t !== null))) {
      let trace = cache.get(id)
      if (!trace) cache.set(id, (trace = await storage.getTrace(id)))
      if (trace.length) traces.set(id, trace)
    }
    const reached = reachEvents(goal, session)
    visits.push({ session, converted: reached.length > 0, reachedAt: reached[0]?.timestamp ?? null, traces })
  }
  return {
    visits: sessions.length,
    examined: examined.length,
    byVersion: byVersion(visits),
    cohorts: cohorts(visits),
    ...(goal.kind === 'steps' ? { steps: stepTraces(goal, visits) } : {}),
  }
}

function byVersion(visits: Traced[]): GoalTraces['byVersion'] {
  const rows = new Map<string, { sessions: number; convertedSessions: number; durations: number[]; failures: number }>()
  for (const v of visits) {
    const key = v.session.version ?? 'unknown'
    const row = rows.get(key) ?? { sessions: 0, convertedSessions: 0, durations: [], failures: 0 }
    row.sessions++
    if (v.converted) row.convertedSessions++
    for (const trace of v.traces.values()) {
      const broken = failedRequests(trace)
      for (const request of requestsOf(trace)) {
        row.durations.push(request.durationMs)
        if (broken.has(request.spanId)) row.failures++
      }
    }
    rows.set(key, row)
  }
  return [...rows].map(([version, r]) => ({
    version, sessions: r.sessions, convertedSessions: r.convertedSessions, conversion: rate(r.convertedSessions, r.sessions),
    requests: r.durations.length, p95Ms: p95(r.durations), errorRate: rate(r.failures, r.durations.length),
  })).sort((a, b) => b.sessions - a.sessions || a.version.localeCompare(b.version))
}

/**
 * The requests of a trace that failed: the request itself, or anything below it — a 200 whose receipt email threw is
 * still a failure the visitor's visit ran into.
 */
export function failedRequests(trace: NormalizedSpan[]): Set<string> {
  return new Set(failuresOf(trace).keys())
}

/**
 * Per failed request (by span id): what went wrong — the message of the deepest failed span under it, the cause rather
 * than the request that carried it ("Payment provider did not answer", not just "POST /api/checkout failed").
 */
function failuresOf(trace: NormalizedSpan[]): Map<string, { request: NormalizedSpan; message: string | null; depth: number }> {
  const byId = new Map(trace.map((s) => [s.spanId, s]))
  const out = new Map<string, { request: NormalizedSpan; message: string | null; depth: number }>()
  for (const span of trace.filter(failed)) {
    let s = span
    let depth = 0
    for (; depth < 100 && s.parentSpanId && byId.has(s.parentSpanId); depth++) s = byId.get(s.parentSpanId)!
    const known = out.get(s.spanId)
    const message = span.statusMessage ?? span.events.find((e) => e.name === 'exception')?.attributes['exception.message']?.toString() ?? null
    if (!known || (message !== null && (known.message === null || depth > known.depth))) out.set(s.spanId, { request: s, message: message ?? known?.message ?? null, depth })
  }
  return out
}

/**
 * The failures that could have mattered: before the goal was first reached — one after it cannot have kept the visit
 * from converting, and counting it would only show that visits which went further made more requests — or anywhere in a
 * visit that never reached it. A visit without any trace found has nothing to tell.
 */
export function cohortOf(v: Pick<Traced, 'session' | 'reachedAt' | 'traces'>): Cohort {
  if (v.traces.size === 0) return 'unknown'
  const before = v.session.events.filter((e) => e.traceId !== null && (v.reachedAt === null || e.timestamp < v.reachedAt))
  return before.some((e) => v.traces.get(e.traceId!)?.some(failed)) ? 'errors' : 'clean'
}

function cohorts(visits: Traced[]): GoalTraces['cohorts'] {
  const rows: Record<Cohort, { sessions: number; convertedSessions: number }> = { errors: { sessions: 0, convertedSessions: 0 }, clean: { sessions: 0, convertedSessions: 0 }, unknown: { sessions: 0, convertedSessions: 0 } }
  for (const v of visits) {
    const row = rows[cohortOf(v)]
    row.sessions++
    if (v.converted) row.convertedSessions++
  }
  return (['errors', 'clean', 'unknown'] as const).map((cohort) => ({ cohort, ...rows[cohort], conversion: rate(rows[cohort].convertedSessions, rows[cohort].sessions) }))
}

/** The traces of a visit recorded in [fromMs, toMs): checkpoints are when the visitor was there, their traces what the server did meanwhile. */
function tracesBetween(v: Traced, fromMs: number, toMs: number): NormalizedSpan[][] {
  const ids = new Set(v.session.events.filter((e) => e.timestamp >= fromMs && e.timestamp < toMs && e.traceId).map((e) => e.traceId!))
  return [...ids].map((id) => v.traces.get(id)).filter((t): t is NormalizedSpan[] => t !== undefined)
}

function stepTraces(goal: Extract<Goal, { kind: 'steps' }>, visits: Traced[]): StepTraces[] {
  const progress = visits.map((v) => ({ v, taken: stepsTaken(goal, v.session) }))
  return goal.steps.slice(1).map((step, i) => {
    const k = i + 1
    const stopped = progress.filter((p) => p.taken.length === k)
    const went = progress.filter((p) => p.taken.length > k)
    const errors = new Map<string, { name: string; message: string | null; visits: Set<string> }>()
    const slow = new Map<string, { durations: number[]; visits: Set<string> }>()
    let traced = 0
    for (const { v, taken } of stopped) {
      const traces = tracesBetween(v, taken[k - 1].timestamp, Infinity)
      if (traces.length) traced++
      for (const trace of traces) {
        for (const { request, message } of failuresOf(trace).values()) {
          const key = `${request.name}\u0000${message ?? ''}`
          const row = errors.get(key) ?? { name: request.name, message, visits: new Set() }
          row.visits.add(v.session.session)
          errors.set(key, row)
        }
        for (const request of requestsOf(trace)) {
          const row = slow.get(request.name) ?? { durations: [], visits: new Set() }
          row.durations.push(request.durationMs)
          row.visits.add(v.session.session)
          slow.set(request.name, row)
        }
      }
    }
    // The same requests in the visits that took the step: between the step before and this one.
    const continued = new Map<string, number[]>()
    for (const { v, taken } of went) {
      for (const trace of tracesBetween(v, taken[k - 1].timestamp, taken[k].timestamp + 1)) {
        for (const request of requestsOf(trace)) continued.set(request.name, [...(continued.get(request.name) ?? []), request.durationMs])
      }
    }
    return {
      step: k, name: step.name, dropped: stopped.length, traced,
      errors: [...errors.values()].map((e) => ({ name: e.name, message: e.message, visits: e.visits.size }))
        .sort((a, b) => b.visits - a.visits || a.name.localeCompare(b.name)).slice(0, TOP),
      slow: [...slow].map(([name, r]) => ({ name, p95Ms: p95(r.durations)!, visits: r.visits.size, continuedP95Ms: p95(continued.get(name) ?? []) }))
        .sort((a, b) => b.p95Ms - a.p95Ms || a.name.localeCompare(b.name)).slice(0, TOP),
    }
  })
}
