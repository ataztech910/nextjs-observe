import type { Goal, GoalCondition, GoalInput } from '../../../src/collector/semantic-goals.js'
import type { Cohort, GoalTraces } from '../../../src/collector/goal-traces.js'

export const PERIODS = [
  { key: '24h', label: '24 h', ms: 86_400_000 },
  { key: '7d', label: '7 days', ms: 7 * 86_400_000 },
  { key: '30d', label: '30 days', ms: 30 * 86_400_000 },
] as const
export type PeriodKey = (typeof PERIODS)[number]['key']

export const KIND_LABEL: Record<GoalInput['kind'], string> = {
  event: 'Event',
  page: 'Page view',
  depth: 'Page depth',
  any: 'Any of these',
  steps: 'Funnel',
}

const OP_WORDS: Record<GoalCondition['op'], string> = { equals: 'is', contains: 'contains', starts: 'starts with', regex: 'matches' }

/** One condition in words: "event is market.open-venue (venue = kalshi)", "page starts with /markets/". */
export function conditionWords(c: GoalCondition): string {
  const subject = c.on === 'route' ? 'page' : 'event'
  const value = c.op === 'regex' ? `/${c.value}/` : c.value
  const payload = c.on === 'event' && c.payload ? ` (${c.payload.field} = ${String(c.payload.equals)})` : ''
  return `${subject} ${OP_WORDS[c.op]} ${value}${payload}`
}

/** What reaches the goal, in one line. */
export function goalWords(goal: Pick<Goal, 'kind'> & Partial<Pick<Goal & { kind: 'depth' }, 'depth'>> & { conditions?: GoalCondition[]; steps?: { name: string }[] }): string {
  if (goal.kind === 'depth') return `${goal.depth} pages or more in a visit`
  if (goal.kind === 'steps') return (goal.steps ?? []).map((s) => s.name).join(' → ')
  return (goal.conditions ?? []).map(conditionWords).join(' or ')
}

export function percent(value: number | null): string {
  return value === null ? '—' : `${Math.round(value * 1000) / 10}%`
}

/** Fewer visits than this in the period before, and a change against it is shown without a verdict: it is mostly chance. */
export const MIN_COMPARABLE_VISITS = 20

/**
 * The change of a conversion rate against the period before, in percentage points; more is better. When the period
 * before had only a handful of visits, the change says how many and gets no colour — one visit is not a baseline.
 */
export function conversionChange(now: number | null, before: number | null, visitsBefore?: number): { text: string; better: boolean | null } | null {
  if (now === null || before === null) return null
  const points = Math.round((now - before) * 1000) / 10
  const few = visitsBefore !== undefined && visitsBefore < MIN_COMPARABLE_VISITS
  const sample = few ? ` (vs ${visitsBefore} visit${visitsBefore === 1 ? '' : 's'})` : ''
  if (points === 0) return { text: `±0 pp${sample}`, better: null }
  return { text: `${points > 0 ? '+' : ''}${points} pp${sample}`, better: few ? null : points > 0 }
}

/** A fresh condition for a goal of this kind. */
export function blankCondition(kind: GoalInput['kind']): GoalCondition {
  return kind === 'page' ? { on: 'route', op: 'equals', value: '' } : { on: 'event', op: 'equals', value: '' }
}

export const COHORT_LABEL: Record<Cohort, string> = {
  errors: 'Met a failure',
  clean: 'No failures',
  unknown: 'No trace data',
}

/** The share of visits with any trace found: 0 means the app sends no trace ids (or the traces are gone). */
export function tracedShare(cohorts: GoalTraces['cohorts']): number {
  const all = cohorts.reduce((n, c) => n + c.sessions, 0)
  const unknown = cohorts.find((c) => c.cohort === 'unknown')?.sessions ?? 0
  return all ? (all - unknown) / all : 0
}
