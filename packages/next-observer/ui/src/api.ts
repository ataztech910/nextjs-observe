import type { McpKeyCommand, McpKeyResult, McpSettingsView } from '../../src/mcp/types'
import type { FlowGraphNode, FlowReport, FlowRun, FlowRunDetail, FlowRunPage, FlowStep, FlowStepStatus, FlowSearch, FlowSource, FlowStats, FlowSummary } from '../../src/settings/n8n-flow-types'
export { flowStatuses } from '../../src/settings/n8n-flow-types'
export type { FlowGraphNode, FlowReport, FlowRun, FlowRunDetail, FlowStep, FlowStepStatus, FlowSearch, FlowSource, FlowStats, FlowSummary }
import type { N8nConfiguration, N8nConnection, N8nProbe, N8nTarget } from '../../src/settings/n8n-types'
export type { N8nConnection, N8nProbe }
import type { MqttConfiguration, MqttConnection, MqttProbe, MqttTarget, MqttTopic } from '../../src/settings/mqtt-types'
export type { MqttConnection, MqttTopic }
import type { AlertDelivery, AlertRule, AlertRuleInput, AlertSettingsView } from '../../src/alerts/types'
export type { AlertDelivery, AlertRule, AlertRuleInput, AlertSettingsView }
import type { AiSettingsView, CatalogProvider, ModelCatalogView, TelemetrySettingsView, UsageReport, UsageRow, UsageScope } from '../../src/settings/types'
export type { AiSettingsView, CatalogProvider, TelemetrySettingsView, UsageRow, UsageScope }
import type { RunManifest, RunTraceSummary, RunTraceDetail } from '../../src/collector/run-types'
import type { ExperimentReport, PerformanceReportList } from '../../src/collector/performance-report-types'
import type { MetricObservation } from '../../src/collector/metric-types'
// Types come straight from the collector, so the UI can't drift from the API.
import type { ChatEvent, EvidenceCard, ProactiveEvent, VersionStats } from '../../src/collector/chat'
import type { StoredTurn } from '../../src/collector/chat-history'
import type { CheckResult, CheckRule, CheckRunStart, ChecksReport, CheckStatus, PlaywrightTestResult } from '../../src/checks/types'
import type { Anomaly } from '../../src/debug/detector'
import type { Defect } from '../../src/collector/defects'
import type { Histogram, OperationDetails, Speed } from '../../src/collector/operation'
import type { Overview, RouteRow } from '../../src/collector/overview'
import type { Regression } from '../../src/debug/regression'
import type { NormalizedSpan, OperationStats, ServiceInfo, TracePage, TraceSpan, TraceSummary } from '../../src/collector/types'
import type { Block, Board, NewBlock, View } from '../../src/boards/spec'
import type { BlockData } from '../../src/boards/sources'
import type { SessionGoalSource } from '../../src/boards/session-goal'
import type { BoardMessage, HomeMode } from '../../src/boards/store'
import type { FunnelStep, Goal, GoalDetail, GoalInput, GoalResult } from '../../src/collector/semantic-goals'
import type { BoardTurnEvent } from '../../src/boards/builder'
import type { GoalTraces, StepTraces } from '../../src/collector/goal-traces'

export type { StoredTurn }
export type { Anomaly, CheckResult, CheckRule, CheckRunStart, ChecksReport, CheckStatus, PlaywrightTestResult, Defect, Histogram, OperationDetails, Speed, Overview, Regression, RouteRow, ChatEvent, EvidenceCard, ProactiveEvent, VersionStats, NormalizedSpan, OperationStats, ServiceInfo, TraceSpan, TraceSummary }

export type { HomeMode }
export interface HomeBoards { boards: Board[]; mode?: HomeMode }
export type { FunnelStep, Goal, GoalDetail, GoalInput, GoalResult }
export type { GoalTraces, StepTraces }
export interface ConnectSettingsView {
  endpoint: string; ingestKey: boolean; services: { name: string; lastSeenMs: number; spanCount: number }[]
  rejected: { at: number; reason: 'missing' | 'wrong' } | null
}
/** The ingest keys created in Settings: never the token or its hash. */
export interface IngestKeysView { keys: { id: string; label: string; createdAt: number }[] }
export interface ConversionsReport { app: string; fromMs: number; toMs: number; bucketMs: number; goals: GoalResult[] }
export interface GoalCatalog { routes: { route: string; views: number; sessions: number }[]; events: { type: string; count: number; sessions: number; fields: string[]; values: Record<string, (string | number | boolean)[]> }[] }
export type { Block, BlockData, Board, BoardMessage, BoardTurnEvent, NewBlock, View }
export interface BoardSummary { id: string; title: string; description?: string; blocks: number; updatedAt: number }
export interface BlockAnswer { data: BlockData; fetchedAtMs: number; refreshMs: number }

export type ChatInfo = { enabled: true; mode: 'mock' | 'real' } | { enabled: false; reason: string }

export interface TraceSearch {
  service?: string
  operation?: string
  minDurationMs?: number
  hasError?: boolean
  /** 'real': without the observer's own checks; 'checks': only theirs. */
  traffic?: 'real' | 'checks'
}

async function get<T>(path: string): Promise<T> {
  const res = await fetch(path)
  if (!res.ok) throw new Error(`${path} → ${res.status}`)
  return res.json() as Promise<T>
}

/** A change: the observer says what was wrong in `error` (a block that does not fit, a board changed meanwhile). */
async function post<T>(path: string, body: unknown): Promise<T> {
  const res = await fetch(path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })
  const answer = (await res.json().catch(() => null)) as (T & { error?: string }) | null
  if (!res.ok) throw new Error(answer?.error ?? `${path} → ${res.status}`)
  return answer as T
}

function query(params: Record<string, string | number | boolean | undefined>): string {
  const q = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) if (value !== undefined && value !== '') q.set(key, String(value))
  const s = q.toString()
  return s ? `?${s}` : ''
}

export const api = {
  alerts: () => get<{ settings: AlertSettingsView; deliveries: AlertDelivery[]; rules: AlertRule[]; goalsAvailable: boolean }>('/api/alerts'),
  changeAlertRule: (body: { action: 'create'; rule: AlertRuleInput } | { action: 'update'; id: string; rule: AlertRuleInput }
    | { action: 'setEnabled'; id: string; enabled: boolean } | { action: 'delete'; id: string }) => post<AlertRule[]>('/api/alerts/rules', body),
  saveAlertSettings: (body: Pick<AlertSettingsView, 'enabled' | 'chatId'> & { botToken?: string | null }) =>
    post<AlertSettingsView>('/api/alerts/settings', body),
  testAlert: () => post<AlertDelivery>('/api/alerts/test', {}),
  connectSettings: () => get<ConnectSettingsView>('/api/settings/connect'),
  ingestKeys: () => get<IngestKeysView>('/api/settings/ingest-keys'),
  changeIngestKey: (body: { action: 'create'; label: string } | { action: 'revoke'; id: string }) =>
    post<IngestKeysView & { token?: string }>('/api/settings/ingest-keys', body),
  mcpSettings: () => get<McpSettingsView>('/api/settings/mcp'),
  changeMcpKey: (body: McpKeyCommand) => post<McpKeyResult>('/api/settings/mcp', body),
  flowSources: () => get<FlowSource[]>('/api/flows/sources'),
  flowReport: (search: FlowSearch) => get<FlowReport>('/api/flows/report' + query(search)),
  flowRun: (sourceId: string, runId: string) => get<FlowRunDetail>(`/api/flows/runs/${encodeURIComponent(sourceId)}/${encodeURIComponent(runId)}`),
  /** Unlike get(), keeps the observer's reason ("No n8n run … was found …") for the owner. */
  flowRunByEvent: async (project: string, eventId: string, at: number) => {
    const res = await fetch('/api/flows/runs/by-event' + query({ project, eventId, at }))
    const answer = (await res.json().catch(() => null)) as { sourceId: string; runId: string; error?: string } | null
    if (!res.ok || !answer) throw new Error(answer?.error ?? 'Observer could not look up the run.')
    return answer
  },
  flowRuns: (search: FlowSearch, cursor?: string) => get<FlowRunPage>('/api/flows/runs' + query({ ...search, cursor })),
  n8nConnections: () => get<N8nConnection[]>('/api/settings/n8n'),
  testN8nConnection: (body: N8nTarget) => post<N8nProbe>('/api/settings/n8n/test', body),
  saveN8nConnection: (body: N8nConfiguration) => post<N8nConnection>('/api/settings/n8n', body),
  mqttConnections: () => get<MqttConnection[]>('/api/settings/mqtt'),
  testMqttConnection: (body: MqttTarget) => post<MqttProbe>('/api/settings/mqtt/test', body),
  saveMqttConnection: (body: MqttConfiguration) => post<MqttConnection>('/api/settings/mqtt', body),
  aiSettings: () => get<AiSettingsView>('/api/settings/ai'),
  aiModels: (provider: CatalogProvider, key?: string) => post<ModelCatalogView>('/api/settings/models', { provider, key }),
  saveAiSettings: (body: Omit<AiSettingsView, 'hasKey'> & { key?: string }) => post<AiSettingsView>('/api/settings/ai', body),
  telemetrySettings: () => get<TelemetrySettingsView>('/api/settings/telemetry'),
  saveTelemetrySettings: (body: { target: { backend: TelemetrySettingsView['active']; url?: string; database?: string; username?: string; password?: string }; migrate: boolean }) =>
    post<TelemetrySettingsView>('/api/settings/telemetry', body),
  aiUsage: (days: number, scope?: UsageScope, reference?: string, app?: string) => get<UsageReport>('/api/settings/usage' + query({ days, scope, reference, app })),
  ownerStatus: () => get<{ enabled: false } | { enabled: true; setupRequired: boolean; setupWithoutCode?: boolean; email?: string; registrationRequired?: boolean }>('/api/auth/status'),
  enterOwner: (setup: boolean, data: { email: FormDataEntryValue | null; password: FormDataEntryValue | null; returnTo: string | null; code?: FormDataEntryValue | null }) =>
    post<{ destination: string }>(setup ? '/api/auth/setup' : '/api/auth/login', data),
  ownerSignOut: () => post<{ signedIn: false }>('/api/auth/logout', {}),
  sendActivationKey: () => post<{ sent: boolean }>('/api/registration/request', {}),
  activateInstallation: (key: string, returnTo: string | null) => post<{ destination: string }>('/api/registration/activate', { key, returnTo }),
  performanceFeatures: () => get<{ runs: boolean; reports: boolean }>('/api/performance/features'),
  performanceRuns: () => get<{ runs: Omit<RunManifest, 'records'>[] }>('/api/performance/runs'),
  performanceRun: (id: string) => get<RunManifest>(`/api/performance/runs/${encodeURIComponent(id)}`),
  performanceTraceList: (id: string, offset: number) => get<{ traces: RunTraceSummary[]; total: number; nextOffset: number | null }>(`/api/performance/runs/${encodeURIComponent(id)}/traces?limit=100&offset=${offset}`),
  performanceTrace: (id: string, trace: string) => get<RunTraceDetail>(`/api/performance/runs/${encodeURIComponent(id)}/traces/${trace}`),
  performanceReports: () => get<PerformanceReportList>('/api/performance/reports'),
  performanceReport: (id: string) => get<ExperimentReport>(`/api/performance/reports/${encodeURIComponent(id)}`),
  performanceObservations: (id: string, signal: 'spans' | 'metrics', offset: number) => get<{ observations: (NormalizedSpan | MetricObservation)[]; total: number; nextOffset: number | null; truncated: boolean }>(`/api/performance/runs/${encodeURIComponent(id)}/${signal}?limit=50&offset=${offset}`),
  health: () => get<{ status: string; spans: number }>('/health'),
  services: () => get<ServiceInfo[]>('/api/services'),
  traces: (search: TraceSearch & { exactOperation?: boolean; fromMs?: number; limit?: number }) => get<TraceSummary[]>(`/api/traces${query({ limit: 200, ...search })}`),
  tracePage: (search: TraceSearch, cursor?: string) => get<TracePage>(`/api/traces/page${query({ ...search, limit: 50, cursor })}`),
  trace: (traceId: string) => get<{ traceId: string; spans: TraceSpan[]; check?: string }>(`/api/traces/${traceId}`),
  overview: (windowMs: number, service?: string, toMs?: number) => get<Overview>(`/api/overview${query({ windowMs, service, toMs, endExclusive: toMs === undefined ? undefined : true })}`),
  operation: (operation: string, windowMs: number, service?: string, toMs?: number) => get<OperationDetails>(`/api/operation${query({ operation, windowMs, service, toMs })}`),
  defects: (windowMs: number, service?: string) => get<Defect[]>(`/api/defects${query({ windowMs, service })}`),
  checks: () => get<ChecksReport>('/api/checks'),
  playwrightSpecs: () => get<{ specs: string[]; uploadsEnabled?: boolean }>('/api/checks/playwright-specs'),
  manageCheck: (action: Record<string, unknown>) => post<{ updated: true }>('/api/checks/manage', action),
  /** "Run now": started, or why not (another browser run, the same check already running). */
  runCheck: (name: string): Promise<CheckRunStart> =>
    fetch('/api/checks/run', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ name }) }).then(
      async (res) => ((await res.json().catch(() => null)) as CheckRunStart | null) ?? { started: false, reason: `the observer answered ${res.status}` },
      () => ({ started: false, reason: 'the observer is not reachable' }),
    ),
  regression: () => get<{ regression: Regression | null }>('/api/regression'),
  boards: () => get<BoardSummary[]>('/api/boards'),
  board: (id: string) => get<Board>(`/api/boards/${id}`),
  createBoard: (title: string) => post<Board>('/api/boards', { title }),
  /** One change, made on `version`: refused when somebody saved the board in between. */
  changeBoard: (id: string, version: number, change: Record<string, unknown>) => post<{ board: Board; added: string[] }>(`/api/boards/${id}`, { ...change, version }),
  deleteBoard: (id: string) => post<{ deleted: string }>(`/api/boards/${id}`, { action: 'delete' }),
  blockData: (boardId: string, blockId: string) => get<BlockAnswer>(`/api/boards/${boardId}/blocks/${blockId}`),
  /** A chat card onto a board: an existing one, or a new one with this title. */
  /** Whether boards can be built by chat: the observer has a model. */
  boardBuilder: () => get<{ enabled: boolean; reason?: string }>('/api/boards/builder'),
  /** The board on the Overview tab and how it sits next to the standard overview; board null: the overview alone. */
  /** The boards on the Overview tab (up to 10, in order) and their layout. */
  homeBoards: () => get<HomeBoards>('/api/boards/home'),
  changeHome: (change: { add?: string; remove?: string; mode?: HomeMode; clear?: true }) => post<HomeBoards>('/api/boards/home', change),
  /** Applications with recorded sessions: product analytics counts their goals. */
  analyticsApps: () => get<string[]>('/api/analytics/apps'),
  goals: (app?: string) => get<Goal[]>(`/api/analytics/goals${query({ app })}`),
  conversions: (app: string, fromMs: number, toMs: number) => get<ConversionsReport>(`/api/analytics/conversions${query({ app, fromMs, toMs })}`),
  goalDetail: (id: string, fromMs: number, toMs: number) => get<GoalDetail & { fromMs: number; toMs: number; bucketMs: number }>(`/api/analytics/goals/${id}${query({ fromMs, toMs })}`),
  goalTraces: (id: string, fromMs: number, toMs: number) => get<GoalTraces & { fromMs: number; toMs: number }>(`/api/analytics/goals/${id}/traces${query({ fromMs, toMs })}`),
  goalCatalog: (app: string, fromMs: number, toMs: number) => get<GoalCatalog>(`/api/analytics/catalog${query({ app, fromMs, toMs })}`),
  createGoal: (goal: GoalInput) => post<Goal>('/api/analytics/goals', goal),
  changeGoal: (id: string, action: 'update' | 'archive' | 'restore' | 'delete', goal?: GoalInput) => post<Goal>(`/api/analytics/goals/${id}`, { action, ...(goal ? { goal } : {}) }),
  boardMessages: (id: string) => get<BoardMessage[]>(`/api/boards/${id}/messages`),
  pin: (card: EvidenceCard, target: { boardId: string } | { title: string }) => post<{ board: Board; blockId: string }>('/api/boards/pin', { card, ...target }),
  chatInfo: () => get<ChatInfo>('/api/chat'),

  /**
   * Stops an investigation the observer started on its own. 'gone' when there is none to stop (it has ended, or the
   * observer was restarted); 'failed' when the request did not get through — it may still be running. One the user
   * asked for is stopped by aborting `ask`.
   */
  stopInvestigation: (turnId: string): Promise<'stopped' | 'gone' | 'failed'> =>
    fetch('/api/chat/stop', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ turnId }) }).then(
      (res) => (res.ok ? 'stopped' : res.status === 404 ? 'gone' : 'failed'),
      () => 'failed',
    ),

  /** Streams one chat turn: calls onEvent for every NDJSON line as the agents work. Aborting `signal` stops the investigation. */
  /** Every chat turn the observer remembers, and the event number the live stream continues from. */
  chatHistory: () => get<{ seq: number; turns: StoredTurn[] }>('/api/chat/history'),

  /** `turnId` names the turn on the observer's side too, so its copy in the history is recognised after a reload. */
  /** One request to the board builder: onEvent for every step, every change of the board and the answer. Aborting stops it. */
  async boardChat(id: string, message: string, onEvent: (event: BoardTurnEvent) => void, signal?: AbortSignal, goalSource?: SessionGoalSource): Promise<void> {
    const res = await fetch(`/api/boards/${id}/chat`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ message, goalSource }), signal })
    if (!res.ok || !res.body) {
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      onEvent({ type: 'error', message: body.error ?? `the observer answered ${res.status}` })
      return
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      buffer += decoder.decode(chunk.value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as BoardTurnEvent)
    }
    if (buffer.trim()) onEvent(JSON.parse(buffer) as BoardTurnEvent)
  },

  async ask(question: string, sessionId: string | undefined, onEvent: (event: ChatEvent) => void, signal?: AbortSignal, turnId?: string): Promise<void> {
    const res = await fetch('/api/chat', { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ question, sessionId, turnId }), signal })
    if (!res.ok || !res.body) {
      const body = (await res.json().catch(() => ({}))) as { error?: string }
      onEvent({ type: 'error', message: body.error ?? `chat failed: ${res.status}` })
      return
    }
    const reader = res.body.getReader()
    const decoder = new TextDecoder()
    let buffer = ''
    for (let chunk = await reader.read(); !chunk.done; chunk = await reader.read()) {
      buffer += decoder.decode(chunk.value, { stream: true })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) if (line.trim()) onEvent(JSON.parse(line) as ChatEvent)
    }
    if (buffer.trim()) onEvent(JSON.parse(buffer) as ChatEvent)
  },
}
