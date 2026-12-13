// Goals over recorded sessions, counted as Yandex Metrica counts them (docs/specs/product-analytics.md). A goal is a rule
// over what Semantic already records — page views (navigation checkpoints) and explicit actions (`recordAction`, the
// counterpart of `reachGoal`) — so it applies to the sessions recorded before it existed too. All counting is code over
// the stored checkpoints; nothing here asks a model.
import { randomBytes } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { CaptureError } from './run-manifest.js'

export const MAX_GOALS = 200
export const MAX_CONDITIONS = 10
/** The same goal reached again within this time in one session is one reach (Metrica: at most once a second). */
export const REPEAT_MS = 1000

const text = z.string().trim().min(1).max(200)

/** How much of a route or event name a regular expression is matched against. */
export const REGEX_INPUT = 512
const MAX_UNBOUNDED = 2

/**
 * A regular expression a goal may use. JavaScript regexes backtrack, so a pattern like (a|aa)+ can take forever on a
 * long route and block the observer: only a subset that cannot is accepted — no repetition of a group, no back
 * references or lookarounds, at most two open-ended repetitions (*, +, {n,}). Together with matching against at most
 * REGEX_INPUT characters, the work per value stays small.
 */
export function safePattern(value: string): string | undefined {
  if (value.length > 200) return 'a regular expression is at most 200 characters'
  if (/\)\s*[*+?{]/.test(value)) return 'repeating a group — (…)+, (…)*, (…)? or (…){n} — is not allowed: it can take forever to match'
  if (/\\[1-9]|\\k<|\(\?(?:[=!]|<[=!])/.test(value)) return 'back references and lookarounds are not allowed'
  const unbounded = value.replace(/\\./g, '').replace(/\[[^\]]*\]/g, 'c').match(/[*+]|\{\d+,\}/g)?.length ?? 0
  if (unbounded > MAX_UNBOUNDED) return `at most ${MAX_UNBOUNDED} open-ended repetitions (*, +, {n,}) in one expression`
  try { new RegExp(value) } catch (error) { return `not a valid regular expression: ${(error as Error).message}` }
  return undefined
}

const compiled = new Map<string, RegExp>()
const answers = new Map<string, boolean>()
/** A goal regex against one value: compiled once, each answer remembered (routes and event names repeat a lot). */
function regexMatches(pattern: string, value: string): boolean {
  const key = `${pattern}\u0000${value}`
  const known = answers.get(key)
  if (known !== undefined) return known
  let re = compiled.get(pattern)
  if (!re) {
    re = new RegExp(pattern)
    if (compiled.size > 1000) compiled.clear()
    compiled.set(pattern, re)
  }
  const answer = re.test(value.slice(0, REGEX_INPUT))
  if (answers.size > 20_000) answers.clear()
  answers.set(key, answer)
  return answer
}

const routeCondition = z.strictObject({ on: z.literal('route'), op: z.enum(['equals', 'contains', 'starts', 'regex']), value: text })
const eventCondition = z.strictObject({
  on: z.literal('event'), op: z.enum(['equals', 'contains', 'regex']), value: text,
  payload: z.strictObject({ field: z.string().regex(/^[A-Za-z0-9_]{1,64}$/), equals: z.union([z.string().max(200), z.number(), z.boolean()]) }).optional(),
})
const condition = z.discriminatedUnion('on', [routeCondition, eventCondition]).superRefine((c, ctx) => {
  if (c.op === 'regex') {
    const problem = safePattern(c.value)
    if (problem) ctx.addIssue({ code: 'custom', path: ['value'], message: problem })
  } else if (c.op === 'contains' && c.value.length < 3) {
    // Metrica warns that a short "contains" matches far more than meant ("cart" in bestcartoons); here it is refused.
    ctx.addIssue({ code: 'custom', path: ['value'], message: '"contains" needs at least 3 characters — a shorter one matches almost everything' })
  }
})
export type GoalCondition = z.infer<typeof condition>

const conditions = z.array(condition).min(1).max(MAX_CONDITIONS)
const only = (on: GoalCondition['on']) => conditions.refine((list) => list.every((c) => c.on === on), { message: `every condition of this goal is a ${on} condition` })
export const goalInput = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('page'), app: text, name: text, conditions: only('route') }),
  z.strictObject({ kind: z.literal('event'), app: text, name: text, conditions: only('event') }),
  z.strictObject({ kind: z.literal('depth'), app: text, name: text, depth: z.number().int().min(2).max(1000) }),
  z.strictObject({ kind: z.literal('any'), app: text, name: text, conditions }),
])
export type GoalInput = z.infer<typeof goalInput>
export type Goal = GoalInput & { id: string; version: number; createdAt: number; updatedAt: number; archived?: true }

/** One session as the counting sees it: its page views and actions in order. */
interface SessionEvents {
  session: string
  startMs: number
  browser: string | null
  events: { timestamp: number; pageView: boolean; route: string; action: string | null; payload: unknown }[]
}

export interface GoalResult {
  goalId: string
  name: string
  kind: Goal['kind']
  version: number
  /** Visits in the period: the denominator of the conversion rate. */
  sessions: number
  convertedSessions: number
  /** convertedSessions / sessions; null when there were no visits — "nothing to compare", not 0 %. */
  conversion: number | null
  /** Every time the goal was reached (a session can reach it several times). */
  reaches: number
  browsers: number
  convertedBrowsers: number
  /** reaches / convertedBrowsers. */
  reachesPerUser: number | null
  /** Visits without a browser id: in sessions and conversions, not in the user counts. */
  sessionsWithoutBrowser: number
  previous: { sessions: number; convertedSessions: number; conversion: number | null }
  series: { startMs: number; sessions: number; convertedSessions: number }[]
  state: 'ready' | 'empty'
}

/** The path a page view is about: without its query and fragment, and without trailing ? # & . (Metrica strips them too). A regular expression still sees the whole route. */
const normal = (route: string) => route.split(/[?#]/)[0].replace(/[?#&.]+$/, '')

export function conditionMatches(c: GoalCondition, event: SessionEvents['events'][number]): boolean {
  if (c.on === 'route') {
    if (!event.pageView) return false
    const route = normal(event.route)
    const value = normal(c.value)
    return c.op === 'equals' ? route === value : c.op === 'contains' ? route.includes(value) : c.op === 'starts' ? route.startsWith(value) : regexMatches(c.value, event.route)
  }
  if (!event.action) return false
  const type = event.action
  const named = c.op === 'equals' ? type === c.value : c.op === 'contains' ? type.includes(c.value) : regexMatches(c.value, type)
  if (!named) return false
  if (!c.payload) return true
  const payload = event.payload && typeof event.payload === 'object' ? event.payload as Record<string, unknown> : {}
  return payload[c.payload.field] === c.payload.equals
}

/** When, in this session, the goal was reached — repeats within REPEAT_MS are one reach. */
export function reachesIn(goal: Goal, session: SessionEvents): number[] {
  const times: number[] = []
  if (goal.kind === 'depth') {
    let views = 0
    for (const event of session.events) if (event.pageView && ++views === goal.depth) return [event.timestamp]
    return []
  }
  for (const event of session.events) {
    if (!goal.conditions.some((c) => conditionMatches(c, event))) continue
    const last = times.at(-1)
    if (last !== undefined && event.timestamp - last < REPEAT_MS) continue
    times.push(event.timestamp)
  }
  return times
}

export class SemanticGoals {
  private readonly db: DatabaseSync
  private readonly now: () => number

  constructor(db: DatabaseSync, now: () => number = Date.now) {
    this.db = db
    this.now = now
    db.exec(`CREATE TABLE IF NOT EXISTS semantic_goals (id TEXT PRIMARY KEY, app TEXT NOT NULL, body TEXT NOT NULL, updated_at INTEGER NOT NULL)`)
  }

  list(app?: string, archived = false): Goal[] {
    return this.db.prepare(`SELECT body FROM semantic_goals WHERE (? IS NULL OR app = ?) ORDER BY updated_at DESC`).all(app ?? null, app ?? null)
      .map((row) => JSON.parse(row.body as string) as Goal)
      .filter((goal) => archived || !goal.archived)
  }

  get(id: string): Goal {
    const row = this.db.prepare(`SELECT body FROM semantic_goals WHERE id = ?`).get(id)
    if (!row) throw new CaptureError(404, 'goal not found')
    return JSON.parse(row.body as string) as Goal
  }

  create(input: unknown): Goal {
    const parsed = parse(input)
    if (this.list(parsed.app, true).length >= MAX_GOALS) throw new CaptureError(409, `an application has at most ${MAX_GOALS} goals`)
    const nowMs = this.now()
    const goal: Goal = { ...parsed, id: randomBytes(8).toString('hex'), version: 1, createdAt: nowMs, updatedAt: nowMs }
    this.save(goal)
    return goal
  }

  /** New conditions make a new version: a report says which version it counted. */
  update(id: string, input: unknown): Goal {
    const current = this.get(id)
    const parsed = parse(input)
    if (parsed.app !== current.app) throw new CaptureError(400, 'a goal stays with its application')
    const goal: Goal = { ...parsed, id, version: current.version + 1, createdAt: current.createdAt, updatedAt: this.now(), ...(current.archived ? { archived: true } : {}) }
    this.save(goal)
    return goal
  }

  /** Archived goals keep their definition but are not counted or listed (Metrica's archive). */
  archive(id: string, archived: boolean): Goal {
    const { archived: _, ...current } = this.get(id)
    const goal: Goal = { ...current, ...(archived ? { archived: true as const } : {}), updatedAt: this.now() }
    this.save(goal)
    return goal
  }

  remove(id: string): void {
    this.get(id)
    this.db.prepare(`DELETE FROM semantic_goals WHERE id = ?`).run(id)
  }

  private save(goal: Goal) {
    this.db.prepare(`INSERT INTO semantic_goals (id, app, body, updated_at) VALUES (?, ?, ?, ?)
      ON CONFLICT (id) DO UPDATE SET body = excluded.body, updated_at = excluded.updated_at`).run(goal.id, goal.app, JSON.stringify(goal), goal.updatedAt)
  }

  /**
   * People's sessions of an application that started in [fromMs, toMs): sessions an automated browser recorded are not
   * visits. Each with its page views and actions in order.
   */
  sessions(app: string, fromMs: number, toMs: number): SessionEvents[] {
    const rows = this.db.prepare(`
      WITH started AS (
        SELECT session, min(timestamp) AS start FROM semantic_checkpoints WHERE app = ? GROUP BY session HAVING start >= ? AND start < ?
      )
      SELECT c.session, started.start, c.timestamp, browser.browser,
        json_extract(c.body, '$.reason') AS reason, json_extract(c.body, '$.state.route') AS route,
        json_extract(c.body, '$.action.type') AS action, json_extract(c.body, '$.action.payload') AS payload
      FROM semantic_checkpoints c JOIN started USING (session)
      LEFT JOIN semantic_session_browsers browser ON browser.app = c.app AND browser.session = c.session
      WHERE c.app = ? AND NOT EXISTS (SELECT 1 FROM semantic_session_sources origin WHERE origin.app = c.app AND origin.session = c.session)
      ORDER BY c.session, c.seq`).all(app, fromMs, toMs, app)
    const sessions: SessionEvents[] = []
    for (const row of rows) {
      let current = sessions.at(-1)
      if (current?.session !== row.session) {
        current = { session: row.session as string, startMs: row.start as number, browser: (row.browser as string | null) ?? null, events: [] }
        sessions.push(current)
      }
      const payload = typeof row.payload === 'string' ? safeJson(row.payload) : row.payload
      current.events.push({ timestamp: row.timestamp as number, pageView: row.reason === 'initial' || row.reason === 'navigation', route: row.route as string, action: (row.action as string | null) ?? null, payload })
    }
    return sessions
  }

  /** The Conversions report: every goal of the application over [fromMs, toMs), the period before it, and buckets. */
  conversions(app: string, fromMs: number, toMs: number, bucketMs: number): GoalResult[] {
    const current = this.sessions(app, fromMs, toMs)
    const before = this.sessions(app, fromMs - (toMs - fromMs), fromMs)
    return this.list(app).map((goal) => {
      const now = count(goal, current)
      const was = count(goal, before)
      const buckets = Math.max(1, Math.ceil((toMs - fromMs) / bucketMs))
      const series = Array.from({ length: buckets }, (_, i) => ({ startMs: fromMs + i * bucketMs, sessions: 0, convertedSessions: 0 }))
      for (const { startMs, converted } of now.perSession) {
        const bucket = series[Math.min(buckets - 1, Math.floor((startMs - fromMs) / bucketMs))]
        bucket.sessions++
        if (converted) bucket.convertedSessions++
      }
      return {
        goalId: goal.id, name: goal.name, kind: goal.kind, version: goal.version,
        sessions: now.sessions, convertedSessions: now.convertedSessions, conversion: rate(now.convertedSessions, now.sessions),
        reaches: now.reaches, browsers: now.browsers, convertedBrowsers: now.convertedBrowsers,
        reachesPerUser: now.convertedBrowsers ? Math.round((now.reaches / now.convertedBrowsers) * 100) / 100 : null,
        sessionsWithoutBrowser: now.sessionsWithoutBrowser,
        previous: { sessions: was.sessions, convertedSessions: was.convertedSessions, conversion: rate(was.convertedSessions, was.sessions) },
        series, state: now.sessions ? 'ready' : 'empty',
      }
    })
  }

  /** What the application records — page routes and action types, with how many sessions have them — for choosing goals. */
  catalog(app: string, fromMs: number, toMs: number): { routes: { route: string; views: number; sessions: number }[]; events: { type: string; count: number; sessions: number; fields: string[] }[] } {
    const routes = new Map<string, { views: number; sessions: Set<string> }>()
    const events = new Map<string, { count: number; sessions: Set<string>; fields: Set<string> }>()
    for (const session of this.sessions(app, fromMs, toMs)) {
      for (const event of session.events) {
        if (event.pageView) {
          const entry = routes.get(event.route) ?? { views: 0, sessions: new Set() }
          entry.views++
          entry.sessions.add(session.session)
          routes.set(event.route, entry)
        }
        if (event.action) {
          const entry = events.get(event.action) ?? { count: 0, sessions: new Set(), fields: new Set() }
          entry.count++
          entry.sessions.add(session.session)
          if (event.payload && typeof event.payload === 'object') for (const key of Object.keys(event.payload)) if (key !== 'label' && entry.fields.size < 10) entry.fields.add(key)
          events.set(event.action, entry)
        }
      }
    }
    return {
      routes: [...routes].map(([route, e]) => ({ route, views: e.views, sessions: e.sessions.size })).sort((a, b) => b.sessions - a.sessions).slice(0, 200),
      events: [...events].map(([type, e]) => ({ type, count: e.count, sessions: e.sessions.size, fields: [...e.fields] })).sort((a, b) => b.sessions - a.sessions).slice(0, 200),
    }
  }
}

function parse(input: unknown): GoalInput {
  const parsed = goalInput.safeParse(input)
  if (!parsed.success) throw new CaptureError(400, z.prettifyError(parsed.error))
  return parsed.data
}

function safeJson(text: string): unknown {
  try { return JSON.parse(text) } catch { return undefined }
}

const rate = (part: number, whole: number) => (whole ? Math.round((part / whole) * 10_000) / 10_000 : null)

function count(goal: Goal, sessions: SessionEvents[]) {
  let convertedSessions = 0
  let reaches = 0
  let sessionsWithoutBrowser = 0
  const browsers = new Set<string>()
  const convertedBrowsers = new Set<string>()
  const perSession: { startMs: number; converted: boolean }[] = []
  for (const session of sessions) {
    const times = reachesIn(goal, session)
    const converted = times.length > 0
    reaches += times.length
    if (converted) convertedSessions++
    if (session.browser) {
      browsers.add(session.browser)
      if (converted) convertedBrowsers.add(session.browser)
    } else sessionsWithoutBrowser++
    perSession.push({ startMs: session.startMs, converted })
  }
  return { sessions: sessions.length, convertedSessions, reaches, browsers: browsers.size, convertedBrowsers: convertedBrowsers.size, sessionsWithoutBrowser, perSession }
}
