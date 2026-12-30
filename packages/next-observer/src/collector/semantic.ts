import { checkpoint, type SemanticCheckpoint, type SemanticSession, type SemanticSummary, type SemanticSessionSummary, type SemanticActivity, type SemanticTurn } from './semantic-types.js'
import { SemanticTaskJobs } from './semantic-task-jobs.js'
import { SemanticFeedbackStore } from './semantic-feedback.js'
import { SemanticGoals } from './semantic-goals.js'
import { extracted, goalSignals, isObject, member, PROMPT_SENT, REPORT_RENDERED } from './semantic-goal-signals.js'
import type { SessionGoalSource } from '../boards/session-goal.js'
import type { RecordedTraffic, RecordedVisits, RecordedVisitsBucket } from './overview.js'
import { CaptureError } from './run-manifest.js'
import type { Collection, CollectionSchema, RecordStore, Value, Where } from '../storage/record-store.js'
import { SqliteRecordStore } from '../storage/sqlite-record-store.js'

/** At most `length` characters of a value, as SQLite's `substr(json_extract(…))` gave them: by code points, a non-text value as its text. */
function cut(value: unknown, length: number): string | null {
  const text = extracted(value)
  return text === null ? null : Array.from(String(text)).slice(0, length).join('')
}

export const MAX_CHECKPOINT_BYTES = 64 * 1024
function validateStructure(payload: unknown) {
  const pending = [{ value: payload, depth: 0 }]
  let count = 0
  while (pending.length) {
    const { value, depth } = pending.pop()!
    if (++count > 20_000 || depth > 25) throw new CaptureError(413, 'semantic payload exceeds structure limits')
    if (!value || typeof value !== 'object') continue
    for (const [key, child] of Object.entries(value)) {
      if (!Array.isArray(value) && /(?:password|passwd|secret|token|cookie|authorization|apikey|privatekey|credentials)/i.test(key.replace(/[^a-z]/gi, ''))) {
        throw new CaptureError(400, 'semantic payload contains a restricted field')
      }
      pending.push({ value: child, depth: depth + 1 })
    }
  }
}

/** One recorded checkpoint. `body` is the checkpoint as posted; the other fields are what the reads filter on. */
interface CheckpointRecord {
  app: string
  session: string
  seq: number
  id: string
  timestamp: number
  /** The session's first checkpoint's timestamp. */
  sessionStart: number
  /** The session's browser and automation mark, on every checkpoint of the session once known. */
  browser: string | null
  automated: boolean
  route: string
  interaction: boolean
  /** The interaction's prompt when it is text. */
  prompt: string | null
  components: number
  body: string
}

const CHECKPOINTS: CollectionSchema = {
  key: ['app', 'session', 'seq'],
  fields: {
    app: 'text', session: 'text', seq: 'integer', id: 'text', timestamp: 'integer', sessionStart: 'integer',
    browser: 'text', automated: 'boolean', route: 'text', interaction: 'boolean', prompt: 'text', components: 'integer', body: 'text',
  },
  unique: [['app', 'session', 'id']],
  indexes: [['timestamp'], ['app', 'sessionStart']],
}

/**
 * Semantic sessions and what is made of them, all on one `RecordStore`: the one the Client chose, or, given a path, an
 * SQLite file of their own (`--semantic-db`).
 */
export class SemanticStore {
  private readonly records: RecordStore
  /** The store opened for a path: this one closes it. A store the Client gave stays with the Client. */
  private readonly own?: RecordStore
  private opened?: Promise<Collection<CheckpointRecord>>
  readonly product: SemanticFeedbackStore
  readonly jobs: SemanticTaskJobs
  /** Goals over the recorded sessions (product analytics). */
  readonly goals: SemanticGoals

  constructor(store: string | RecordStore) {
    const records = typeof store === 'string' ? (this.own = SqliteRecordStore.open(store)) : store
    this.records = records
    this.jobs = new SemanticTaskJobs(records)
    this.goals = new SemanticGoals(records, () => this.checkpoints())
    this.product = new SemanticFeedbackStore(records, (app, session, id) => this.read(app, session, id))
  }

  async close(): Promise<void> { await this.own?.close() }

  /** A checkpoint validated as `append` would, without storing it. */
  parse(raw: string): SemanticCheckpoint {
    if (Buffer.byteLength(raw) > MAX_CHECKPOINT_BYTES) throw new CaptureError(413, 'semantic checkpoint exceeds 64 KiB')
    let input: unknown
    try { input = JSON.parse(raw) } catch { throw new CaptureError(400, 'invalid semantic JSON') }
    validateStructure(input)
    const result = checkpoint.safeParse(input)
    if (!result.success) throw new CaptureError(400, 'invalid semantic checkpoint')
    const value = result.data
    const components = new Map(value.state.components.map((entry) => [entry.id, entry]))
    if (components.size !== value.state.components.length) throw new CaptureError(400, 'duplicate semantic component id')
    for (const entry of components.values()) {
      const visited = new Set([entry.id])
      let parent = entry.parentId
      while (parent) {
        const ancestor = components.get(parent)
        if (!ancestor || visited.has(parent)) throw new CaptureError(400, 'invalid semantic component hierarchy')
        visited.add(parent)
        parent = ancestor.parentId
      }
    }
    return value
  }

  /** `automated`: the browser that recorded it is driven by automation — the session is kept, marked as not a person. */
  async append(raw: string, browser?: string, automated = false): Promise<SemanticCheckpoint> {
    if (browser !== undefined && !/^[0-9a-f]{64}$/.test(browser)) throw new CaptureError(400, 'invalid browser identifier')
    const value = this.parse(raw)
    const checkpoints = await this.checkpoints()
    const place = { app: value.app, session: value.sessionId }
    // A checkpoint already stored under this id is the same one posted again, or a conflict.
    const stored = async () => {
      const [existing] = await checkpoints.find({ where: { ...place, id: value.id }, limit: 1 })
      if (existing && existing.body !== raw) throw new CaptureError(409, 'checkpoint id already exists with different content')
      return existing
    }
    // The session's marks: the ones it already has win over the ones posted now (the first browser of a session stays).
    const marks = (known?: CheckpointRecord) => ({ browser: known?.browser ?? browser ?? null, automated: !!known?.automated || automated })
    let existing = await stored()
    let session = marks(existing)
    if (!existing) {
      const previous = value.sequence > 1 ? await checkpoints.get({ ...place, seq: value.sequence - 1 }) : undefined
      if (value.previousId !== (previous?.id ?? null) || (value.sequence > 1 && !previous)) {
        throw new CaptureError(409, 'checkpoint predecessor is missing or stale')
      }
      if (value.sequence > 500) throw new CaptureError(413, 'session checkpoint limit reached')
      session = marks(previous)
      const prompt = value.interaction?.prompt
      const inserted = await checkpoints.insert({
        ...place, seq: value.sequence, id: value.id, timestamp: value.timestamp, sessionStart: previous?.sessionStart ?? value.timestamp,
        ...session, route: value.state.route, interaction: !!value.interaction, prompt: typeof prompt === 'string' ? prompt : null,
        components: value.state.components.length, body: raw,
      })
      if (!inserted) {
        // Another writer took this place or this id first: the same checkpoint is fine, anything else is stale.
        existing = await stored()
        if (!existing) throw new CaptureError(409, 'checkpoint predecessor is missing or stale')
        session = marks(existing)
      }
    }
    // A mark known now is on every checkpoint of the session, the ones written before it arrived too.
    if (session.browser) await checkpoints.update({ ...place, browser: { isNull: true } }, { browser: session.browser })
    if (session.automated) await checkpoints.update({ ...place, automated: false }, { automated: true })
    return value
  }

  private checkpoints(): Promise<Collection<CheckpointRecord>> {
    this.opened ??= this.records.collection<CheckpointRecord>('session_checkpoints', CHECKPOINTS)
    return this.opened
  }

  /** Sessions and browsers are counted per application, then summed: an id is an application's own. */
  async recordedVisits(fromMs: number, toMs: number, app?: string): Promise<RecordedVisits> {
    const checkpoints = await this.checkpoints()
    const where: Where = { timestamp: { gte: fromMs, lte: toMs }, ...(app === undefined ? {} : { app }) }
    const visits = { sessions: { countDistinct: 'session' }, browsers: { countDistinct: 'browser' } } as const
    const all = await checkpoints.aggregate({ where, groupBy: ['app'], aggregate: visits })
    const anonymous = await checkpoints.aggregate({ where: { ...where, browser: { isNull: true } }, groupBy: ['app'], aggregate: visits })
    const sum = (rows: Record<string, Value>[], field: string) => rows.reduce((total, row) => total + Number(row[field]), 0)
    return { sessions: sum(all, 'sessions'), browsers: sum(all, 'browsers'), sessionsWithoutBrowser: sum(anonymous, 'sessions') }
  }

  async recordedApplications(): Promise<string[]> {
    const rows = await (await this.checkpoints()).aggregate({ groupBy: ['app'], aggregate: {}, orderBy: [['app', 'asc']] })
    return rows.map((row) => row.app as string)
  }

  async recordedTraffic(fromMs: number, toMs: number, buckets: number, { app, endExclusive = false }: { app?: string; endExclusive?: boolean } = {}): Promise<RecordedTraffic> {
    const durationMs = toMs - fromMs
    const bucketMs = durationMs / buckets
    const previousFromMs = fromMs - durationMs
    // Capture timestamps are integer milliseconds. The shared boundary belongs to the current period.
    const previousToMs = Math.ceil(fromMs) - 1
    const currentToMs = endExclusive ? Math.ceil(toMs) - 1 : toMs
    return {
      ...await this.recordedVisits(fromMs, currentToMs, app),
      previous: await this.recordedVisits(previousFromMs, previousToMs, app),
      series: await this.visitSeries(fromMs, currentToMs, buckets, bucketMs, app),
      previousSeries: await this.visitSeries(previousFromMs, previousToMs, buckets, bucketMs, app),
    }
  }

  /** The window's end is `toMs`, not the end of the last bucket: an exclusive end is one millisecond before it. */
  private async visitSeries(fromMs: number, toMs: number, buckets: number, bucketMs: number, app?: string): Promise<RecordedVisitsBucket[]> {
    const series = Array.from({ length: buckets }, (_, bucket) => ({
      startMs: fromMs + bucket * bucketMs, sessions: 0, browsers: 0,
    }))
    const rows = await (await this.checkpoints()).aggregate({
      where: { timestamp: { lte: toMs }, ...(app === undefined ? {} : { app }) },
      bucket: { field: 'timestamp', fromMs, sizeMs: bucketMs, count: buckets },
      groupBy: ['app'],
      aggregate: { sessions: { countDistinct: 'session' }, browsers: { countDistinct: 'browser' } },
    })
    for (const row of rows) {
      const bucket = series[Number(row.bucket)]
      if (bucket) {
        bucket.sessions += Number(row.sessions)
        bucket.browsers += Number(row.browsers)
      }
    }
    return series
  }

  async list(offset: number): Promise<SemanticSession[]> {
    const rows = await (await this.checkpoints()).aggregate({
      groupBy: ['app', 'session'], aggregate: { count: { count: true }, updatedAt: { max: 'timestamp' } },
      orderBy: [['updatedAt', 'desc'], ['app', 'asc'], ['session', 'asc']], limit: 50, offset,
    })
    return rows.map((row) => ({ app: row.app as string, sessionId: row.session as string, count: Number(row.count), updatedAt: Number(row.updatedAt) }))
  }

  /** `traffic`: 'people' — sessions without a source mark; 'automated' — the ones an automated browser recorded. */
  async sessionIndex({ offset, app, session, since, query, traffic }: {
    offset: number; app?: string; session?: string; since?: number; query?: string; traffic?: 'people' | 'automated'
  }): Promise<{ sessions: SemanticSessionSummary[]; nextOffset: number | null }> {
    const checkpoints = await this.checkpoints()
    const where: Where = {
      ...(app === undefined ? {} : { app }),
      ...(session === undefined ? {} : { session }),
      ...(traffic === undefined ? {} : { automated: traffic === 'automated' }),
    }
    const text = query || undefined
    const rows = await checkpoints.aggregate({
      where,
      groupBy: ['app', 'session'],
      aggregate: {
        count: { count: true }, startedAt: { min: 'timestamp' }, updatedAt: { max: 'timestamp' },
        automated: { count: true, where: { automated: true } },
        ...(text ? { matches: { count: true, or: [{ session: { contains: text } }, { prompt: { contains: text } }, { route: { contains: text } }] } } : {}),
      },
      having: { updatedAt: { gte: since ?? 0 }, ...(text ? { matches: { gt: 0 } } : {}) },
      orderBy: [['updatedAt', 'desc'], ['app', 'asc'], ['session', 'asc']],
      limit: 51, offset,
    })
    const page = rows.slice(0, 50)
    const key = (...parts: Value[]) => JSON.stringify(parts)
    const places = page.map((row) => ({ app: row.app as string, session: row.session as string }))
    // The first text prompt of each session, then the first, the latest and that checkpoint of each, without bodies:
    // sequence numbers start at 1 with no gaps, so the latest is the count.
    const prompts = places.length
      ? await checkpoints.aggregate({ where: { prompt: { isNull: false } }, or: places, groupBy: ['app', 'session'], aggregate: { seq: { min: 'seq' } } })
      : []
    const promptSeq = new Map(prompts.map((row) => [key(row.app, row.session), Number(row.seq)]))
    const wanted = page.map((row) => {
      const seq = promptSeq.get(key(row.app, row.session))
      return { app: row.app, session: row.session, seq: { in: [1, Number(row.count), ...(seq === undefined ? [] : [seq])] } }
    })
    const details = wanted.length
      ? await checkpoints.aggregate({ or: wanted, groupBy: ['app', 'session', 'seq', 'id', 'route', 'prompt'], aggregate: {} })
      : []
    const at = new Map(details.map((row) => [key(row.app, row.session, Number(row.seq)), row]))
    const feedback = new Map((await this.product.counts(places)).map((row) => [key(row.app, row.session), row.count]))
    const sessions = page.map((row): SemanticSessionSummary => {
      const count = Number(row.count)
      const seq = promptSeq.get(key(row.app, row.session))
      const prompt = seq === undefined ? undefined : at.get(key(row.app, row.session, seq))?.prompt
      return {
        app: row.app as string, sessionId: row.session as string, count,
        startedAt: Number(row.startedAt), updatedAt: Number(row.updatedAt),
        firstRoute: at.get(key(row.app, row.session, 1))?.route as string,
        // As SQLite's substr: 200 characters, not UTF-16 units.
        firstPrompt: typeof prompt === 'string' ? Array.from(prompt).slice(0, 200).join('') : null,
        latestCheckpointId: at.get(key(row.app, row.session, count))?.id as string,
        feedbackCount: feedback.get(key(row.app, row.session)) ?? 0,
        source: Number(row.automated) > 0 ? 'automated' : null,
      }
    })
    return { sessions, nextOffset: rows.length > page.length ? offset + page.length : null }
  }

  async activity(app: string, session: string, offset: number): Promise<SemanticActivity[]> {
    const rows = await (await this.checkpoints()).find({ where: { app, session }, orderBy: [['seq', 'asc']], limit: 50, offset })
    const points = rows.map((row) => ({ row, body: JSON.parse(row.body) as SemanticCheckpoint }))
    const feedback = await this.product.onCheckpoints(app, session, points.filter(({ body }) => body.reason === 'feedback').map(({ row }) => row.id))
    return points.map(({ row, body }): SemanticActivity => {
      const { reason, interaction, action, state, traceId, incomplete } = body
      const report = state.components.find((component) => component.type === 'studio-report')
      const generated = state.generatedUi?.status
      const prompt = cut(interaction?.prompt, 280)
      const response = cut(interaction?.response, 280)
      const item = reason === 'feedback' ? feedback.get(row.id) : undefined
      const building = extracted(member(report?.data, 'building'))
      const kind = reason === 'feedback' ? 'feedback'
        : interaction?.status === 'failed' || generated === 'failed' ? 'failure'
          : response !== null ? 'reply'
            : prompt !== null ? 'prompt'
              : reason === 'action' && action && action.type !== 'view-changed' ? 'action'
                : building === 1 || generated === 'generated' || generated === 'attempted' ? 'building'
                  : isObject(member(report?.data, 'spec')) || generated === 'committed' ? 'render'
                    : reason === 'initial' || reason === 'navigation' ? 'page' : 'state'
      const expected = item ? cut(item.desired, 200) : null
      const summary = (item ? cut(item.problem, 200) : null) ?? response ?? prompt ?? cut(member(action?.payload, 'label'), 200)
        ?? cut(member(member(report?.data, 'spec'), 'title'), 200) ?? cut(member(report?.props, 'title'), 200)
      return {
        id: row.id, sequence: row.seq, timestamp: row.timestamp, reason, route: state.route, kind,
        ...(traceId ? { traceId } : {}), ...(incomplete ? { incomplete: true } : {}),
        ...(summary === null ? {} : { summary }), ...(expected ? { expected } : {}),
      }
    })
  }

  /** Only countable routes and event identifiers are sent to the board model. */
  async goalEvidence({ app, session, checkpoint }: SessionGoalSource) {
    const checkpoints = await this.checkpoints()
    const where = { app, session }
    const recent = await checkpoints.find({ where, orderBy: [['seq', 'desc']], limit: 100 })
    const earlier = recent.length === 100
      ? (await checkpoints.find({ where, orderBy: [['seq', 'asc']], limit: 40 })).filter((row) => row.seq < recent.at(-1)!.seq)
      : []
    const [focus] = checkpoint ? await checkpoints.find({ where: { ...where, id: checkpoint }, limit: 1 }) : []
    if (recent.length === 0 || (checkpoint && !focus)) return undefined
    const signal = (row: CheckpointRecord) => {
      const body = JSON.parse(row.body) as SemanticCheckpoint
      const { promptSent, renderedReport } = goalSignals(body)
      return {
        checkpoint: row.id,
        sequence: row.seq,
        route: row.route.split('?')[0],
        pageView: body.reason === 'initial' || body.reason === 'navigation',
        events: [...new Set([body.action?.type, promptSent ? PROMPT_SENT : null, renderedReport ? REPORT_RENDERED : null]
          .filter((name): name is string => typeof name === 'string'))],
      }
    }
    const seen = new Set<string>()
    const candidates = [...earlier, ...recent.reverse()].map(signal).filter(({ pageView, route, events }) => {
      if (!pageView && !events.length) return false
      const key = JSON.stringify([pageView, route, events])
      if (seen.has(key)) return false
      seen.add(key)
      return true
    })
    return { selected: focus && signal(focus), candidates: candidates.slice(0, 40), limited: recent.length === 100 || candidates.length > 40 }
  }

  async timeline(app: string, session: string, offset: number): Promise<SemanticSummary[]> {
    const rows = await (await this.checkpoints()).find({ where: { app, session }, orderBy: [['seq', 'desc']], limit: 50, offset })
    return rows.map(({ id, seq, timestamp, route, body }) => {
      const { reason, traceId, incomplete } = JSON.parse(body) as SemanticCheckpoint
      return { id, sequence: seq, timestamp, reason, route, ...(traceId ? { traceId } : {}), ...(incomplete ? { incomplete: true } : {}) }
    }) as SemanticSummary[]
  }

  async interactions(app: string, session: string, offset: number): Promise<SemanticTurn[]> {
    const rows = await (await this.checkpoints()).find({ where: { app, session, interaction: true }, orderBy: [['seq', 'asc']], limit: 50, offset })
    return rows.map(({ id, seq, route, body }) => ({
      checkpointId: id, sequence: seq, route, interaction: (JSON.parse(body) as SemanticCheckpoint).interaction!,
    })) as SemanticTurn[]
  }

  async stateAt(app: string, session: string, checkpointId: string): Promise<SemanticCheckpoint> {
    const selected = await this.read(app, session, checkpointId)
    if (selected.state.components.length || !selected.interaction) return selected
    const [row] = await (await this.checkpoints()).find({
      where: { app, session, seq: { lte: selected.sequence }, route: selected.state.route, components: { gt: 0 } },
      orderBy: [['seq', 'desc']], limit: 1,
    })
    return row ? JSON.parse(row.body) as SemanticCheckpoint : selected
  }

  async read(app: string, session: string, checkpointId?: string): Promise<SemanticCheckpoint> {
    const where = { app, session, ...(checkpointId === undefined ? {} : { id: checkpointId }) }
    const [row] = await (await this.checkpoints()).find({ where, orderBy: [['seq', 'desc']], limit: 1 })
    if (!row) throw new CaptureError(404, 'semantic checkpoint not found')
    return JSON.parse(row.body) as SemanticCheckpoint
  }
}
