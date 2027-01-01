import { AlertError, type TelegramAlerts } from '../alerts/telegram.js'
import type { UsageScope } from '../settings/types.js'
import type { TelemetrySettings } from '../settings/telemetry.js'
// OTLP/HTTP collector + query API. Node built-ins only.
//   POST /v1/metrics                OTLP Sum/Gauge/Histogram ingest (JSON/protobuf, optional gzip)
//   GET  /api/performance/metrics     raw retained metric points; per-point histogram quantile bounds
//   POST /v1/traces                 OTLP ingest: application/json or application/x-protobuf, optionally gzip
//   GET  /health
//   GET  /api/services
//   GET  /api/traces?service&operation&exactOperation&minDurationMs&hasError&fromMs&toMs&limit
//   GET  /api/traces/:traceId
//   GET  /api/operations?service&operation&fromMs&toMs
//   GET  /api/overview?windowMs&service&toMs   dashboard: requests by status class, latency, errors, top routes
//   GET  /api/operation?operation&service&windowMs&toMs   one operation: overview, latency histogram, two speeds, versions
//   GET  /api/defects?windowMs&service&toMs   errors grouped by where they originated and their message
//   GET  /api/checks                { checks, nowMs, rule, investigates }: scheduled checks from observe.checks.ts with their latest results
//   POST /api/checks/run            { name } → { started, reason? }: one run now, outside the timer (same origin only)
//   GET  /api/regression?service&sinceMinutes   { regression }: the latest version vs the previous one, or null
//   GET  /api/chat                  { enabled, mode, budget }: budget = investigations the observer may still start on its own
//   POST /api/chat                  { question, sessionId? } → NDJSON stream of ChatEvent (status, step…, card…, report | error | stopped); closing the request stops the investigation
//   POST /api/chat/stop             { turnId } → stops an investigation the observer started on its own
//   GET  /api/chat/history          { seq, turns }: every chat turn so far — questions asked and the observer's own investigations
//   GET  /api/chat/events           SSE: proactive turns (detector anomaly → investigation), recent ones replayed on connect
//   GET|POST /api/boards…           boards: live pages of blocks (see src/boards/routes.ts)
//   GET  /api/analytics/goals/:id/traces?fromMs&toMs   the goal next to its traces: by version, cohorts by failures, funnel drop-offs
//   GET  /api/analytics/goals?app    goals of an application;  POST /api/analytics/goals  create;  POST /api/analytics/goals/:id  { action: update|archive|restore|delete, goal? }
//   GET  /api/analytics/conversions?app&fromMs&toMs   the Conversions report (needs --semantic-db)
//   GET  /api/analytics/catalog?app&fromMs&toMs       routes and action types the application records, for choosing goals
//   GET  /*                         the UI (dist/ui) with SPA fallback
import { createHash, timingSafeEqual } from 'node:crypto'
import { createServer, type IncomingMessage, type Server, type ServerResponse } from 'node:http'
import type { AddressInfo } from 'node:net'
import { fileURLToPath } from 'node:url'
import { questionFor, type Anomaly, type AnomalyDetector } from '../debug/detector.js'
import { createAgentQueries } from '../debug/queries.js'
import { findRegression } from '../debug/regression.js'
import { createBoardRoutes } from '../boards/routes.js'
import { BoardError } from '../boards/spec.js'
import { Boards } from '../boards/store.js'
import { SqliteRecordStore } from '../storage/sqlite-record-store.js'
import type { ChatEvent, ChatHandler, ProactiveEvent } from './chat.js'
import { withoutObserveTransport } from './observe-transport.js'
import { ChatHistory } from './chat-history.js'
import { InvestigationBudget, MAX_WAITING } from './budget.js'
import { gunzipSync } from 'node:zlib'
import { CHECK_HEADER, type CheckRunner } from '../checks/runner.js'
import { CHECK_RULE, type CheckRule, type CheckRunStart, type ChecksReport } from '../checks/types.js'
import { decodeOtlpJson } from './decode.js'
import type { PerformanceReports } from './performance-reports.js'
import { RunCapture } from './capture.js'
import { CaptureError, RUN_SCHEMA, type RunMetadata } from './run-manifest.js'
import { decodeOtlpMetrics } from './metric-decode.js'
import { protobufToOtlpMetrics } from './metric-protobuf.js'
import { histogramQuantiles } from './metric-query.js'
import { MemoryMetricStorage } from './metric-storage.js'
import type { MetricDecodeLimits, MetricStorageAdapter } from './metric-types.js'
import { encodeOtlpError, otlpErrorStatus } from './otlp-response.js'
import { OtlpValidationError, type TraceDecodeLimits } from './otlp-validation.js'
import { protobufToOtlpJson } from './protobuf.js'
import { computeDefects } from './defects.js'
import { MemoryStorage } from './memory-storage.js'
import { computeOperation } from './operation.js'
import { computeOverview } from './overview.js'
import { jobResult, taskAction, type TaskClaim, type TaskWorkflow } from './semantic-task-workflow-types.js'
import { semanticReplayOrigin } from './semantic-replay-origin.js'
import { goalTraces } from './goal-traces.js'
import { DAY_MS, MAX_OVERVIEW_WINDOW_MS } from './overview-window.js'
import type { SemanticStore } from './semantic.js'
import { serveUi } from './static.js'
import type { InstallationRegistration } from '../registration/client.js'
import { RegistrationError } from '../registration/protocol.js'
import { flowFilters } from '../settings/n8n-flow-report.js'
import type { N8nSettings } from '../settings/n8n.js'
import type { N8nFailure } from '../settings/n8n-flow-types.js'
import type { MqttSettings } from '../settings/mqtt.js'
import type { IngestRejections } from '../settings/ingest-status.js'
import type { IngestKeys } from '../settings/ingest-keys.js'
import { SettingsError, type AiSettings } from '../settings/ai.js'
import type { Env } from '../agents/model.js'
import type { OwnerAuthStore } from '../auth/owner-store.js'
import { loopbackHost, OwnerAuthError, ownerCookie, ownerToken, ownerTransport, safeReturnTo } from '../auth/protocol.js'
import type { NormalizedSpan, StorageAdapter } from './types.js'
import type { BaseLlm } from '@google/adk'


const OVERVIEW_DEFAULT_WINDOW_MS = 15 * 60_000
const OVERVIEW_BUCKETS = 30

export interface CollectorOptions {
  /**
   * Default true. False (serverless): no server, no port, no timers, no n8n sync and no MQTT; requests come through
   * `Collector.handle`.
   */
  listen?: boolean
  /** Default 4318 (standard OTLP/HTTP port). 0 = random free port. */
  port?: number
  host?: string
  storage?: StorageAdapter
  /** When set, ingest requires a matching `x-api-key` header. */
  apiKey?: string
  /**
   * Password for the UI, the query API and the chat (HTTP Basic Auth, any user name) — what people open in a browser.
   * Ingest keeps its x-api-key, /health stays open for uptime checks.
   */
  ownerAuth?: OwnerAuthStore
  standaloneOwnerSetup?: boolean
  registration?: InstallationRegistration
  /** Public origin of the cookie-authenticated UI, including scheme and port. */
  publicUrl?: string
  uiPassword?: string
  /** Default 10 MB. */
  maxBodyBytes?: number
  /** Bounds decoded traces as well as protobuf parsing. */
  traceLimits?: TraceDecodeLimits
  metricLimits?: MetricDecodeLimits
  /** Opt-in local run archives, independent of bounded live stores. */
  capture?: RunCapture
  /** Opt-in SQLite store for semantic checkpoints. */
  semantic?: SemanticStore
  semanticReplayUrl?: string
  taskWorkflow?: { app: string; githubRepo?: string; workerKey: string }
  /** Read-only external analysis reports with verified artifact/run associations. */
  performanceReports?: PerformanceReports
  /** Separate from span storage; false disables metric ingest/query. Default bounded MemoryMetricStorage. */
  metricStorage?: MetricStorageAdapter | false
  /** Built UI to serve at /. Default: the package's dist/ui. `false` disables it. */
  uiDir?: string | false
  /** Agents answering /api/chat (the CLI always provides them); absent → chat disabled. */
  chat?: { mode: 'mock' | 'real'; handle: ChatHandler }
  /** Watches ingested spans; on an anomaly pushes it to /api/chat/events and, with `chat`, investigates on its own. */
  detector?: Pick<AnomalyDetector, 'observe' | 'check'>
  /** How often the detector window is checked. Default 5 s. */
  detectorIntervalMs?: number
  /** How many investigations the observer starts on its own per period. Default 5 per 60 min. */
  budget?: InvestigationBudget
  /** Boards (src/boards). Default: kept in memory. */
  boards?: Boards
  /** The model that builds boards from what a person writes; absent → boards are built by hand and pinned from the chat. */
  boardModel?: BaseLlm | string
  aiSettings?: AiSettings
  /** n8n connections, sync and Flows; used only with `ownerAuth`. */
  n8n?: N8nSettings
  /** MQTT broker connections and their heartbeats; used only with `ownerAuth`. */
  mqtt?: MqttSettings
  alerts?: TelegramAlerts
  /** Telemetry refused for its ingest key, for Settings → Connect your app; used only with `ownerAuth`. */
  ingestRejections?: IngestRejections
  /** Ingest keys the owner creates in Settings, accepted next to `apiKey`; used only with `ownerAuth`. */
  ingestKeys?: IngestKeys
  telemetry?: TelemetrySettings
  activateAi?: (env: Env) => Promise<() => void>
  /** Scheduled checks (observe.checks.ts) whose results /api/checks reports; absent → none configured. */
  checks?: Pick<CheckRunner, 'list'> & Partial<Pick<CheckRunner, 'isCheckTrace' | 'checkOf' | 'runNow'>> & { /** Checks that keep failing, as anomalies; taken on the detector's timer. */ anomalies?: () => Anomaly[]; /** The thresholds behind `anomalies`, for the Checks page. */ rule?: CheckRule; manage?: (action: unknown) => Promise<void>; playwrightSpecs?: () => string[]; playwrightUploads?: boolean }
}

const REPLAY_EVENTS = 200

const CHAT_DISABLED = 'chat is disabled: this collector was started without agents'
const MAX_QUESTION = 2000

const DEFAULT_UI_DIR = fileURLToPath(new URL('../ui/', import.meta.url))

export interface Collector {
  /** `''` and `0` with `listen: false`. */
  url: string
  port: number
  storage: StorageAdapter
  metricStorage?: MetricStorageAdapter
  /** Answers one request: the routing and the error answers of the server. */
  handle(req: IncomingMessage, res: ServerResponse): void
  /**
   * One round of what the timers run (the detector's check, an n8n sync, the goal alerts every 60 s), for an observer
   * without timers; resolves when it and the investigations it started are done.
   */
  background(): Promise<void>
  close(): Promise<void>
}

class HttpError extends Error {
  constructor(
    readonly status: number,
    message: string,
  ) {
    super(message)
  }
}

// Constant-time comparison of the given password with the configured one (hashing first makes the lengths equal).
function passwordMatches(header: string | undefined, password: string): boolean {
  const match = /^Basic\s+(.+)$/i.exec(header ?? '')
  if (!match) return false
  const decoded = Buffer.from(match[1], 'base64').toString('utf8')
  const given = decoded.slice(decoded.indexOf(':') + 1)
  const digest = (s: string) => createHash('sha256').update(s).digest()
  return decoded.includes(':') && timingSafeEqual(digest(given), digest(password))
}

const CORS = {
  'access-control-allow-origin': '*',
  'access-control-allow-methods': 'GET, POST, OPTIONS',
  'access-control-allow-headers': 'content-type, content-encoding, x-api-key, x-observe-run-id',
}

function send(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { ...CORS, 'content-type': 'application/json' }).end(JSON.stringify(body))
}

function readBody(req: IncomingMessage, limit: number): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    let size = 0
    let tooLarge = false
    const chunks: Buffer[] = []
    // Past the limit we keep draining without buffering, so the 413 response can still be delivered.
    req.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > limit) tooLarge = true
      else chunks.push(chunk)
    })
    req.on('end', () => {
      if (tooLarge) reject(new HttpError(413, `body exceeds ${limit} bytes`))
      else resolve(Buffer.concat(chunks))
    })
    req.on('error', reject)
  })
}

function numberParam(params: URLSearchParams, name: string): number | undefined {
  const raw = params.get(name)
  if (raw === null || raw === '') return undefined
  const n = Number(raw)
  if (Number.isNaN(n)) throw new HttpError(400, `${name} must be a number`)
  return n
}

function booleanParam(params: URLSearchParams, name: string): boolean | undefined {
  const raw = params.get(name)
  if (raw === null || raw === '') return undefined
  if (raw !== 'true' && raw !== 'false') throw new HttpError(400, `${name} must be true or false`)
  return raw === 'true'
}

const stringParam = (params: URLSearchParams, name: string) => params.get(name) || undefined

function sendSemantic(res: ServerResponse, status: number, body: unknown) {
  res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' }).end(JSON.stringify(body))
}

function semanticOffset(q: URLSearchParams) {
  const offset = numberParam(q, 'offset') ?? 0
  if (!Number.isSafeInteger(offset) || offset < 0) throw new HttpError(400, 'offset must be a nonnegative integer')
  return offset
}

async function semanticBody(req: IncomingMessage, limit: number): Promise<string> {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
  const raw = await readBody(req, limit)
  try { return new TextDecoder('utf-8', { fatal: true }).decode(raw) }
  catch { throw new HttpError(400, 'invalid semantic JSON encoding') }
}

function parseSemanticJson(raw: string): unknown {
  try { return JSON.parse(raw) }
  catch { throw new HttpError(400, 'invalid semantic JSON') }
}

/**
 * What the app's own server reaches with the ingest key (its proxy for the page's recorder): record a checkpoint, read
 * one session back for replay, leave feedback. Listing sessions, tasks and the rest stays behind the UI password.
 */
function appSemanticRoute(method: string | undefined, path: string): boolean {
  if (method === 'POST') return path === '/api/semantic/sessions' || /^\/api\/semantic\/feedback(?:\/[A-Za-z0-9._-]{1,100})?$/.test(path)
  return method === 'GET' && /^\/api\/semantic\/sessions\/[A-Za-z0-9._-]{1,100}\/[A-Za-z0-9._-]{1,100}(?:\/.*)?$/.test(path)
}

export async function startCollector(options: CollectorOptions = {}): Promise<Collector> {
  const uiDir = options.uiDir ?? DEFAULT_UI_DIR
  const ownerAuth = options.ownerAuth
  const ownerHost = options.host ?? '127.0.0.1'
  const registration = options.registration
  const n8n = ownerAuth ? options.n8n : undefined
  const mqtt = ownerAuth ? options.mqtt : undefined
  const mcpKeys = ownerAuth?.mcpKeys()
  const alerts = ownerAuth ? options.alerts : undefined
  if (registration && !ownerAuth) throw new Error('Free registration requires owner authentication.')
  const ownerOrigin = ownerAuth ? ownerTransport(ownerHost, options.publicUrl, options.apiKey) : undefined
  const alertOrigin = () => ownerOrigin ?? `http://${ownerHost === '::1' ? '[::1]' : ownerHost}:${port}`
  const secureOwnerCookie = ownerOrigin?.startsWith('https://') ?? false
  const publicSetupHost = secureOwnerCookie && ownerOrigin && options.standaloneOwnerSetup
    ? new URL(ownerOrigin).host : undefined
  // Semantic sessions are what real visitors did. Off this machine they are written only with the ingest key and read
  // only with the UI password — both must be set.
  if (options.semantic && !['127.0.0.1', '::1'].includes(options.host ?? '127.0.0.1') && !(options.apiKey && (options.uiPassword || ownerAuth))) {
    throw new Error('semantic recording on a non-loopback host needs both an ingest key (--api-key) and a UI password (--ui-password)')
  }
  const replayOrigin = semanticReplayOrigin(options.semanticReplayUrl)
  const storage: StorageAdapter = options.storage ?? new MemoryStorage()
  const metricStorage = options.metricStorage === false ? undefined : options.metricStorage ?? new MemoryMetricStorage()
  const maxBodyBytes = options.maxBodyBytes ?? 10 * 1024 * 1024
  const boards = options.boards ?? new Boards(SqliteRecordStore.open(':memory:'))
  const sources = { storage, now: Date.now, checks: () => options.checks?.list() ?? [], checkOf: (traceId: string) => options.checks?.checkOf?.(traceId), goals: options.semantic?.goals, recordedApplications: async () => await options.semantic?.recordedApplications() ?? [], flows: n8n?.flows }
  // The builder pulls in the agent framework: loaded only when there is a model to run it.
  const createBuilder = options.boardModel || options.aiSettings ? (await import('../boards/builder.js')).createBoardBuilder : undefined
  const busyBoards = new Set<string>()
  let lastModel: CollectorOptions['boardModel']
  let builder: ReturnType<NonNullable<typeof createBuilder>> | undefined
  const boardRoutes = createBoardRoutes({
    boards, ...sources, usage: options.aiSettings,
    get builder() {
      const model = options.boardModel
      if (model !== lastModel) {
        lastModel = model
        builder = model && createBuilder ? createBuilder({ boards, sources, model, busyBoards, goalEvidence: async source => options.semantic?.goalEvidence(source) }) : undefined
      }
      return builder
    },
  })
  const recordInvestigation = <T>(id: string, question: string, run: () => T) =>
    options.aiSettings ? options.aiSettings.run('investigations', id, question, run) : run()

  async function ingest(req: IncomingMessage, res: ServerResponse, signal: 'traces' | 'metrics') {
    // A key is needed once OBSERVE_API_KEY is set or the owner has created one; either kind passes.
    const sent = req.headers['x-api-key']
    const keyed = Boolean(options.apiKey) || await options.ingestKeys?.required()
    if (keyed && !(options.apiKey && sent === options.apiKey) && !await options.ingestKeys?.accepts(sent)) {
      await options.ingestRejections?.record(sent === undefined ? 'missing' : 'wrong')
      throw new HttpError(401, 'invalid x-api-key')
    }
    if (signal === 'metrics' && !metricStorage) throw new HttpError(503, 'metric ingestion is disabled')
    const type = req.headers['content-type'] ?? ''
    const protobuf = /^application\/(x-)?protobuf(?:;|$)/i.test(type)
    if (!protobuf && !/^application\/json(?:;|$)/i.test(type)) {
      throw new HttpError(415, `unsupported content-type "${type}": send OTLP as application/json or application/x-protobuf`)
    }
    const encoding = (req.headers['content-encoding'] ?? 'identity').toLowerCase()
    if (encoding !== 'identity' && encoding !== 'gzip') throw new HttpError(415, `unsupported content-encoding "${encoding}": use gzip or none`)
    let body = await readBody(req, maxBodyBytes)
    if (encoding === 'gzip') {
      try {
        // The limit applies after decompression too — a small gzip body must not expand into gigabytes.
        body = gunzipSync(body, { maxOutputLength: maxBodyBytes })
      } catch (error) {
        const tooLarge = (error as NodeJS.ErrnoException).code === 'ERR_BUFFER_TOO_LARGE'
        throw new HttpError(tooLarge ? 413 : 400, tooLarge ? `body exceeds ${maxBodyBytes} bytes after gzip` : 'body is not valid gzip')
      }
    }
    let payload: unknown
    const limits = signal === 'traces' ? options.traceLimits : options.metricLimits
    try {
      payload = protobuf
        ? signal === 'traces' ? protobufToOtlpJson(body, limits) : protobufToOtlpMetrics(body, limits)
        : JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(body))
    } catch {
      throw new HttpError(400, protobuf ? `body is not a valid OTLP protobuf Export${signal === 'traces' ? 'Trace' : 'Metrics'}ServiceRequest` : 'body is not valid JSON')
    }
    const run = req.headers['x-observe-run-id']
    if (run !== undefined) {
      if (!options.capture) throw new HttpError(503, 'run capture is disabled')
      if (typeof run !== 'string') throw new HttpError(400, 'invalid x-observe-run-id')
      // Apply configured protocol limits before the archive's independent replay validation.
      if (signal === 'metrics') decodeOtlpMetrics(payload, options.metricLimits)
      else decodeOtlpJson(payload, options.traceLimits)
      // Tagged requests belong exclusively to this run, never to another run or the live detector.
      await options.capture.ingest(run, signal, protobuf ? 'protobuf' : 'json', body)
    } else if (signal === 'metrics') {
      await metricStorage!.insertMetrics(decodeOtlpMetrics(payload, options.metricLimits))
    } else {
      const spans = withoutObserveTransport(decodeOtlpJson(payload, options.traceLimits))
      const inserted = storage.insertSpansOnce ? await storage.insertSpansOnce(spans) : await storage.insertSpans(spans).then(() => spans)
      // Cold starts and the observer's own checks are stored, but do not train the anomaly detector.
      options.detector?.observe(inserted.filter((s) => !storage.isColdStart(s) && !options.checks?.isCheckTrace?.(s.traceId)))
    }
    // OTLP answers in the request's format; an empty ExportTraceServiceResponse is zero bytes in protobuf.
    if (protobuf) res.writeHead(200, { ...CORS, 'content-type': 'application/x-protobuf' }).end()
    else send(res, 200, {})
  }

  // --- proactive: detector → SSE broadcast → investigation, one at a time ---
  const subscribers = new Set<ServerResponse>()
  const recent: ProactiveEvent[] = []
  // Every turn of the chat — asked or started here — so that a reloaded page finds them again.
  const history = new ChatHistory()
  let seq = 0
  const broadcast = (message: Omit<ProactiveEvent, 'seq'>) => {
    history.start({ id: message.turnId, proactive: true, startedAtMs: message.event.type === 'anomaly' ? message.event.anomaly.detectedAtMs : Date.now(), running: options.chat !== undefined })
    history.add(message.turnId, message.event)
    const envelope: ProactiveEvent = { seq: ++seq, ...message }
    recent.push(envelope)
    if (recent.length > REPLAY_EVENTS) recent.shift()
    const line = `data: ${JSON.stringify(envelope)}\n\n`
    // A queued investigation can outlive close(): never write to an ended response.
    for (const res of subscribers) if (!res.writableEnded) res.write(line)
  }
  let investigations = Promise.resolve()
  /** Investigations the observer started itself and that are queued or running — each can be stopped by its turn id. */
  const proactive = new Map<string, AbortController>()
  let asked = 0
  const budget = options.budget ?? new InvestigationBudget()
  const onAnomalies = () => {
    for (const anomaly of [...(options.detector?.check() ?? []), ...(options.checks?.anomalies?.() ?? [])]) {
      const turnId = anomaly.id
      broadcast({ turnId, event: { type: 'anomaly', anomaly } })
      if (alerts) {
        void alerts.incident(anomaly, alertOrigin()).catch(() => console.warn('[next-observer] could not initialize an incident alert'))
      }
      if (!options.chat) continue
      const chat = options.chat
      // The queue is looked at first: an anomaly turned away because enough are waiting must not use up the budget.
      const reason = proactive.size > MAX_WAITING ? 'queue' : budget.take(anomaly.type, Date.now()) ? undefined : 'budget'
      if (reason) {
        broadcast({ turnId, event: { type: 'noted', reason, budget: budget.state(Date.now()) } })
        continue
      }
      const controller = new AbortController()
      proactive.set(turnId, controller)
      // Queued: two investigations at once would double the model load and interleave in the UI.
      const question = questionFor(anomaly)
      investigations = investigations
        .then(() =>
          recordInvestigation(turnId, question, () => chat.handle({ question, signal: controller.signal }, (event) => {
            // Already told to everyone by the stop request itself; and nothing of a stopped turn is news after that.
            if (!controller.signal.aborted) broadcast({ turnId, event })
          })).catch((error: unknown) => {
            if (!controller.signal.aborted) broadcast({ turnId, event: { type: 'error', message: error instanceof Error ? error.message : String(error) } })
          }),
        )
        .finally(() => proactive.delete(turnId))
    }
  }

  function events(req: IncomingMessage, res: ServerResponse) {
    res.writeHead(200, { ...CORS, 'content-type': 'text/event-stream; charset=utf-8', 'cache-control': 'no-cache', connection: 'keep-alive' })
    res.write(': connected\n\n')
    for (const envelope of recent) res.write(`data: ${JSON.stringify(envelope)}\n\n`)
    subscribers.add(res)
    req.on('close', () => subscribers.delete(res))
  }

  async function chat(req: IncomingMessage, res: ServerResponse) {
    if (!options.chat) throw new HttpError(503, CHAT_DISABLED)
    let body: { question?: unknown; sessionId?: unknown; turnId?: unknown }
    try {
      body = JSON.parse((await readBody(req, 64 * 1024)).toString('utf8'))
    } catch (error) {
      if (error instanceof HttpError) throw error
      throw new HttpError(400, 'body is not valid JSON')
    }
    const question = typeof body?.question === 'string' ? body.question.trim() : ''
    if (!question) throw new HttpError(400, 'question is required')
    if (question.length > MAX_QUESTION) throw new HttpError(400, `question is longer than ${MAX_QUESTION} characters`)
    const sessionId = body.sessionId
    if (sessionId !== undefined && (typeof sessionId !== 'string' || !/^[\w-]{1,100}$/.test(sessionId))) {
      throw new HttpError(400, 'sessionId must be 1–100 characters of letters, digits, _ or -')
    }
    // The page names its turn, so that the copy it gets back from the history is recognised as the same one.
    if (body.turnId !== undefined && (typeof body.turnId !== 'string' || !/^[\w-]{1,100}$/.test(body.turnId))) {
      throw new HttpError(400, 'turnId must be 1–100 characters of letters, digits, _ or -')
    }
    const turnId = body.turnId !== undefined && !history.has(body.turnId) ? body.turnId : `q-${Date.now()}-${++asked}`
    history.start({ id: turnId, question, proactive: false, startedAtMs: Date.now() })

    // One JSON event per line, flushed as the agents work — the UI shows each step live.
    res.writeHead(200, { ...CORS, 'content-type': 'application/x-ndjson; charset=utf-8', 'cache-control': 'no-cache' })
    const emit = (event: ChatEvent) => {
      history.add(turnId, event)
      if (!res.writableEnded) res.write(JSON.stringify(event) + '\n')
    }
    // The asker closing the connection (the Stop button, a closed tab) stops the investigation: nobody reads the answer.
    const controller = new AbortController()
    const onClose = () => {
      if (!res.writableEnded) controller.abort()
    }
    res.on('close', onClose)
    try {
      const handler = options.chat.handle
      await recordInvestigation(turnId, question, () => handler({ question, ...(sessionId ? { sessionId } : {}), signal: controller.signal }, emit))
    } catch (error) {
      emit({ type: 'error', message: error instanceof Error ? error.message : String(error) })
    } finally {
      res.off('close', onClose)
      history.end(turnId)
    }
    res.end()
  }

  /** Stops an investigation the observer started on its own; one that is still queued never starts. */
  async function stopProactive(req: IncomingMessage, res: ServerResponse) {
    let body: { turnId?: unknown }
    try {
      body = JSON.parse((await readBody(req, 4096)).toString('utf8'))
    } catch (error) {
      if (error instanceof HttpError) throw error
      throw new HttpError(400, 'body is not valid JSON')
    }
    const turnId = typeof body?.turnId === 'string' ? body.turnId : ''
    const controller = proactive.get(turnId)
    if (!controller) throw new HttpError(404, 'no such investigation is running')
    const already = controller.signal.aborted
    controller.abort()
    // Said at once: an investigation still waiting in the queue would otherwise look alive until its turn came.
    // The handler's own `stopped`, when the queue gets to it, changes nothing for a turn that has already ended.
    if (!already) broadcast({ turnId, event: { type: 'stopped' } })
    send(res, 200, { stopped: true })
  }

  /**
   * "Run now" on the Checks page: { name } starts one run outside the timer. Same-origin only — the API answers with
   * CORS *, and a page elsewhere must not be able to start browser runs on this host.
   */
  async function runCheckNow(req: IncomingMessage, res: ServerResponse) {
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) throw new HttpError(403, 'expected same origin')
    if (!options.checks?.runNow) throw new HttpError(404, 'no checks are configured')
    let body: { name?: unknown }
    try {
      body = JSON.parse((await readBody(req, 4096)).toString('utf8'))
    } catch (error) {
      if (error instanceof HttpError) throw error
      throw new HttpError(400, 'body is not valid JSON')
    }
    if (typeof body?.name !== 'string' || body.name === '') throw new HttpError(400, 'name is required')
    const start: CheckRunStart = options.checks.runNow(body.name)
    send(res, start.started ? 202 : start.reason?.startsWith('no check') ? 404 : 409, start)
  }

  async function manageChecks(req: IncomingMessage, res: ServerResponse) {
    if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) throw new HttpError(403, 'expected same origin')
    if (!options.checks?.manage) throw new HttpError(404, 'test management is unavailable')
    const maxBytes = options.checks.playwrightUploads ? 6 * 1024 * 1024 + 4096 : 64 * 1024
    const body = parseSemanticJson((await readBody(req, maxBytes)).toString('utf8'))
    try {
      await options.checks.manage(body)
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code) throw new HttpError(500, 'could not save the test configuration')
      throw new HttpError(400, (error as Error).message)
    }
    send(res, 200, { updated: true })
  }

  /**
   * Product analytics: goals over the recorded sessions (src/collector/semantic-goals.ts). Behind the UI password like the
   * rest of /api; changes are same-origin only.
   */
  async function analytics(req: IncomingMessage, res: ServerResponse, pathname: string, q: URLSearchParams) {
    if (!options.semantic) throw new HttpError(404, 'product analytics counts recorded sessions: start the observer with --semantic-db')
    const goals = options.semantic.goals
    if (req.method === 'POST') {
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) throw new HttpError(403, 'expected same origin')
      const body = parseSemanticJson(await semanticBody(req, 32 * 1024)) as Record<string, unknown> | null
      if (pathname === '/api/analytics/goals') return sendSemantic(res, 201, await goals.create(body))
      const one = /^\/api\/analytics\/goals\/([0-9a-f]{16})$/.exec(pathname)
      if (!one || !body) throw new HttpError(404, 'not found')
      if (body.action === 'update') return sendSemantic(res, 200, await goals.update(one[1], body.goal))
      if (body.action === 'archive' || body.action === 'restore') return sendSemantic(res, 200, await goals.archive(one[1], body.action === 'archive'))
      if (body.action === 'delete') {
        await goals.remove(one[1])
        return sendSemantic(res, 200, { deleted: one[1] })
      }
      throw new HttpError(400, 'action is update, archive, restore or delete')
    }
    if (req.method !== 'GET') throw new HttpError(404, 'not found')
    if (pathname === '/api/analytics/apps') return sendSemantic(res, 200, await options.semantic.recordedApplications())
    const app = stringParam(q, 'app')
    if (pathname === '/api/analytics/goals') return sendSemantic(res, 200, await goals.list(app, booleanParam(q, 'archived') ?? false))
    const detail = /^\/api\/analytics\/goals\/([0-9a-f]{16})(\/traces)?$/.exec(pathname)
    if (!app && !detail) throw new HttpError(400, 'app is required')
    const toMs = numberParam(q, 'toMs') ?? Date.now()
    const fromMs = numberParam(q, 'fromMs') ?? toMs - DAY_MS
    if (!Number.isSafeInteger(fromMs) || !Number.isSafeInteger(toMs) || fromMs >= toMs || toMs - fromMs > 400 * DAY_MS) throw new HttpError(400, 'fromMs and toMs: a period of at most 400 days')
    // Hours for up to two days, days beyond: a chart of 24–48 bars, or one per day.
    const bucketMs = toMs - fromMs <= 2 * DAY_MS ? 3_600_000 : DAY_MS
    // The technical side reads traces: asked for apart from the goal, so the goal's page does not wait for it.
    if (detail?.[2]) return sendSemantic(res, 200, { fromMs, toMs, ...(await goalTraces(goals, storage, detail[1], fromMs, toMs)) })
    if (detail) return sendSemantic(res, 200, { fromMs, toMs, bucketMs, ...await goals.detail(detail[1], fromMs, toMs, bucketMs) })
    if (pathname === '/api/analytics/catalog') return sendSemantic(res, 200, await goals.catalog(app!, fromMs, toMs))
    if (pathname === '/api/analytics/conversions') return sendSemantic(res, 200, { app, fromMs, toMs, bucketMs, goals: await goals.conversions(app!, fromMs, toMs, bucketMs) })
    throw new HttpError(404, 'not found')
  }

  function isDirectLocalSetup(req: IncomingMessage): boolean {
    if (!options.standaloneOwnerSetup || ownerOrigin || !['127.0.0.1', '::1'].includes(ownerHost)
      || req.socket.remoteAddress !== ownerHost || !loopbackHost(req.headers.host)) return false
    const port = req.headers.host?.match(/:(\d+)$/)?.[1]
    if (Number(port ?? 80) !== req.socket.localPort) return false
    return !Object.keys(req.headers).some((name) =>
      name === 'forwarded' || name === 'via' || name.startsWith('x-forwarded-'))
  }

  function canSetUpWithoutCode(req: IncomingMessage): boolean {
    if (isDirectLocalSetup(req)) return true
    if (!publicSetupHost || !ownerAuth?.setupCode || req.headers.host !== publicSetupHost
      || req.headers['x-forwarded-proto'] !== 'https') return false
    const peer = req.socket.remoteAddress
    return peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1'
  }

  function ownerRequestOrigin(req: IncomingMessage): string | undefined {
    return ownerOrigin ?? (loopbackHost(req.headers.host) ? `http://${req.headers.host}` : undefined)
  }

  async function ownerAction(req: IncomingMessage, res: ServerResponse, pathname: string, token: string | undefined) {
    if (!ownerAuth) throw new HttpError(404, 'owner authentication is disabled')
    const origin = ownerRequestOrigin(req)
    if (!origin || req.headers.origin !== origin) throw new HttpError(403, 'expected same origin')
    if (req.method !== 'POST') throw new HttpError(405, 'expected POST')
    if (pathname === '/api/auth/logout') {
      await ownerAuth.signOut(token)
      res.setHeader('Set-Cookie', ownerCookie(undefined, secureOwnerCookie))
      return send(res, 200, { signedIn: false })
    }
    if (pathname !== '/api/auth/setup' && pathname !== '/api/auth/login') throw new HttpError(404, 'not found')
    if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
    const body = parseSemanticJson((await readBody(req, 4096)).toString('utf8')) as Record<string, unknown> | null
    if (!body || typeof body !== 'object' || Array.isArray(body)) throw new HttpError(400, 'expected a JSON object')
    try {
      const session = pathname === '/api/auth/setup'
        ? await ownerAuth.setup(body.code ?? (canSetUpWithoutCode(req) ? ownerAuth.setupCode : undefined), body.email, body.password, token)
        : await ownerAuth.signIn(body.email, body.password, token)
      res.setHeader('Set-Cookie', ownerCookie(session, secureOwnerCookie))
      return send(res, 200, { destination: safeReturnTo(body.returnTo) })
    } catch (error) {
      if (error instanceof OwnerAuthError) throw new HttpError(error.status, error.message)
      throw error
    }
  }

  async function registrationAction(req: IncomingMessage, res: ServerResponse, pathname: string, email: string) {
    if (!registration) throw new HttpError(404, 'registration is disabled')
    if (req.method !== 'POST') throw new HttpError(405, 'expected POST')
    try {
      if (pathname === '/api/registration/request') {
        await registration.sendKey(email)
        return send(res, 202, { sent: true })
      }
      if (pathname !== '/api/registration/activate') throw new HttpError(404, 'not found')
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
      const body = parseSemanticJson((await readBody(req, 4096)).toString('utf8')) as Record<string, unknown> | null
      await registration.apply(body?.key, email)
      return send(res, 200, { destination: safeReturnTo(body?.returnTo) })
    } catch (error) {
      if (error instanceof RegistrationError) throw new HttpError(error.status, error.message)
      throw error
    }
  }

  async function route(req: IncomingMessage, res: ServerResponse) {
    const url = new URL(req.url ?? '/', 'http://collector')
    const q = url.searchParams
    if (url.pathname === '/mcp') {
      res.setHeader('Cache-Control', 'no-store')
      if (!mcpKeys || !n8n) throw new HttpError(404, 'Observer MCP requires owner authentication')
      if (await registration?.required()) throw new HttpError(403, 'activate this Observer installation')
      const origin = ownerRequestOrigin(req)
      const peer = req.socket.remoteAddress
      const localPeer = peer === '127.0.0.1' || peer === '::1' || peer === '::ffff:127.0.0.1'
      if (!origin || new URL(origin).host !== req.headers.host?.toLowerCase() || !localPeer ||
        (origin.startsWith('https://') && req.headers['x-forwarded-proto'] !== 'https') ||
        (req.headers.origin && req.headers.origin !== origin)) {
        throw new HttpError(403, 'use the local or configured HTTPS Observer origin')
      }
      const project = await mcpKeys.authenticate(req.headers.authorization)
      if (!project) {
        res.setHeader('WWW-Authenticate', 'Bearer realm="observer-mcp"')
        throw new HttpError(401, 'provide a valid Observer assistant key')
      }
      if (req.method !== 'POST') {
        res.setHeader('Allow', 'POST')
        throw new HttpError(405, 'method not allowed')
      }
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
      const raw = await readBody(req, 32 * 1024)
      let body: unknown
      try { body = JSON.parse(raw.toString('utf8')) }
      catch { return send(res, 400, { jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }) }
      const { handleObserverMcp } = await import('../mcp/server.js')
      return handleObserverMcp(req, res, body, {
        origin, project, n8n,
        hasTrace: id => storage.getTrace(id).then(spans => spans.length > 0, () => false),
      })
    }
    if (req.method === 'OPTIONS' && !url.pathname.startsWith('/api/semantic/')) return void res.writeHead(204, CORS).end()
    if (req.method === 'POST' && url.pathname === '/v1/traces') return ingest(req, res, 'traces')
    if (req.method === 'POST' && url.pathname === '/v1/metrics') return ingest(req, res, 'metrics')
    // The app's server, with the ingest key, on the few semantic routes its recorder needs (see appSemanticRoute).
    // It acts for one visitor: x-observe-session is that visitor's session (the app takes it from the visitor's cookie),
    // and every key-authenticated read and write below is held to it.
    const appSession = typeof req.headers['x-observe-session'] === 'string' && /^[A-Za-z0-9._-]{1,100}$/.test(req.headers['x-observe-session']) ? req.headers['x-observe-session'] : undefined
    const fromApp = Boolean(options.apiKey) && req.headers['x-api-key'] === options.apiKey && appSession !== undefined && appSemanticRoute(req.method, url.pathname)
    const ownSession = (session: unknown) => {
      if (fromApp && session !== appSession) throw new HttpError(403, "not this visitor's session")
    }
    if (url.pathname === '/api/usage/events') {
      if (!options.aiSettings || !options.apiKey) throw new HttpError(404, 'application AI usage is unavailable')
      if (req.method !== 'POST') throw new HttpError(405, 'expected POST')
      if (req.headers['x-api-key'] !== options.apiKey) throw new HttpError(401, 'invalid x-api-key')
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
      res.setHeader('Cache-Control', 'no-store')
      const body = parseSemanticJson((await readBody(req, 8192)).toString('utf8'))
      return send(res, 200, await options.aiSettings.ingest(body))
    }
    if (url.pathname === '/api/alerts/events') {
      if (!alerts || !options.apiKey) throw new HttpError(404, 'external alerts are unavailable')
      if (req.method !== 'POST') throw new HttpError(405, 'expected POST')
      if (req.headers['x-api-key'] !== options.apiKey) throw new HttpError(401, 'invalid x-api-key')
      if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
      res.setHeader('Cache-Control', 'no-store')
      const body = parseSemanticJson((await readBody(req, 16 * 1024)).toString('utf8'))
      return send(res, 200, await alerts.external(body, alertOrigin()))
    }
    const token = ownerAuth ? ownerToken(req.headers.cookie, secureOwnerCookie) : undefined
    const worker = Boolean(ownerAuth && options.semantic && options.taskWorkflow && req.method === 'POST'
      && /^\/api\/semantic\/worker\/(claim|finish)$/.test(url.pathname))
    // Locally, without an ingest key, the app's server writes its visitors' checkpoints through the loopback host the way
    // it sends traces: no owner session. Reads stay the owner's; the semantic checks below still refuse other origins.
    const localSemanticWrite = Boolean(ownerAuth && !options.apiKey && req.method === 'POST' && loopbackHost(req.headers.host)
      && appSemanticRoute(req.method, url.pathname))
    if (url.pathname === '/api/auth/status' && req.method === 'GET') {
      if (ownerAuth && !ownerRequestOrigin(req)) throw new HttpError(403, 'expected loopback host')
      res.setHeader('Cache-Control', 'no-store')
      const status = await ownerAuth?.status(token)
      return send(res, 200, status ? {
        enabled: true, ...status,
        ...(status.setupRequired && canSetUpWithoutCode(req) ? { setupWithoutCode: true } : {}),
        ...(registration && status.email ? { registrationRequired: await registration.required() } : {}),
      } : { enabled: false })
    }
    if (ownerAuth && url.pathname.startsWith('/api/auth/')) {
      res.setHeader('Cache-Control', 'no-store')
      return ownerAction(req, res, url.pathname, token)
    }
    if (ownerAuth && url.pathname !== '/health' && !fromApp && !worker && !localSemanticWrite) {
      const origin = ownerRequestOrigin(req)
      if (!origin) throw new HttpError(403, 'expected loopback host')
      const auth = await ownerAuth.status(token)
      res.setHeader('Cache-Control', 'no-store')
      const redirect = (location: string) => res.writeHead(303, { Location: location, 'Cache-Control': 'no-store' }).end()
      const authPage = auth.setupRequired ? '/setup' : '/login'
      const activation = url.pathname === '/activation'
      const returnTo = activation ? safeReturnTo(q.get('returnTo')) : safeReturnTo(url.pathname + url.search)
      if (req.method === 'GET' && (url.pathname === '/login' || url.pathname === '/setup')) {
        const requested = safeReturnTo(q.get('returnTo'))
        if (auth.email) return void redirect(requested)
        if (url.pathname !== authPage) return void redirect(`${authPage}?returnTo=${encodeURIComponent(requested)}`)
        if (uiDir && await serveUi(uiDir, url.pathname, res)) return
        throw new HttpError(404, 'the Observer UI is not installed')
      }
      const asset = req.method === 'GET' && /^\/assets\/[A-Za-z0-9._-]+$/.test(url.pathname)
      if (!auth.email && !asset) {
        if (req.method === 'GET' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/v1/')) {
          return void redirect(`${authPage}?returnTo=${encodeURIComponent(returnTo)}`)
        }
        throw new HttpError(401, 'sign in to Observer')
      }
      if (req.method !== 'GET' && req.method !== 'HEAD' && req.headers.origin !== origin) throw new HttpError(403, 'expected same origin')
      if (auth.email && url.pathname.startsWith('/api/registration/')) {
        return registrationAction(req, res, url.pathname, auth.email)
      }
      if (auth.email && activation && req.method === 'GET') {
        if (!await registration?.required()) return void redirect(returnTo)
        if (uiDir && await serveUi(uiDir, url.pathname, res)) return
        throw new HttpError(404, 'the Observer UI is not installed')
      }
      if (auth.email && !asset && await registration?.required()) {
        if (req.method === 'GET' && !url.pathname.startsWith('/api/') && !url.pathname.startsWith('/v1/')) {
          return void redirect(`/activation?returnTo=${encodeURIComponent(returnTo)}`)
        }
        throw new HttpError(403, 'activate this Observer installation')
      }
    }
    if (!ownerAuth && options.uiPassword && url.pathname !== '/health' && !fromApp && !passwordMatches(req.headers.authorization, options.uiPassword)) {
      // The browser shows its own login dialog and then sends the password with every request of the page.
      return void res
        .writeHead(401, { 'www-authenticate': 'Basic realm="next-observer", charset="UTF-8"', 'content-type': 'text/plain; charset=utf-8' })
        .end('next-observer: password required')
    }
    if (url.pathname === '/api/alerts' || url.pathname === '/api/alerts/settings' || url.pathname === '/api/alerts/test' || url.pathname === '/api/alerts/rules') {
      if (!ownerAuth || !alerts) throw new HttpError(404, 'alert management requires owner authentication')
      if (req.method === 'GET' && url.pathname === '/api/alerts') {
        return send(res, 200, { settings: await alerts.view(Boolean(options.apiKey)), deliveries: await alerts.history(), rules: await alerts.rules.list(), goalsAvailable: Boolean(options.semantic) })
      }
      if (req.method === 'POST' && url.pathname === '/api/alerts/settings') {
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const body = parseSemanticJson((await readBody(req, 4096)).toString('utf8'))
        return send(res, 200, await alerts.save(body, Boolean(options.apiKey)))
      }
      if (req.method === 'POST' && url.pathname === '/api/alerts/rules') {
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const input = parseSemanticJson((await readBody(req, 8192)).toString('utf8'))
        const flowSources = await n8n?.flows.sources()
        const brokers = await mqtt?.list()
        const goalList = await options.semantic?.goals.list(undefined, true)
        return send(res, 200, await alerts.changeRules(input, rule => {
          if (!rule.enabled) return
          if (rule.condition.kind === 'external' && !options.apiKey) throw new AlertError(400, 'Set an Observer ingest key to use external rules.')
          if (rule.condition.kind === 'flow') {
          const condition = rule.condition
          const source = flowSources?.find(item => item.id === condition.sourceId)
          if (!source || (condition.workflowId && !source.workflows.some(workflow => workflow.id === condition.workflowId))) {
            throw new AlertError(400, 'Choose a connected n8n source and monitored workflow.')
          }
        }
        if (rule.condition.kind === 'heartbeat') {
          const { connectionId, filter } = rule.condition
          const connection = brokers?.find(item => item.id === connectionId)
          if (!connection || (filter !== undefined && !Object.hasOwn(connection.heartbeats, filter))) {
            throw new AlertError(400, 'Choose a connected MQTT broker and a topic filter with a heartbeat.')
          }
        }
        if (rule.condition.kind === 'goal') {
            if (!options.semantic) throw new AlertError(400, 'Enable semantic recording to use goal rules.')
            const { goalId } = rule.condition
            const goal = goalList?.find(item => item.id === goalId)
            if (!goal) throw new CaptureError(404, 'goal not found')
            if (goal.archived) throw new AlertError(400, 'Choose an active goal.')
          }
        }))
      }
      if (req.method === 'POST' && url.pathname === '/api/alerts/test') {
        return send(res, 200, await alerts.test(alertOrigin()))
      }
      throw new HttpError(405, 'method not allowed')
    }
    const flowRunRoute = /^\/api\/flows\/runs\/([^/]+)\/([^/]+)$/.exec(url.pathname)
    if (url.pathname === '/api/flows/sources' || url.pathname === '/api/flows/report' || url.pathname === '/api/flows/runs'
      || url.pathname === '/api/flows/runs/by-event' || flowRunRoute) {
      if (!ownerAuth || !n8n) throw new HttpError(404, 'Flows requires owner authentication')
      if (req.method !== 'GET') throw new HttpError(405, 'method not allowed')
      const origin = ownerRequestOrigin(req)
      if (!origin || (req.headers.origin && req.headers.origin !== origin)) throw new HttpError(403, 'expected same origin')
      if (flowRunRoute) {
        const { traceId, ...detail } = await n8n.flows.detail(flowRunRoute[1], flowRunRoute[2])
        const found = traceId && await storage.getTrace(traceId).then(spans => spans.length > 0, () => false)
        return send(res, 200, { ...detail, ...(found ? { traceId } : {}) })
      }
      if (url.pathname.endsWith('/by-event')) return send(res, 200, await n8n.flows.findByEvent({ project: q.get('project'), eventId: q.get('eventId'), at: q.get('at') }))
      if (url.pathname.endsWith('/sources')) return send(res, 200, await n8n.flows.sources())
      const filters = flowFilters(q)
      return send(res, 200, url.pathname.endsWith('/report') ? await n8n.flows.report(filters) : await n8n.flows.history(filters, q.get('cursor')))
    }
    if (url.pathname.startsWith('/api/settings/')) {
      if (!ownerAuth) throw new HttpError(404, 'settings are unavailable')
      if (!ownerRequestOrigin(req) || (req.headers.origin && req.headers.origin !== ownerRequestOrigin(req))) throw new HttpError(403, 'expected same origin')
      if (url.pathname === '/api/settings/mcp' && mcpKeys && n8n) {
        const endpoint = new URL('/mcp', ownerRequestOrigin(req)).href
        const view = async () => ({ endpoint, keys: await mcpKeys.list() })
        if (req.method === 'GET') return send(res, 200, await view())
        if (req.method !== 'POST') throw new HttpError(405, 'method not allowed')
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const input = parseSemanticJson((await readBody(req, 4096)).toString('utf8'))
        const token = await mcpKeys.change(input, new Set((await n8n.flows.sources()).map(source => source.project)))
        return send(res, 200, { ...await view(), ...(token ? { token } : {}) })
      }
      if (url.pathname === '/api/settings/connect' && req.method === 'GET') {
        res.setHeader('Cache-Control', 'no-store')
        const services = (await storage.getServices()).map(({ name, lastSeenMs, spanCount }) => ({ name, lastSeenMs, spanCount }))
        const rejected = await options.ingestRejections?.last() ?? null
        const ingestKey = Boolean(options.apiKey) || Boolean(await options.ingestKeys?.required())
        return send(res, 200, { endpoint: ownerRequestOrigin(req), ingestKey, services, rejected })
      }
      if (url.pathname === '/api/settings/ingest-keys' && options.ingestKeys) {
        res.setHeader('Cache-Control', 'no-store')
        if (req.method === 'GET') return send(res, 200, { keys: await options.ingestKeys.list() })
        if (req.method !== 'POST') throw new HttpError(405, 'method not allowed')
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const token = await options.ingestKeys.change(parseSemanticJson((await readBody(req, 4096)).toString('utf8')))
        return send(res, 200, { keys: await options.ingestKeys.list(), ...(token ? { token } : {}) })
      }
      if (n8n && (url.pathname === '/api/settings/n8n' || url.pathname === '/api/settings/n8n/test')) {
        res.setHeader('Cache-Control', 'no-store')
        const test = url.pathname.endsWith('/test')
        if (!test && req.method === 'GET') return send(res, 200, await n8n.list())
        if (req.method !== 'POST') throw new HttpError(405, 'method not allowed')
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const input = parseSemanticJson((await readBody(req, 256 * 1024)).toString('utf8'))
        return send(res, 200, test ? await n8n.test(input) : await n8n.save(input))
      }
      if (mqtt && (url.pathname === '/api/settings/mqtt' || url.pathname === '/api/settings/mqtt/test')) {
        res.setHeader('Cache-Control', 'no-store')
        const test = url.pathname.endsWith('/test')
        if (!test && req.method === 'GET') return send(res, 200, await mqtt.list())
        if (req.method !== 'POST') throw new HttpError(405, 'method not allowed')
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const input = parseSemanticJson((await readBody(req, 64 * 1024)).toString('utf8'))
        return send(res, 200, test ? await mqtt.test(input) : await mqtt.save(input))
      }
      if (!options.aiSettings) throw new HttpError(404, 'settings are unavailable')
      if (url.pathname === '/api/settings/usage' && req.method === 'GET') {
        const scope = q.get('scope')
        if (scope !== null && scope !== 'investigations' && scope !== 'boards' && scope !== 'applications') throw new HttpError(400, 'invalid AI usage area')
        const days = Number(q.get('days') ?? 7)
        if (![1, 7, 30, 90].includes(days)) throw new HttpError(400, 'invalid usage period')
        return send(res, 200, await options.aiSettings.report(days, (scope ?? undefined) as UsageScope | undefined, q.get('reference') ?? undefined, q.get('app') ?? undefined))
      }
      if (url.pathname === '/api/settings/models') {
        if (req.method !== 'POST') throw new HttpError(405, 'expected POST')
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        const input = parseSemanticJson((await readBody(req, 8192)).toString('utf8'))
        return send(res, 200, await options.aiSettings.modelCatalog(input))
      }
      const ai = url.pathname === '/api/settings/ai'
      const telemetry = url.pathname === '/api/settings/telemetry' ? options.telemetry : undefined
      if (!ai && !telemetry) throw new HttpError(404, 'settings are unavailable')
      if (req.method === 'GET') return send(res, 200, telemetry?.view() ?? await options.aiSettings.view())
      if (req.method === 'POST' && (telemetry || options.activateAi)) {
        if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] ?? '')) throw new HttpError(415, 'expected application/json')
        let body: unknown
        try { body = JSON.parse((await readBody(req, 16 * 1024)).toString('utf8')) }
        catch (error) {
          if (error instanceof HttpError) throw error
          throw new HttpError(400, 'body is not valid JSON')
        }
        try { return send(res, 200, telemetry ? await telemetry.change(body) : await options.aiSettings.save(body, options.activateAi!)) }
        catch (error) {
          if (error instanceof SettingsError) throw new HttpError(error.status, error.message)
          throw error
        }
      }
      throw new HttpError(405, 'method not allowed')
    }
    if (url.pathname.startsWith('/api/semantic/')) {
      // Locally: only through the loopback host. On a server (key and password set): the UI with its password, the
      // app's server with the key. Browser requests from another origin never.
      const protectedServer = Boolean(options.apiKey && (options.uiPassword || ownerAuth))
      if (!fromApp && !protectedServer && !/^(?:127\.0\.0\.1|localhost|\[::1\])(?::\d{1,5})?$/.test(req.headers.host ?? '')) throw new HttpError(403, 'expected loopback host')
      if (req.headers.origin && req.headers.origin !== `http://${req.headers.host}` && req.headers.origin !== `https://${req.headers.host}`) throw new HttpError(403, 'expected same origin')
      if (!options.semantic) throw new HttpError(404, 'semantic recording is disabled')
    }
    const workflowRoute = /^\/api\/semantic\/tasks\/([a-f0-9]{32})\/workflow$/.exec(url.pathname)
    if (workflowRoute && options.semantic) {
      const task = await options.semantic.product.task(workflowRoute[1])
      const config = options.taskWorkflow
      const enabled = !!config && task.evidence.length > 0 && task.evidence.every(({ app }) => app === config.app)
      if (req.method === 'GET') {
        const view: TaskWorkflow = enabled && config
          ? { enabled: true, app: config.app, githubRepo: config.githubRepo, jobs: await options.semantic.jobs.list(task.id, config.app, config.githubRepo) }
          : { enabled: false, jobs: [] }
        return sendSemantic(res, 200, view)
      }
      if (req.method === 'POST' && enabled && config) {
        const input = parseSemanticJson(await semanticBody(req, 2048))
        const action = taskAction.safeParse(input && typeof input === 'object' && 'action' in input ? input.action : undefined)
        if (!action.success) throw new HttpError(400, 'invalid task action')
        return sendSemantic(res, 200, await options.semantic.jobs.enqueue(task, config.app, action.data, config.githubRepo))
      }
      throw new HttpError(403, 'local task workflow is disabled for this application')
    }
    const workerRoute = /^\/api\/semantic\/worker\/(claim|finish)$/.exec(url.pathname)
    if (workerRoute && req.method === 'POST' && options.semantic && options.taskWorkflow) {
      const config = options.taskWorkflow
      const key = req.headers['x-observe-worker-key']
      const digest = (value: string) => createHash('sha256').update(value).digest()
      if (typeof key !== 'string' || !timingSafeEqual(digest(key), digest(config.workerKey))) throw new HttpError(401, 'invalid worker key')
      const body = parseSemanticJson(await semanticBody(req, 8192))
      if (workerRoute[1] === 'claim') {
        if (!body || typeof body !== 'object' || !('app' in body) || body.app !== config.app) throw new HttpError(403, 'worker application does not match')
        const githubRepo = 'githubRepo' in body && body.githubRepo === config.githubRepo ? config.githubRepo : undefined
        const work = await options.semantic.jobs.claim(config.app, githubRepo)
        if (!work) return sendSemantic(res, 200, null)
        const claim: TaskClaim = {
          id: work.id, token: work.token, action: work.action, task: await options.semantic.product.task(work.taskId),
          ...(work.action === 'github' ? { githubRepo } : {}),
        }
        return sendSemantic(res, 200, claim)
      }
      if (!body || typeof body !== 'object' || !('id' in body) || typeof body.id !== 'string' ||
        !('token' in body) || typeof body.token !== 'string' || !('ok' in body) || typeof body.ok !== 'boolean') {
        throw new HttpError(400, 'invalid job result')
      }
      const result = jobResult.safeParse('result' in body ? body.result : undefined)
      if (!result.success) throw new HttpError(400, 'invalid job result')
      return sendSemantic(res, 200, await options.semantic.jobs.finish(config.app, body.id, body.token, body.ok, result.data))
    }
    const productRoute = /^\/api\/semantic\/(feedback|tasks)(?:\/([A-Za-z0-9_-]{1,100})(?:\/(markdown))?)?$/.exec(url.pathname)
    if (productRoute && options.semantic) {
      const [, resource, id, format] = productRoute
      const product = options.semantic.product
      res.setHeader('cache-control', 'no-store')
      if (req.method === 'GET') {
        if (resource === 'tasks' && id) {
          const task = await product.task(id)
          if (format === 'markdown') {
            const { taskMarkdown } = await import('./semantic-task-format.js')
            return void res.writeHead(200, { 'content-type': 'text/markdown; charset=utf-8' }).end(taskMarkdown(task))
          }
          return sendSemantic(res, 200, task)
        }
        if (!id) {
          const offset = semanticOffset(q)
          return sendSemantic(res, 200, resource === 'feedback' ? await product.feedback(offset) : await product.tasks(offset))
        }
      }
      if (req.method === 'POST' && !format) {
        const input = parseSemanticJson(await semanticBody(req, Math.min(20 * 1024, maxBodyBytes)))
        if (resource === 'feedback') {
          // For the app: feedback on its own visitor's session only — left by them, answered and confirmed by them.
          ownSession(id ? (await product.feedbackItem(id)).sessionId : (input as { sessionId?: unknown } | null)?.sessionId)
          return sendSemantic(res, id ? 200 : 201, id ? await product.change(id, input) : await product.create(input))
        }
        return sendSemantic(res, id ? 200 : 201, id ? await product.editTask(id, input) : await product.consolidate(input))
      }
      throw new HttpError(404, 'semantic route not found')
    }
    if (url.pathname === '/api/semantic/session-index' && req.method === 'GET' && options.semantic) {
      const offset = semanticOffset(q)
      const app = stringParam(q, 'app')
      const since = numberParam(q, 'since')
      const query = stringParam(q, 'q')?.trim()
      const traffic = stringParam(q, 'traffic')
      if (traffic !== undefined && traffic !== 'people' && traffic !== 'automated') throw new HttpError(400, 'traffic must be people or automated')
      if (since !== undefined && (!Number.isSafeInteger(since) || since < 0)) throw new HttpError(400, 'since must be a nonnegative integer')
      if (query && query.length > 200) throw new HttpError(400, 'search must be at most 200 characters')
      return sendSemantic(res, 200, {
        ...await options.semantic.sessionIndex({ offset, app, since, query, traffic }),
        applications: await options.semantic.recordedApplications(), replayOrigin,
      })
    }
    const semanticRoute = /^\/api\/semantic\/sessions(?:\/([A-Za-z0-9._-]{1,100})\/([A-Za-z0-9._-]{1,100})(?:\/(timeline|interactions|activity|summary|latest|state\/[A-Za-z0-9._-]{1,100}|checkpoints\/[A-Za-z0-9._-]{1,100}))?)?$/.exec(url.pathname)
    if (semanticRoute && options.semantic) {
      const [, app, session, action] = semanticRoute
      res.setHeader('cache-control', 'no-store')
      if (req.method === 'POST' && !app) {
        const raw = await semanticBody(req, Math.min(64 * 1024, maxBodyBytes))
        const browser = req.headers['x-observe-browser-id']
        if (typeof browser !== 'string' && browser !== undefined) throw new HttpError(400, 'invalid browser identifier')
        // Recorded during one of the observer's own checks (the app forwards the check's header): synthetic traffic,
        // not kept — the run's trace already shows what the server did. Validated and answered as if it were stored,
        // so the recorder in the page carries on.
        if (fromApp) ownSession(options.semantic.parse(raw).sessionId)
        if (req.headers[CHECK_HEADER] !== undefined) return sendSemantic(res, 202, options.semantic.parse(raw))
        return sendSemantic(res, 201, await options.semantic.append(raw, browser, req.headers['x-observe-automated'] === '1'))
      }
      if (req.method === 'GET') {
        ownSession(session)
        if (app && session && action?.startsWith('state/')) return sendSemantic(res, 200, await options.semantic.stateAt(app, session, action.slice('state/'.length)))
        if (app && session && action?.startsWith('checkpoints/')) return sendSemantic(res, 200, await options.semantic.read(app, session, action.slice('checkpoints/'.length)))
        if (app && session && action === 'latest') return sendSemantic(res, 200, await options.semantic.read(app, session))
        if (app && session && action === 'summary') {
          const [summary] = (await options.semantic.sessionIndex({ offset: 0, app, session })).sessions
          if (!summary) throw new HttpError(404, 'semantic session not found')
          return sendSemantic(res, 200, summary)
        }
        const offset = semanticOffset(q)
        if (!app) return sendSemantic(res, 200, await options.semantic.list(offset))
        if (session && action === 'activity') return sendSemantic(res, 200, await options.semantic.activity(app, session, offset))
        if (session && action === 'interactions') return sendSemantic(res, 200, await options.semantic.interactions(app, session, offset))
        if (session && action === 'timeline') return sendSemantic(res, 200, await options.semantic.timeline(app, session, offset))
      }
      throw new HttpError(404, 'semantic route not found')
    }
    if (req.method === 'GET' && url.pathname === '/api/performance/features') return send(res, 200, { runs: Boolean(options.capture), reports: Boolean(options.performanceReports) })
    const reportRoute = /^\/api\/performance\/reports(?:\/([^/]+))?$/.exec(url.pathname)
    if (reportRoute && req.method === 'GET') {
      if (!options.performanceReports) throw new HttpError(503, 'performance reports are disabled')
      return send(res, 200, reportRoute[1] ? await options.performanceReports.get(reportRoute[1]) : await options.performanceReports.list())
    }
    const runRoute = /^\/api\/performance\/runs(?:\/([^/]+)(?:\/(finalize|spans|metrics|traces)(?:\/([0-9a-f]{32}))?)?)?$/.exec(url.pathname)
    if (runRoute) {
      if (!options.capture) throw new HttpError(503, 'run capture is disabled')
      const id = runRoute[1]
      const action = runRoute[2]
      if (runRoute[3] && action !== 'traces') throw new HttpError(404, 'not found')
      if (req.method === 'POST' && !id) {
        let input: { runId?: unknown; metadata?: unknown }
        try { input = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(await readBody(req, 64 * 1024))) }
        catch (e) { if (e instanceof HttpError) throw e; throw new HttpError(400, 'body is not valid JSON') }
        if (!input || typeof input.runId !== 'string') throw new HttpError(400, 'runId is required')
        return send(res, 201, await options.capture.create(input.runId, input.metadata as RunMetadata))
      }
      if (req.method === 'POST' && id && action === 'finalize') return send(res, 200, await options.capture.finalize(id))
      if (req.method !== 'GET') throw new HttpError(404, 'not found')
      if (!id) return send(res, 200, { runs: await options.capture.list() })
      if (action === 'traces') return send(res, 200, runRoute[3] ? await options.capture.trace(id, runRoute[3]) : await options.capture.listTraces(id, { limit: numberParam(q, 'limit'), offset: numberParam(q, 'offset') }))
      if (!action) return send(res, 200, (await options.capture.read(id)).manifest)
      if (action === 'spans' || action === 'metrics') {
        let where: unknown = []
        try { if (q.has('where')) where = JSON.parse(q.get('where')!) }
        catch { throw new HttpError(400, 'where is not valid JSON') }
        return send(res, 200, await options.capture.query(id, action === 'spans' ? 'traces' : 'metrics', { where, limit: numberParam(q, 'limit'), offset: numberParam(q, 'offset') }))
      }
      throw new HttpError(404, 'not found')
    }
    if (await boardRoutes(req, res, url.pathname)) return
    if (url.pathname.startsWith('/api/analytics/')) return analytics(req, res, url.pathname, q)
    if (req.method === 'POST' && url.pathname === '/api/chat') return chat(req, res)
    if (req.method === 'POST' && url.pathname === '/api/chat/stop') return stopProactive(req, res)
    if (req.method === 'POST' && url.pathname === '/api/checks/run') return runCheckNow(req, res)
    if (req.method === 'POST' && url.pathname === '/api/checks/manage') return manageChecks(req, res)
    if (req.method !== 'GET') throw new HttpError(404, 'not found')

    if (url.pathname === '/api/chat/events') return events(req, res)
    // `seq`: the page opens the event stream next and skips what the history already told it.
    if (url.pathname === '/api/chat/history') return send(res, 200, { seq, turns: history.list() })
    if (url.pathname === '/api/chat') {
      return send(res, 200, options.chat ? { enabled: true, mode: options.chat.mode, budget: budget.state(Date.now()) } : { enabled: false, reason: CHAT_DISABLED })
    }

    if (url.pathname === '/health') return send(res, 200, { status: 'ok', spans: await storage.count() })
    if (url.pathname === '/api/performance/capabilities') return send(res, 200, { metrics: Boolean(metricStorage), metricTypes: metricStorage ? ['sum', 'gauge', 'histogram'] : [], ...(options.capture ? { runs: { schema: RUN_SCHEMA, capture: true } } : {}) })
    if (url.pathname === '/api/performance/metrics') {
      if (!metricStorage) throw new HttpError(503, 'metric queries are disabled')
      const result = await metricStorage.queryMetrics({ name: stringParam(q, 'name'), service: stringParam(q, 'service'), fromMs: numberParam(q, 'fromMs'), toMs: numberParam(q, 'toMs'), limit: numberParam(q, 'limit'), offset: numberParam(q, 'offset') })
      return send(res, 200, { ...result, quantileMethod: 'explicit-bucket-linear-interpolation', points: result.points.map((m) => ({ ...m, quantiles: m.type === 'histogram' ? histogramQuantiles(m.point) : null })) })
    }
    if (url.pathname === '/api/services') return send(res, 200, await storage.getServices())
    if (url.pathname === '/api/traces' || url.pathname === '/api/traces/page') {
      const paged = url.pathname.endsWith('/page')
      const limit = numberParam(q, 'limit') ?? 50
      if (!Number.isInteger(limit) || limit < 1 || limit > 200) throw new HttpError(400, 'limit must be an integer from 1 through 200')
      const cursor = q.get('cursor')
      const match = cursor === null ? null : /^([0-9]+(?:\.[0-9]+)?)~([0-9a-f]{32})$/.exec(cursor)
      if (cursor !== null && (!match || !Number.isFinite(Number(match[1])))) throw new HttpError(400, 'invalid trace cursor')
      // 'real': without the observer's own checks; 'checks': only theirs. The filter is applied before the limit.
      const traffic = stringParam(q, 'traffic')
      if (traffic !== undefined && traffic !== 'real' && traffic !== 'checks') throw new HttpError(400, 'traffic must be real or checks')
      const checkOf = (traceId: string) => options.checks?.checkOf?.(traceId)
      const traces = await storage.queryTraces({
        keep: traffic === undefined ? undefined : (traceId) => (checkOf(traceId) !== undefined) === (traffic === 'checks'),
        service: stringParam(q, 'service'),
        operation: stringParam(q, 'operation'),
        exactOperation: booleanParam(q, 'exactOperation'),
        minDurationMs: numberParam(q, 'minDurationMs'),
        hasError: booleanParam(q, 'hasError'),
        fromMs: numberParam(q, 'fromMs'),
        toMs: numberParam(q, 'toMs'),
        limit: paged ? limit + 1 : limit,
        before: match ? { startTimeMs: Number(match[1]), traceId: match[2] } : undefined,
      })
      const page = traces.slice(0, limit).map((t) => {
        const check = checkOf(t.traceId)
        return check === undefined ? t : { ...t, check }
      })
      const last = page.at(-1)
      return send(res, 200, paged ? { traces: page, nextCursor: traces.length > limit && last ? `${last.startTimeMs}~${last.traceId}` : null } : page)
    }
    const traceMatch = url.pathname.match(/^\/api\/traces\/([0-9a-f]{32})$/)
    if (traceMatch) {
      const spans = await storage.getTrace(traceMatch[1])
      if (spans.length === 0) throw new HttpError(404, 'trace not found')
      // The UI marks the cold request: "671 ms" next to "18 ms" needs its explanation right there.
      const ids = new Set(spans.map((s) => s.spanId))
      const completeness = { historyComplete: storage.isHistoryComplete(), missingParentCount: spans.filter((s) => s.parentSpanId && !ids.has(s.parentSpanId)).length }
      const check = options.checks?.checkOf?.(traceMatch[1])
      return send(res, 200, { traceId: traceMatch[1], completeness, ...(check === undefined ? {} : { check }), spans: spans.map((s) => (storage.isColdStart(s) ? { ...s, coldStart: true } : s)) })
    }
    if (url.pathname === '/api/operations') {
      return send(
        res,
        200,
        await storage.getOperationStats({
          service: stringParam(q, 'service'),
          operation: stringParam(q, 'operation'),
          fromMs: numberParam(q, 'fromMs'),
          toMs: numberParam(q, 'toMs'),
        }),
      )
    }
    if (url.pathname === '/api/overview' || url.pathname === '/api/operation') {
      const isOverview = url.pathname === '/api/overview'
      const windowMs = numberParam(q, 'windowMs') ?? OVERVIEW_DEFAULT_WINDOW_MS
      const max = isOverview ? MAX_OVERVIEW_WINDOW_MS : DAY_MS
      if (!Number.isSafeInteger(windowMs) || windowMs < 60_000 || windowMs > max) throw new HttpError(400, `windowMs must be between 60000 and ${max}`)
      const nowMs = numberParam(q, 'toMs') ?? Date.now()
      if (!Number.isSafeInteger(nowMs)) throw new HttpError(400, 'toMs must be an integer timestamp')
      const endExclusive = isOverview && booleanParam(q, 'endExclusive') === true
      const service = stringParam(q, 'service')
      const operation = isOverview ? undefined : stringParam(q, 'operation')
      if (!isOverview && !operation) throw new HttpError(400, 'operation is required')
      // Two windows: the current one and the one before it, for "since last period".
      const query = { nowMs, windowMs, endExclusive, buckets: OVERVIEW_BUCKETS, service }
      const overviewOptions = { ...query, isColdStart: (s: NormalizedSpan) => storage.isColdStart(s) }
      if (isOverview) {
        const overview = storage.getOverview
          ? await storage.getOverview(query)
          : computeOverview(await storage.querySpans({ fromMs: nowMs - 2 * windowMs, toMs: nowMs, service, kind: 'server', limit: Number.MAX_SAFE_INTEGER }), overviewOptions)
        if (options.semantic) {
          overview.recordedVisits = await options.semantic.recordedTraffic(overview.fromMs, overview.toMs, OVERVIEW_BUCKETS, {
            app: overviewOptions.service, endExclusive,
          })
          overview.recordedApps = await options.semantic.recordedApplications()
        }
        return send(res, 200, overview)
      }
      const spans = await storage.querySpans({ fromMs: nowMs - 2 * windowMs, toMs: nowMs, service, operation, limit: Number.MAX_SAFE_INTEGER })
      return send(res, 200, computeOperation(spans, { ...overviewOptions, operation: operation! }))
    }
    if (url.pathname === '/api/checks/playwright-specs') {
      return send(res, 200, { specs: options.checks?.playwrightSpecs?.() ?? [], uploadsEnabled: options.checks?.playwrightUploads === true })
    }
    if (url.pathname === '/api/checks') {
      const report: ChecksReport = { checks: options.checks?.list() ?? [], nowMs: Date.now(), rule: options.checks?.rule ?? CHECK_RULE, investigates: Boolean(options.checks?.anomalies && options.chat), ...(options.checks?.manage ? { managesChecks: true } : {}) }
      return send(res, 200, report)
    }
    if (url.pathname === '/api/defects') {
      const windowMs = numberParam(q, 'windowMs') ?? OVERVIEW_DEFAULT_WINDOW_MS
      if (windowMs < 60_000 || windowMs > 86_400_000) throw new HttpError(400, 'windowMs must be between 60000 (1 min) and 86400000 (24 h)')
      const nowMs = numberParam(q, 'toMs') ?? Date.now()
      const service = stringParam(q, 'service')
      const historyComplete = storage.isHistoryComplete()
      // Every failed span stored, not just the window: "first seen" and "new in v2" need the history.
      const failed = await storage.querySpans({ status: 'error', service, toMs: nowMs, limit: Number.MAX_SAFE_INTEGER })
      const deployOrder = new Map((await storage.getServices()).map((s) => [s.name, s.versions]))
      // Only asked when old spans were dropped: is the operation still on record in the version before the latest?
      const ran = new Set((historyComplete ? [] : await storage.getOperationStats({ service, toMs: nowMs, byVersion: true })).map((s) => `${s.service}\u0000${s.operation}\u0000${s.serviceVersion}`))
      const defects = computeDefects(failed, {
        nowMs,
        windowMs,
        buckets: OVERVIEW_BUCKETS,
        service,
        deployOrder,
        historyComplete,
        ranIn: (service, operation, version) => ran.has(`${service}\u0000${operation}\u0000${version}`),
      })
      return send(res, 200, defects)
    }
    if (url.pathname === '/api/regression') {
      // The same window as during the traffic, counted back from the last span that arrived rather than from now: the card
      // is about the latest deploy and must not vanish a quarter of an hour after the last request to it. (A wider window
      // is no fix: it pulls older deploys into the comparison.)
      const service = stringParam(q, 'service')
      const seen = (await storage.getServices()).filter((s) => !service || s.name === service).map((s) => s.lastSeenMs)
      const lastMs = seen.length ? Math.max(...seen) : Date.now()
      const queries = createAgentQueries(storage, { now: () => Math.min(lastMs, Date.now()) })
      const { changes } = await queries.compareVersions({ service, sinceMinutes: numberParam(q, 'sinceMinutes'), integrity: false })
      return send(res, 200, { regression: findRegression(changes) })
    }
    if (url.pathname.startsWith('/api/') || url.pathname.startsWith('/v1/')) throw new HttpError(404, 'not found')
    if (uiDir && (await serveUi(uiDir, url.pathname, res))) return
    throw new HttpError(404, 'not found')
  }

  const goalStore = options.semantic?.goals
  const goalAlerts = alerts && goalStore ? () => {
    const windows = new Map<string, ReturnType<typeof goalStore.sessions>>()
    return alerts.evaluateGoals(alertOrigin(), async (rule, from, to) => {
      let goal
      try { goal = await goalStore.get(rule.goalId) }
      catch (error) {
        if (error instanceof CaptureError && error.status === 404) return
        throw error
      }
      if (goal.archived) return
      const key = `${goal.app}:${from}:${to}`
      let visits = windows.get(key)
      if (!visits) {
        visits = goalStore.sessions(goal.app, from, to)
        windows.set(key, visits)
      }
      const sessions = await visits
      return { name: goal.name, sessions: sessions.length, converted: goalStore.measure(goal, sessions) }
    }).catch(() => console.warn('[next-observer] could not evaluate goal alerts'))
  } : undefined
  const flowFailure = alerts ? (failure: N8nFailure) => alerts.flowFailure(failure, alertOrigin()) : undefined
  let goalsAt = 0
  /** One round of what the timers run, for an observer without them; done when the investigations it started are. */
  const background = async () => {
    onAnomalies()
    const now = Date.now()
    const goals = goalAlerts && now - goalsAt >= 60_000 ? (goalsAt = now, goalAlerts()) : undefined
    await Promise.all([n8n?.syncOnce(flowFailure).catch((error: unknown) => console.error('[next-observer n8n sync]', error)), goals])
    await investigations
  }

  const handle = (req: IncomingMessage, res: ServerResponse) => {
    route(req, res).catch((error: unknown) => {
      if (res.headersSent) return
      const known = error instanceof HttpError || error instanceof CaptureError || error instanceof BoardError || error instanceof SettingsError || error instanceof AlertError
      const status = known ? error.status : error instanceof OtlpValidationError ? 400 : 500
      const message = known || error instanceof OtlpValidationError ? error.message : 'internal error'
      if (!known && !(error instanceof OtlpValidationError)) console.error('[next-observer collector]', error)
      if (req.method === 'POST' && /^\/v1\/(traces|metrics)$/.test(new URL(req.url ?? '/', 'http://collector').pathname)) {
        const failure = otlpErrorStatus(status, message)
        if (/^application\/(x-)?protobuf(?:;|$)/i.test(req.headers['content-type'] ?? '')) {
          return void res.writeHead(status, { ...CORS, 'content-type': 'application/x-protobuf' }).end(encodeOtlpError(failure))
        }
        // Retain the legacy `error` field for callers; code/message are the OTLP JSON Status fields.
        return send(res, status, { ...failure, error: message })
      }
      const sendError = (req.url ?? '').startsWith('/api/semantic/') ? sendSemantic : send
      sendError(res, status, { error: message })
    })
  }
  let port = 0
  if (options.listen === false) {
    return {
      url: '', port, storage, metricStorage, handle, background,
      close: async () => {
        for (const res of subscribers) res.end()
        subscribers.clear()
        await alerts?.close()
      },
    }
  }
  const server: Server = createServer(handle)

  await new Promise<void>((resolve, reject) => {
    server.once('error', reject)
    server.listen(options.port ?? 4318, options.host ?? '127.0.0.1', resolve)
  })
  port = (server.address() as AddressInfo).port
  const stopN8n = n8n?.startSync(flowFailure)
  const stopMqtt = mqtt?.startSync()
  const heartbeatTimer = alerts && mqtt ? setInterval(() => {
    void mqtt.missed().then(misses => alerts.heartbeatMisses(misses, alertOrigin()))
      .catch(() => console.warn('[next-observer] could not check MQTT heartbeats'))
  }, 15_000) : undefined
  heartbeatTimer?.unref()
  const detectorTimer = options.detector || options.checks?.anomalies ? setInterval(onAnomalies, options.detectorIntervalMs ?? 5000) : undefined
  const goalTimer = goalAlerts ? setInterval(() => void goalAlerts(), 60_000) : undefined
  goalTimer?.unref()

  // A comment line every 15 s keeps proxies from closing idle SSE connections.
  const heartbeat = setInterval(() => {
    for (const res of subscribers) res.write(': ping\n\n')
  }, 15_000)
  detectorTimer?.unref()
  heartbeat.unref()

  const host = options.host ?? '127.0.0.1'

  return {
    url: `http://${host === '0.0.0.0' ? '127.0.0.1' : host}:${port}`,
    port,
    storage,
    metricStorage,
    handle,
    background,
    close: () =>
      new Promise<void>((resolve, reject) => {
        clearInterval(detectorTimer)
        clearInterval(goalTimer)
        clearInterval(heartbeatTimer)
        clearInterval(heartbeat)
        for (const res of subscribers) res.end()
        subscribers.clear()
        server.close((error) => (error ? reject(error) : resolve()))
        // Defensive: don't let any lingering client socket delay shutdown (a hang was seen once in e2e, cause not reproduced).
        server.closeAllConnections()
      }).finally(async () => { await stopN8n?.(); await stopMqtt?.(); await alerts?.close() }),
  }
}
