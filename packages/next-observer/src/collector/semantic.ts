import { DatabaseSync } from 'node:sqlite'
import { checkpoint, type SemanticCheckpoint, type SemanticSession, type SemanticSummary, type SemanticSessionSummary, type SemanticActivity, type SemanticTurn } from './semantic-types.js'
import { SemanticTaskJobs } from './semantic-task-jobs.js'
import { SemanticFeedbackStore } from './semantic-feedback.js'
import { SemanticGoals } from './semantic-goals.js'
import { goalSignalColumns, PROMPT_SENT, REPORT_RENDERED } from './semantic-goal-signals.js'
import type { SessionGoalSource } from '../boards/session-goal.js'
import type { RecordedTraffic, RecordedVisits, RecordedVisitsBucket } from './overview.js'
import { CaptureError } from './run-manifest.js'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'
import { SqliteRecordStore } from '../storage/sqlite-record-store.js'
import { tableSql } from '../storage/sqlite-sql.js'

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
  components: number
  body: string
}

const CHECKPOINTS: CollectionSchema = {
  key: ['app', 'session', 'seq'],
  fields: {
    app: 'text', session: 'text', seq: 'integer', id: 'text', timestamp: 'integer', sessionStart: 'integer',
    browser: 'text', automated: 'boolean', route: 'text', interaction: 'boolean', components: 'integer', body: 'text',
  },
  unique: [['app', 'session', 'id']],
  indexes: [['timestamp'], ['app', 'sessionStart']],
}

export class SemanticStore {
  private readonly db: DatabaseSync
  private readonly records: RecordStore
  private opened?: Promise<Collection<CheckpointRecord>>
  readonly product: SemanticFeedbackStore
  readonly jobs: SemanticTaskJobs
  /** Goals over the recorded sessions (product analytics). */
  readonly goals: SemanticGoals

  constructor(path: string) {
    this.db = new DatabaseSync(path)
    this.db.function('semantic_contains', { deterministic: true }, (value, query) => (
      typeof value === 'string' && typeof query === 'string' && value.toLowerCase().includes(query)
    ) ? 1 : 0)
    this.db.exec(`
      PRAGMA busy_timeout = 2000;
      CREATE TABLE IF NOT EXISTS semantic_session_browsers (
        app TEXT NOT NULL, session TEXT NOT NULL, browser TEXT NOT NULL,
        PRIMARY KEY (app, session)
      );
      -- Sessions that were not a person. 'automated': the browser said it is driven by automation (navigator.webdriver).
      CREATE TABLE IF NOT EXISTS semantic_session_sources (
        app TEXT NOT NULL, session TEXT NOT NULL, kind TEXT NOT NULL CHECK (kind IN ('automated')),
        PRIMARY KEY (app, session)
      );
    `)
    // Moved collections share this connection, so the SQL below that is not moved yet sees them. While both are here,
    // the semantic code opens no RecordStore transaction: SQL run on `db` meanwhile would run inside it.
    const records = SqliteRecordStore.over(this.db)
    // Made now, as the store would make it: the SQL below reads it before any checkpoint is written.
    for (const sql of tableSql('session_checkpoints', CHECKPOINTS)) this.db.exec(sql)
    this.records = records
    this.jobs = new SemanticTaskJobs(records)
    this.goals = new SemanticGoals(records, this.db)
    this.product = new SemanticFeedbackStore(records, (app, session, id) => this.read(app, session, id))
  }

  close() { this.db.close() }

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
    if (!await stored()) {
      const previous = value.sequence > 1 ? await checkpoints.get({ ...place, seq: value.sequence - 1 }) : undefined
      if (value.previousId !== (previous?.id ?? null) || (value.sequence > 1 && !previous)) {
        throw new CaptureError(409, 'checkpoint predecessor is missing or stale')
      }
      if (value.sequence > 500) throw new CaptureError(413, 'session checkpoint limit reached')
      const inserted = await checkpoints.insert({
        ...place, seq: value.sequence, id: value.id, timestamp: value.timestamp, sessionStart: previous?.sessionStart ?? value.timestamp,
        browser: null, automated: false, route: value.state.route, interaction: !!value.interaction, components: value.state.components.length, body: raw,
      })
      // Another writer took this place or this id first: the same checkpoint is fine, anything else is stale.
      if (!inserted && !await stored()) throw new CaptureError(409, 'checkpoint predecessor is missing or stale')
    }
    // The first browser and automation mark of a session win.
    if (browser !== undefined) {
      this.db.prepare(`INSERT INTO semantic_session_browsers VALUES (?, ?, ?)
        ON CONFLICT (app, session) DO NOTHING`).run(value.app, value.sessionId, browser)
    }
    if (automated) {
      this.db.prepare(`INSERT INTO semantic_session_sources VALUES (?, ?, 'automated')
        ON CONFLICT (app, session) DO NOTHING`).run(value.app, value.sessionId)
    }
    // ...and are on every checkpoint of the session, the ones written before they were known too.
    const known = this.db.prepare('SELECT browser FROM semantic_session_browsers WHERE app = ? AND session = ?').get(value.app, value.sessionId)
    if (known) await checkpoints.update({ ...place, browser: { isNull: true } }, { browser: known.browser as string })
    if (this.db.prepare('SELECT 1 FROM semantic_session_sources WHERE app = ? AND session = ?').get(value.app, value.sessionId)) {
      await checkpoints.update({ ...place, automated: false }, { automated: true })
    }
    return value
  }

  private checkpoints(): Promise<Collection<CheckpointRecord>> {
    this.opened ??= this.records.collection<CheckpointRecord>('session_checkpoints', CHECKPOINTS)
    return this.opened
  }

  async recordedVisits(fromMs: number, toMs: number, app?: string): Promise<RecordedVisits> {
    const row = this.db.prepare(`
      WITH active AS (
        SELECT app, session FROM session_checkpoints
        WHERE timestamp BETWEEN ? AND ? AND (? IS NULL OR app = ?) GROUP BY app, session
      ), identified AS (
        SELECT active.app, browser.browser FROM active
        LEFT JOIN semantic_session_browsers browser USING (app, session)
      )
      SELECT count(*) AS sessions, count(*) - count(browser) AS sessionsWithoutBrowser,
        (SELECT count(*) FROM (SELECT DISTINCT app, browser FROM identified WHERE browser IS NOT NULL)) AS browsers
      FROM identified
    `).get(fromMs, toMs, app ?? null, app ?? null)
    return {
      sessions: Number(row?.sessions),
      browsers: Number(row?.browsers),
      sessionsWithoutBrowser: Number(row?.sessionsWithoutBrowser),
    }
  }

  async recordedApplications(): Promise<string[]> {
    return this.db.prepare('SELECT DISTINCT app FROM session_checkpoints ORDER BY app').all().map((row) => row.app as string)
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
      series: this.visitSeries(fromMs, currentToMs, buckets, bucketMs, app),
      previousSeries: this.visitSeries(previousFromMs, previousToMs, buckets, bucketMs, app),
    }
  }

  private visitSeries(fromMs: number, toMs: number, buckets: number, bucketMs: number, app?: string): RecordedVisitsBucket[] {
    const series = Array.from({ length: buckets }, (_, bucket) => ({
      startMs: fromMs + bucket * bucketMs, sessions: 0, browsers: 0,
    }))
    const rows = this.db.prepare(`
      WITH active AS (
        SELECT min(?, CAST((checkpoint.timestamp - ?) / ? AS INTEGER)) AS bucket,
          checkpoint.app, checkpoint.session
        FROM session_checkpoints checkpoint WHERE checkpoint.timestamp BETWEEN ? AND ? AND (? IS NULL OR checkpoint.app = ?)
        GROUP BY bucket, checkpoint.app, checkpoint.session
      )
      SELECT bucket, count(*) AS sessions, count(DISTINCT active.app || ':' || browser.browser) AS browsers
      FROM active LEFT JOIN semantic_session_browsers browser USING (app, session) GROUP BY bucket
    `).all(buckets - 1, fromMs, bucketMs, fromMs, toMs, app ?? null, app ?? null)
    for (const row of rows) {
      const bucket = series[Number(row.bucket)]
      if (bucket) {
        bucket.sessions = Number(row.sessions)
        bucket.browsers = Number(row.browsers)
      }
    }
    return series
  }

  async list(offset: number): Promise<SemanticSession[]> {
    return this.db.prepare(`SELECT app, session AS sessionId, count(*) AS count, max(timestamp) AS updatedAt
      FROM session_checkpoints GROUP BY app, session ORDER BY updatedAt DESC, app, session LIMIT 50 OFFSET ?`).all(offset) as unknown as SemanticSession[]
  }

  /** `traffic`: 'people' — sessions without a source mark; 'automated' — the ones an automated browser recorded. */
  async sessionIndex({ offset, app, session, since, query, traffic }: {
    offset: number; app?: string; session?: string; since?: number; query?: string; traffic?: 'people' | 'automated'
  }): Promise<{ sessions: SemanticSessionSummary[]; nextOffset: number | null }> {
    const term = query?.toLowerCase() || null
    await this.product.ready()
    const rows = this.db.prepare(`
      WITH recent AS (
        SELECT source.app, source.session, count(*) AS count,
          min(source.timestamp) AS startedAt, max(source.timestamp) AS updatedAt
        FROM session_checkpoints source
        WHERE (? IS NULL OR source.app = ?) AND (? IS NULL OR source.session = ?)
          AND (? IS NULL OR (? = 'automated') = EXISTS (SELECT 1 FROM semantic_session_sources origin
            WHERE origin.app = source.app AND origin.session = source.session))
        GROUP BY source.app, source.session
        HAVING max(source.timestamp) >= ? AND (
          ? IS NULL OR semantic_contains(source.session, ?) OR EXISTS (
            SELECT 1 FROM session_checkpoints match
            WHERE match.app = source.app AND match.session = source.session
            AND (semantic_contains(json_extract(match.body, '$.interaction.prompt'), ?)
              OR semantic_contains(json_extract(match.body, '$.state.route'), ?))
          )
        )
        ORDER BY updatedAt DESC, source.app, source.session LIMIT 51 OFFSET ?
      )
      SELECT recent.app, recent.session AS sessionId, recent.count, recent.startedAt, recent.updatedAt,
        (SELECT json_extract(body, '$.state.route') FROM session_checkpoints
          WHERE app = recent.app AND session = recent.session ORDER BY seq LIMIT 1) AS firstRoute,
        (SELECT substr(json_extract(body, '$.interaction.prompt'), 1, 200) FROM session_checkpoints
          WHERE app = recent.app AND session = recent.session AND json_type(body, '$.interaction.prompt') = 'text'
          ORDER BY seq LIMIT 1) AS firstPrompt,
        (SELECT id FROM session_checkpoints
          WHERE app = recent.app AND session = recent.session ORDER BY seq DESC LIMIT 1) AS latestCheckpointId,
        (SELECT count(*) FROM product_feedback WHERE app = recent.app AND session = recent.session) AS feedbackCount,
        origin.kind AS source
      FROM recent LEFT JOIN semantic_session_sources origin ON origin.app = recent.app AND origin.session = recent.session
      ORDER BY recent.updatedAt DESC, recent.app, recent.session
    `).all(app ?? null, app ?? null, session ?? null, session ?? null, traffic ?? null, traffic ?? null, since ?? 0, term, term, term, term, offset)
    const sessions = rows.slice(0, 50) as unknown as SemanticSessionSummary[]
    return { sessions, nextOffset: rows.length > sessions.length ? offset + sessions.length : null }
  }

  async activity(app: string, session: string, offset: number): Promise<SemanticActivity[]> {
    await this.product.ready()
    const rows = this.db.prepare(`
      WITH page AS (
        SELECT * FROM session_checkpoints WHERE app = ? AND session = ? ORDER BY seq LIMIT 50 OFFSET ?
      ), projected AS (
        SELECT id, seq AS sequence, timestamp,
          json_extract(body, '$.reason') AS reason, json_extract(body, '$.state.route') AS route,
          json_extract(body, '$.traceId') AS traceId, json_extract(body, '$.incomplete') AS incomplete,
          substr(json_extract(body, '$.interaction.prompt'), 1, 280) AS prompt,
          substr(json_extract(body, '$.interaction.response'), 1, 280) AS response,
          json_extract(body, '$.interaction.status') AS status,
          json_extract(body, '$.state.generatedUi.status') AS generatedStatus,
          json_extract(body, '$.action.type') AS actionType,
          substr(json_extract(body, '$.action.payload.label'), 1, 200) AS actionLabel,
          CASE WHEN json_extract(body, '$.reason') = 'feedback' THEN (
            SELECT json_object('problem', substr(json_extract(item.feedback, '$.problem'), 1, 200),
              'desired', substr(json_extract(item.feedback, '$.desired'), 1, 200)) FROM product_feedback item
            WHERE item.app = page.app AND item.session = page.session AND item.checkpoint = page.id LIMIT 1
          ) END AS feedback,
          (SELECT item.value FROM json_each(body, '$.state.components') item
            WHERE json_extract(item.value, '$.type') = 'studio-report' LIMIT 1) AS report
        FROM page
      )
      SELECT id, sequence, timestamp, reason, route, traceId, incomplete,
        CASE WHEN reason = 'feedback' THEN 'feedback'
          WHEN status = 'failed' OR generatedStatus = 'failed' THEN 'failure'
          WHEN response IS NOT NULL THEN 'reply'
          WHEN prompt IS NOT NULL THEN 'prompt'
          WHEN reason = 'action' AND actionType IS NOT NULL AND actionType <> 'view-changed' THEN 'action'
          WHEN json_extract(report, '$.data.building') = 1 OR generatedStatus IN ('generated', 'attempted') THEN 'building'
          WHEN json_type(report, '$.data.spec') = 'object' OR generatedStatus = 'committed' THEN 'render'
          WHEN reason IN ('initial', 'navigation') THEN 'page'
          ELSE 'state'
        END AS kind,
        json_extract(feedback, '$.desired') AS expected,
        coalesce(json_extract(feedback, '$.problem'), response, prompt, actionLabel, substr(json_extract(report, '$.data.spec.title'), 1, 200),
          substr(json_extract(report, '$.props.title'), 1, 200)) AS summary
      FROM projected ORDER BY sequence
    `).all(app, session, offset)
    return rows.map(({ traceId, incomplete, summary, expected, ...row }) => ({
      ...row, ...(traceId ? { traceId } : {}), ...(incomplete ? { incomplete: true } : {}),
      ...(summary === null ? {} : { summary }), ...(expected ? { expected } : {}),
    })) as SemanticActivity[]
  }

  /** Only countable routes and event identifiers are sent to the board model. */
  async goalEvidence({ app, session, checkpoint }: SessionGoalSource) {
    const select = `SELECT c.id, c.seq, json_extract(c.body, '$.reason') AS reason,
      json_extract(c.body, '$.state.route') AS route, json_extract(c.body, '$.action.type') AS action,
      ${goalSignalColumns} FROM session_checkpoints c WHERE c.app = ? AND c.session = ?`
    const recent = this.db.prepare(`${select} ORDER BY c.seq DESC LIMIT 100`).all(app, session)
    const earlier = recent.length === 100
      ? this.db.prepare(`${select} ORDER BY c.seq LIMIT 40`).all(app, session).filter((row) => Number(row.seq) < Number(recent.at(-1)?.seq))
      : []
    const focus = checkpoint ? this.db.prepare(`${select} AND c.id = ?`).get(app, session, checkpoint) : undefined
    if (recent.length === 0 || (checkpoint && !focus)) return undefined
    const signal = (row: typeof recent[number]) => ({
      checkpoint: String(row.id),
      sequence: Number(row.seq),
      route: String(row.route).split('?')[0],
      pageView: row.reason === 'initial' || row.reason === 'navigation',
      events: [...new Set([row.action, row.promptSent ? PROMPT_SENT : null, row.renderedReport ? REPORT_RENDERED : null]
        .filter((name): name is string => typeof name === 'string'))],
    })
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
