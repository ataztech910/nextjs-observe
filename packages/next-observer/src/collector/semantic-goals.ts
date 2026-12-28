// Goals over recorded sessions, counted as Yandex Metrica counts them (docs/specs/product-analytics.md). A goal is a rule
// over what Semantic already records — page views (navigation checkpoints) and explicit actions (checkpoints with
// `reason: 'action'`, the counterpart of `reachGoal`) — so it applies to the sessions recorded before it existed too.
// All counting is code over the stored checkpoints; nothing here asks a model.
import { randomBytes } from 'node:crypto'
import { isDeepStrictEqual } from 'node:util'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'
import { CaptureError } from './run-manifest.js'
import { goalSignalColumns, PROMPT_SENT, REPORT_RENDERED } from './semantic-goal-signals.js'

export const MAX_GOALS = 200
export const MAX_CONDITIONS = 10
/** Steps of a funnel (Metrica: a multi-step goal has at most five). */
export const MAX_STEPS = 5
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
  // A funnel (Metrica's multi-step goal): the steps in this order, in one visit; anything in between is allowed.
  z.strictObject({ kind: z.literal('steps'), app: text, name: text, steps: z.array(z.strictObject({ name: text, conditions })).min(2).max(MAX_STEPS) }),
])
export type GoalInput = z.infer<typeof goalInput>
export type Goal = GoalInput & { id: string; version: number; createdAt: number; updatedAt: number; archived?: true }

/** One session as the counting sees it: its page views and actions in order. */
export interface SessionEvents {
  session: string
  startMs: number
  browser: string | null
  /** The application's version when the visit started (appVersion of its first checkpoint). */
  version: string | null
  /** traceId: the trace the checkpoint was recorded in — the bridge to the server's spans (null when the app sent none). */
  events: { timestamp: number; pageView: boolean; route: string; action: string | null; payload: unknown; traceId: string | null }[]
}

/** The goal page: the report row, broken down, and the visits behind it. */
export interface GoalDetail {
  goal: Goal
  result: GoalResult
  /** Conversion per application version: did a deployment change it? */
  byVersion: { version: string; sessions: number; convertedSessions: number; conversion: number | null }[]
  /** Conversion per page the visit started on. */
  byEntry: { route: string; sessions: number; convertedSessions: number; conversion: number | null }[]
  /** Where the goal was reached (page views and events happen on a route). */
  byPage: { route: string; reaches: number }[]
  /** Recent visits — the ones that reached the goal first — with what to open in Semantic. */
  visits: { session: string; startMs: number; version: string | null; entry: string; pages: number; reached: boolean; firstReachMs: number | null }[]
  /** For a funnel: how many visits took each step, and who dropped off where. */
  funnel?: FunnelStep[]
}

export interface FunnelStep {
  name: string
  /** Visits that took this step (and every one before it). */
  sessions: number
  /** sessions ÷ sessions of the step before; the first step against all visits. */
  conversion: number | null
  /** Visits that took the step before but not this one; for the first step, visits that never started the funnel. */
  dropped: number
  /** Median time from the step before (the first step: from the start of the visit). */
  medianMs: number | null
  /** Recent visits that stopped right before this step — the ones to replay. */
  droppedVisits: { session: string; startMs: number; version: string | null }[]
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

type SessionEvent = SessionEvents['events'][number]

/**
 * How far a visit went through a funnel: the event that took each step, in order. A step counts only after the one
 * before it (Metrica: "if any condition isn't met, all subsequent steps won't be completed"); events in between — other
 * pages, other actions, a repeat of an earlier step — do not break the sequence. One event takes one step at most.
 */
export function stepsTaken(goal: Extract<Goal, { kind: 'steps' }>, session: SessionEvents): SessionEvent[] {
  const taken: SessionEvent[] = []
  for (const event of session.events) {
    if (taken.length === goal.steps.length) break
    if (goal.steps[taken.length].conditions.some((c) => conditionMatches(c, event))) taken.push(event)
  }
  return taken
}

/** The events of this session that reached the goal — repeats within REPEAT_MS are one reach. */
export function reachEvents(goal: Goal, session: SessionEvents): SessionEvent[] {
  if (goal.kind === 'depth') {
    let views = 0
    for (const event of session.events) if (event.pageView && ++views === goal.depth) return [event]
    return []
  }
  if (goal.kind === 'steps') {
    // A funnel is reached once, by the event that took its last step.
    const taken = stepsTaken(goal, session)
    return taken.length === goal.steps.length ? [taken.at(-1)!] : []
  }
  const reached: SessionEvent[] = []
  for (const event of session.events) {
    if (!goal.conditions.some((c) => conditionMatches(c, event))) continue
    const last = reached.at(-1)
    if (last !== undefined && event.timestamp - last.timestamp < REPEAT_MS) continue
    reached.push(event)
  }
  return reached
}

/** When, in this session, the goal was reached. */
export function reachesIn(goal: Goal, session: SessionEvents): number[] {
  return reachEvents(goal, session).map((event) => event.timestamp)
}

interface GoalRecord { id: string; app: string; updated: number; revision: number; goal: Goal }

const GOALS: CollectionSchema = {
  key: ['id'],
  fields: { id: 'text', app: 'text', updated: 'integer', revision: 'integer', goal: 'json' },
  indexes: [['app', 'updated']],
}

const sameDefinition = (goal: Goal, definition: Omit<GoalInput, 'name'>) => {
  const { id: _id, version: _version, createdAt: _created, updatedAt: _updated, archived: _archived, name: _name, ...candidate } = goal
  return isDeepStrictEqual(candidate, definition)
}
const older = (a: Goal, b: Goal) => a.createdAt - b.createdAt || (a.id < b.id ? -1 : 1)

/**
 * Goals over the recorded sessions. The definitions are a Context of the `RecordStore` Strategy: every change is one
 * conditional write, never a transaction. The sessions are still read with SQL on the semantic file.
 */
export class SemanticGoals {
  private opened?: Promise<Collection<GoalRecord>>
  private store: RecordStore
  private readonly db: DatabaseSync
  private readonly now: () => number

  constructor(store: RecordStore, sessions: DatabaseSync, now: () => number = Date.now) {
    this.store = store
    this.db = sessions
    this.now = now
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collection<GoalRecord>> {
    const store = this.store
    this.opened ??= store.collection<GoalRecord>('product_goals', GOALS).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  async list(app?: string, archived = false): Promise<Goal[]> {
    return this.rows(app, archived)
  }

  private async rows(app?: string, archived = false): Promise<Goal[]> {
    const records = await (await this.open()).find({ ...(app === undefined ? {} : { where: { app } }), orderBy: [['updated', 'desc']] })
    return records.map((record) => record.goal).filter((goal) => archived || !goal.archived)
  }

  async get(id: string): Promise<Goal> {
    return (await this.read(id)).goal
  }

  private async read(id: string): Promise<GoalRecord> {
    const record = await (await this.open()).get({ id })
    if (!record) throw new CaptureError(404, 'goal not found')
    return record
  }

  async create(input: unknown): Promise<Goal> {
    return this.insert(parse(input))
  }

  /** Reuse a matching active definition when a board asks to track a goal. */
  async findOrCreate(input: unknown): Promise<{ goal: Goal; created: boolean }> {
    const parsed = parse(input)
    const { name: _name, ...definition } = parsed
    const existing = (await this.rows(parsed.app)).find((goal) => sameDefinition(goal, definition))
    if (existing) return { goal: existing, created: false }
    const goal = await this.insert(parsed)
    // A board turn at the same time may have made the same goal: the older one stays, this one goes.
    const [first] = (await this.rows(parsed.app)).filter((candidate) => sameDefinition(candidate, definition)).sort(older)
    if (first && first.id !== goal.id) {
      await (await this.open()).delete({ id: goal.id })
      return { goal: first, created: false }
    }
    return { goal, created: true }
  }

  private async insert(parsed: GoalInput): Promise<Goal> {
    const goals = await this.open()
    const full = () => new CaptureError(409, `an application has at most ${MAX_GOALS} goals`)
    const count = async () => Number((await goals.aggregate({ where: { app: parsed.app }, aggregate: { goals: { count: true } } }))[0].goals)
    if (await count() >= MAX_GOALS) throw full()
    const nowMs = this.now()
    const goal: Goal = { ...parsed, id: randomBytes(8).toString('hex'), version: 1, createdAt: nowMs, updatedAt: nowMs }
    await goals.insert({ id: goal.id, app: goal.app, updated: nowMs, revision: 1, goal })
    // Counted again after the insert: creates at the same time never leave more than the limit.
    if (await count() > MAX_GOALS) {
      await goals.delete({ id: goal.id })
      throw full()
    }
    return goal
  }

  /** Saves `change(current)` only over the revision it read; when another change came first, reads and applies again. */
  private async change(id: string, change: (current: Goal) => Goal): Promise<Goal> {
    for (;;) {
      const { revision, goal: current } = await this.read(id)
      const goal = change(current)
      if (await (await this.open()).update({ id, revision }, { revision: revision + 1, updated: goal.updatedAt, goal })) return goal
    }
  }

  /** New conditions make a new version: a report says which version it counted. */
  async update(id: string, input: unknown): Promise<Goal> {
    const parsed = parse(input)
    return this.change(id, (current) => {
      if (parsed.app !== current.app) throw new CaptureError(400, 'a goal stays with its application')
      return { ...parsed, id, version: current.version + 1, createdAt: current.createdAt, updatedAt: this.now(), ...(current.archived ? { archived: true } : {}) }
    })
  }

  /** Archived goals keep their definition but are not counted or listed (Metrica's archive). */
  async archive(id: string, archived: boolean): Promise<Goal> {
    return this.change(id, ({ archived: _, ...current }) => ({ ...current, ...(archived ? { archived: true as const } : {}), updatedAt: this.now() }))
  }

  async remove(id: string): Promise<void> {
    if (!await (await this.open()).delete({ id })) throw new CaptureError(404, 'goal not found')
  }

  /**
   * People's sessions of an application that started in [fromMs, toMs): sessions an automated browser recorded are not
   * visits. Each with its page views and actions in order.
   */
  async sessions(app: string, fromMs: number, toMs: number): Promise<SessionEvents[]> {
    const rows = this.db.prepare(`
      WITH started AS (
        SELECT session, min(timestamp) AS start FROM semantic_checkpoints WHERE app = ? GROUP BY session HAVING start >= ? AND start < ?
      )
      SELECT c.session, started.start, c.timestamp, browser.browser, json_extract(c.body, '$.appVersion') AS version,
        json_extract(c.body, '$.reason') AS reason, json_extract(c.body, '$.state.route') AS route,
        json_extract(c.body, '$.action.type') AS action, json_extract(c.body, '$.action.payload') AS payload,
        json_extract(c.body, '$.traceId') AS traceId, ${goalSignalColumns}
      FROM semantic_checkpoints c JOIN started USING (session)
      LEFT JOIN semantic_session_browsers browser ON browser.app = c.app AND browser.session = c.session
      WHERE c.app = ? AND NOT EXISTS (SELECT 1 FROM semantic_session_sources origin WHERE origin.app = c.app AND origin.session = c.session)
      ORDER BY c.session, c.seq`).all(app, fromMs, toMs, app)
    const sessions: SessionEvents[] = []
    const renderedReports = new Set<string>()
    for (const row of rows) {
      let current = sessions.at(-1)
      if (current?.session !== row.session) {
        current = { session: row.session as string, startMs: row.start as number, browser: (row.browser as string | null) ?? null, version: (row.version as string | null) ?? null, events: [] }
        sessions.push(current)
        renderedReports.clear()
      }
      const payload = typeof row.payload === 'string' ? safeJson(row.payload) : row.payload
      const event = { timestamp: row.timestamp as number, pageView: row.reason === 'initial' || row.reason === 'navigation', route: row.route as string, action: (row.action as string | null) ?? null, payload, traceId: typeof row.traceId === 'string' ? row.traceId : null }
      current.events.push(event)
      if (row.promptSent && event.action !== PROMPT_SENT) {
        current.events.push({ ...event, pageView: false, action: PROMPT_SENT, payload: null })
      }
      if (typeof row.renderedReport === 'string' && !renderedReports.has(row.renderedReport)) {
        renderedReports.add(row.renderedReport)
        if (event.action !== REPORT_RENDERED) {
          current.events.push({ ...event, pageView: false, action: REPORT_RENDERED, payload: null })
        }
      }
    }
    return sessions
  }

  measure(goal: Goal, visits: SessionEvents[]): number {
    return visits.reduce((converted, visit) => converted + Number(reachEvents(goal, visit).length > 0), 0)
  }

  /** The Conversions report: every goal of the application over [fromMs, toMs), the period before it, and buckets. */
  async conversions(app: string, fromMs: number, toMs: number, bucketMs: number): Promise<GoalResult[]> {
    const current = await this.sessions(app, fromMs, toMs)
    const before = await this.sessions(app, fromMs - (toMs - fromMs), fromMs)
    return (await this.rows(app)).map((goal) => resultOf(goal, current, before, fromMs, toMs, bucketMs))
  }

  /** One goal up close: its report row, conversion by version and by entry page, where it is reached, and its visits. */
  async detail(id: string, fromMs: number, toMs: number, bucketMs: number): Promise<GoalDetail> {
    const goal = await this.get(id)
    const current = await this.sessions(goal.app, fromMs, toMs)
    const before = await this.sessions(goal.app, fromMs - (toMs - fromMs), fromMs)
    const byVersion = new Map<string, { sessions: number; convertedSessions: number }>()
    const byEntry = new Map<string, { sessions: number; convertedSessions: number }>()
    const byPage = new Map<string, number>()
    const visits: GoalDetail['visits'] = []
    for (const session of current) {
      const reached = reachEvents(goal, session)
      const entry = normal(session.events[0]?.route ?? '/')
      for (const [map, key] of [[byVersion, session.version ?? 'unknown'], [byEntry, entry]] as const) {
        const row = map.get(key) ?? { sessions: 0, convertedSessions: 0 }
        row.sessions++
        if (reached.length) row.convertedSessions++
        map.set(key, row)
      }
      for (const event of reached) byPage.set(normal(event.route), (byPage.get(normal(event.route)) ?? 0) + 1)
      visits.push({ session: session.session, startMs: session.startMs, version: session.version, entry, pages: session.events.filter((e) => e.pageView).length, reached: reached.length > 0, firstReachMs: reached[0]?.timestamp ?? null })
    }
    const breakdown = (map: Map<string, { sessions: number; convertedSessions: number }>) => [...map]
      .map(([key, row]) => ({ key, ...row, conversion: rate(row.convertedSessions, row.sessions) }))
      .sort((a, b) => b.sessions - a.sessions || a.key.localeCompare(b.key))
    return {
      goal,
      result: resultOf(goal, current, before, fromMs, toMs, bucketMs),
      byVersion: breakdown(byVersion).map(({ key, ...row }) => ({ version: key, ...row })),
      byEntry: breakdown(byEntry).slice(0, 20).map(({ key, ...row }) => ({ route: key, ...row })),
      byPage: [...byPage].map(([route, reaches]) => ({ route, reaches })).sort((a, b) => b.reaches - a.reaches || a.route.localeCompare(b.route)).slice(0, 20),
      // Converted visits first, newest first: the ones worth replaying.
      visits: visits.sort((a, b) => Number(b.reached) - Number(a.reached) || b.startMs - a.startMs).slice(0, 50),
      ...(goal.kind === 'steps' ? { funnel: funnelOf(goal, current) } : {}),
    }
  }

  /** What the application records — page routes and action types, with how many sessions have them — for choosing goals. */
  async catalog(app: string, fromMs: number, toMs: number): Promise<{ routes: { route: string; views: number; sessions: number }[]; events: { type: string; count: number; sessions: number; fields: string[]; values: Record<string, (string | number | boolean)[]> }[] }> {
    const routes = new Map<string, { views: number; sessions: Set<string> }>()
    // Per event: its payload fields and, for each, how often each short value occurs — "channel: x, telegram, native".
    const events = new Map<string, { count: number; sessions: Set<string>; fields: Set<string>; values: Map<string, Map<string | number | boolean, number>> }>()
    for (const session of await this.sessions(app, fromMs, toMs)) {
      for (const event of session.events) {
        if (event.pageView) {
          const entry = routes.get(event.route) ?? { views: 0, sessions: new Set() }
          entry.views++
          entry.sessions.add(session.session)
          routes.set(event.route, entry)
        }
        if (event.action) {
          const entry = events.get(event.action) ?? { count: 0, sessions: new Set(), fields: new Set(), values: new Map() }
          entry.count++
          entry.sessions.add(session.session)
          if (event.payload && typeof event.payload === 'object') {
            for (const [key, value] of Object.entries(event.payload as Record<string, unknown>)) {
              if (key === 'label' || (!entry.fields.has(key) && entry.fields.size >= 10)) continue
              entry.fields.add(key)
              // Only short scalar values are worth offering as a condition (a venue, a channel), not ids or texts.
              if (!(typeof value === 'number' || typeof value === 'boolean' || (typeof value === 'string' && value.length <= 40))) continue
              const counts = entry.values.get(key) ?? new Map<string | number | boolean, number>()
              if (counts.size < 50 || counts.has(value)) counts.set(value, (counts.get(value) ?? 0) + 1)
              entry.values.set(key, counts)
            }
          }
          events.set(event.action, entry)
        }
      }
    }
    return {
      routes: [...routes].map(([route, e]) => ({ route, views: e.views, sessions: e.sessions.size })).sort((a, b) => b.sessions - a.sessions).slice(0, 200),
      events: [...events].map(([type, e]) => ({
        type, count: e.count, sessions: e.sessions.size, fields: [...e.fields],
        // The five most frequent values of each field.
        values: Object.fromEntries([...e.values].map(([field, counts]) => [field, [...counts].sort((a, b) => b[1] - a[1]).slice(0, 5).map(([value]) => value)])),
      })).sort((a, b) => b.sessions - a.sessions).slice(0, 200),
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

function resultOf(goal: Goal, current: SessionEvents[], before: SessionEvents[], fromMs: number, toMs: number, bucketMs: number): GoalResult {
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
}

const median = (values: number[]) => {
  if (!values.length) return null
  const sorted = [...values].sort((a, b) => a - b)
  const middle = Math.floor(sorted.length / 2)
  return sorted.length % 2 ? sorted[middle] : Math.round((sorted[middle - 1] + sorted[middle]) / 2)
}

/** The funnel report: per step, who got there, who dropped off just before it, and how long the step took. */
export function funnelOf(goal: Extract<Goal, { kind: 'steps' }>, sessions: SessionEvents[]): FunnelStep[] {
  const progress = sessions.map((session) => ({ session, taken: stepsTaken(goal, session) }))
  return goal.steps.map((step, k) => {
    const reached = progress.filter((p) => p.taken.length > k)
    const before = k === 0 ? progress : progress.filter((p) => p.taken.length > k - 1)
    const stopped = before.filter((p) => p.taken.length === k)
    const times = reached.map((p) => p.taken[k].timestamp - (k === 0 ? p.session.startMs : p.taken[k - 1].timestamp))
    return {
      name: step.name,
      sessions: reached.length,
      conversion: rate(reached.length, before.length),
      dropped: stopped.length,
      medianMs: median(times),
      droppedVisits: stopped.map((p) => ({ session: p.session.session, startMs: p.session.startMs, version: p.session.version }))
        .sort((a, b) => b.startMs - a.startMs).slice(0, 10),
    }
  })
}
