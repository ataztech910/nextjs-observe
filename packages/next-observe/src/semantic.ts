import { context, trace, TraceFlags } from '@opentelemetry/api'
import { BROWSER_PROXY_PATH } from './constants.js'

export const SEMANTIC_SCHEMA = 'next-observer/semantic-checkpoint@1'
export const MAX_CHECKPOINT_BYTES = 64 * 1024

type Json = null | boolean | number | string | Json[] | { [key: string]: Json }

export interface SemanticComponent {
  type: string
  id: string
  parentId?: string
  version?: string
  props?: unknown
  data?: unknown
  state?: unknown
  config?: unknown
  visible?: boolean
  interactionId?: string
}

export interface SemanticState {
  route: string
  params?: Record<string, string>
  query?: Record<string, string>
  context?: unknown
  components: SemanticComponent[]
  generatedUi?: { schema: string; payload: unknown; status: 'generated' | 'attempted' | 'committed' | 'failed'; interactionId: string }
}

export interface SemanticInteraction {
  id: string
  conversationId?: string
  prompt?: string
  response?: string
  output?: unknown
  model?: string
  provider?: string
  status: 'completed' | 'failed'
  durationMs?: number
}

export interface CheckpointInput {
  reason: 'initial' | 'navigation' | 'action' | 'generation' | 'feedback' | 'manual'
  state: SemanticState
  action?: { type: string; componentId?: string; payload?: unknown }
  interaction?: SemanticInteraction
  traceId?: string
  incomplete?: boolean
}

export interface SemanticCheckpoint extends CheckpointInput {
  schema: typeof SEMANTIC_SCHEMA
  app: string
  sessionId: string
  appVersion?: string
  id: string
  previousId: string | null
  timestamp: number
  sequence: number
}

const isSensitive = /(?:password|passwd|secret|token|cookie|authorization|apikey|privatekey|credentials)/i

/** Capture only application-selected fields. Dates become ISO strings. Unsupported values fail capture. */
export function semanticJson(value: unknown): Json {
  const active = new Set<object>()
  let nodes = 0
  function visit(input: unknown, depth: number): Json {
    if (++nodes > 20_000 || depth > 25) throw new Error('Semantic payload exceeds structure limits')
    if (input === null || typeof input === 'string' || typeof input === 'boolean') return input
    if (typeof input === 'number' && Number.isFinite(input)) return input
    if (input instanceof Date) return input.toISOString()
    if (typeof input !== 'object' || input === null || active.has(input)) throw new Error('Expected acyclic semantic JSON')
    if (Object.getOwnPropertySymbols(input).length) throw new Error('Symbol properties are unsupported in semantic JSON')
    const prototype = Object.getPrototypeOf(input)
    if (!Array.isArray(input) && prototype !== Object.prototype && prototype !== null) throw new Error('Expected a plain semantic object')
    active.add(input)
    try {
      if (Array.isArray(input)) return Array.from(input, (_, index) => visit(read(input, String(index)), depth + 1))
      const entries: [string, Json][] = []
      for (const key of Object.keys(input).sort()) {
        if (isSensitive.test(key.replace(/[^a-z]/gi, ''))) continue
        const property = read(input, key)
        if (property !== undefined) entries.push([key, visit(property, depth + 1)])
      }
      return Object.fromEntries(entries)
    } finally { active.delete(input) }
  }
  return visit(value, 0)
}

function read(object: object, key: string): unknown {
  const property = Object.getOwnPropertyDescriptor(object, key)
  if (!property || !('value' in property)) throw new Error('Semantic JSON requires own data properties')
  return property.value
}

type Publish = (body: string) => Promise<SemanticCheckpoint>

/**
 * A v4 UUID for a checkpoint. crypto.randomUUID exists only in a secure context (https, localhost): a page served over
 * plain http (a droplet by its IP) has none, and the recorder must not stop there. getRandomValues exists everywhere.
 */
export function checkpointId(source: Pick<Crypto, 'getRandomValues'> & { randomUUID?: () => string } = crypto): string {
  if (typeof source.randomUUID === 'function') return source.randomUUID()
  const bytes = source.getRandomValues(new Uint8Array(16))
  bytes[6] = (bytes[6] & 0x0f) | 0x40
  bytes[8] = (bytes[8] & 0x3f) | 0x80
  const hex = [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`
}

export function createSemanticRecorder(options: {
  app: string
  appVersion?: string
  sessionId: string
  publish: Publish
  latest?: SemanticCheckpoint
  serializeState?: (state: SemanticState) => SemanticState
  /** In a browser without OpenTelemetry: gives each checkpoint a trace id that the page's requests then carry (browserTraceContext). */
  traceContext?: Pick<BrowserTraceContext, 'next'>
}) {
  type Head = { id: string; sequence: number; signature: string }
  let latest = options.latest
  // The last checkpoint recorded, sent or still waiting its turn: the next one follows it.
  let head: Head | undefined = latest && { id: latest.id, sequence: latest.sequence, signature: JSON.stringify(semanticJson(latest.state)) }
  // A write that failed: retry() sends the same bytes, and nothing else is sent until it succeeds.
  let failed: { body: string; head: Head } | undefined
  let line: Promise<unknown> = Promise.resolve()
  let waiting = 0
  const refused = () => new Error('Retry the pending semantic checkpoint before recording another')
  // Writes go one after another, in call order. One that fails stops the line; the ones behind it are refused.
  function send(body: string, mine: Head): Promise<SemanticCheckpoint | undefined> {
    waiting++
    const write = line.then(async () => {
      if (failed && failed.body !== body) {
        head = failed.head
        throw refused()
      }
      try {
        latest = await options.publish(body)
        failed = undefined
        return latest
      } catch (error) {
        failed = { body, head: mine }
        throw error
      }
    }).finally(() => { waiting-- })
    line = write.catch(() => {})
    return write
  }
  return {
    retry: () => (failed ? send(failed.body, failed.head) : line.then(() => latest)),
    // Everything about the checkpoint — its trace id above all — is taken now, at the call: a request the page makes
    // right after it belongs to this step even while an earlier checkpoint is still being sent.
    async checkpoint(input: CheckpointInput, { onlyIfChanged = false } = {}) {
      if (failed && !waiting) throw refused()
      const state = semanticJson(options.serializeState?.(input.state) ?? input.state)
      const signature = JSON.stringify(state)
      if (onlyIfChanged && head?.signature === signature) return line.then(() => latest)
      const id = checkpointId()
      const sequence = (head?.sequence ?? 0) + 1
      const body = JSON.stringify(semanticJson({
        ...input,
        state,
        schema: SEMANTIC_SCHEMA,
        app: options.app,
        appVersion: options.appVersion,
        sessionId: options.sessionId,
        timestamp: Date.now(),
        id,
        previousId: head?.id ?? null,
        sequence,
        traceId: input.traceId ?? trace.getActiveSpan()?.spanContext().traceId ?? options.traceContext?.next(),
      }))
      if (new TextEncoder().encode(body).length > MAX_CHECKPOINT_BYTES) throw new Error('Semantic checkpoint exceeds 64 KiB')
      head = { id, sequence, signature }
      return send(body, head)
    },
  }
}

export async function loadSemanticCheckpoint(url: string, fetcher: typeof fetch = fetch): Promise<SemanticCheckpoint> {
  const response = await fetcher(url, { cache: 'no-store' })
  if (!response.ok) throw new Error(`Checkpoint request failed (${response.status})`)
  const value = await response.json() as SemanticCheckpoint
  if (value?.schema !== SEMANTIC_SCHEMA) throw new Error('Unsupported semantic checkpoint schema')
  return value
}

const hex = (bytes: Uint8Array) => [...bytes].map((byte) => byte.toString(16).padStart(2, '0')).join('')

export interface BrowserTraceContext {
  /** The trace the page's requests join now. */
  traceId(): string
  /** The trace id for a new checkpoint: from it on, requests join that one (the first checkpoint takes the trace already in use). */
  next(): string
  /** Puts the page's fetch back. */
  stop(): void
}

/**
 * Joins what the server does to what the visitor does, in a browser without OpenTelemetry. Every checkpoint gets a trace
 * id of its own, and until the next checkpoint the page's requests to its own server carry it in a W3C `traceparent` —
 * the server's spans join that trace, so the observer can put a goal next to the requests of the visits that reached
 * it, or dropped off. Requests after a checkpoint belong to it: a visitor who stopped on the checkout page has no later
 * checkpoint, and the failing payment request must not be lost. A request that already carries a `traceparent` (a test
 * run's) keeps it. Only requests `include` accepts get one — by default the page's own origin, never a third party.
 */
export function browserTraceContext(options: {
  include?: (url: URL) => boolean
  /** Where fetch and location live; the page (globalThis) unless a test says otherwise. */
  target?: { fetch: typeof fetch; location?: { href: string; origin: string } }
  random?: Pick<Crypto, 'getRandomValues'>
} = {}): BrowserTraceContext {
  const target = options.target ?? (globalThis as unknown as { fetch: typeof fetch; location?: { href: string; origin: string } })
  const random = options.random ?? crypto
  const id = (bytes: number) => hex(random.getRandomValues(new Uint8Array(bytes)))
  const location = target.location
  // next-observe's own span export never joins a visit: it would count as one of the visitor's requests.
  const own = (url: URL) => url.origin === location?.origin && url.pathname.startsWith(BROWSER_PROXY_PATH + '/')
  const accepts = options.include ?? ((url: URL) => url.origin === location?.origin)
  const include = (url: URL) => !own(url) && accepts(url)
  const original = target.fetch
  let current = id(16)
  let taken = false
  /** The headers to send with the checkpoint's trace, or undefined to leave the request as it is. */
  function withTrace(input: Parameters<typeof fetch>[0], init: RequestInit | undefined, spanId: string): Headers | undefined {
    try {
      const url = new URL(input instanceof Request ? input.url : String(input), location?.href)
      if (!include(url)) return undefined
      // fetch(request, { headers }) replaces the request's headers: start from the ones that would be sent.
      const headers = new Headers(init?.headers ?? (input instanceof Request ? input.headers : undefined))
      if (headers.has('traceparent')) return undefined
      headers.set('traceparent', `00-${current}-${spanId}-01`)
      return headers
    } catch {
      return undefined // a URL fetch itself would reject: leave it to fetch
    }
  }
  // fetch is called exactly once, outside any try: a request must never be sent twice.
  const traced: typeof fetch = function (this: unknown, input, init) {
    const spanId = id(8)
    const headers = withTrace(input, init, spanId)
    if (!headers) return original.call(this, input, init)
    // With OpenTelemetry in the page (next-observe/client), its fetch instrumentation starts a span from the active
    // context and writes its own traceparent: run it inside the checkpoint's trace, so that span — and the server's
    // under it — join that trace too. Without a context manager this is a plain call.
    const parent = trace.setSpanContext(context.active(), { traceId: current, spanId, traceFlags: TraceFlags.SAMPLED, isRemote: true })
    return context.with(parent, () => original.call(this, input, { ...init, headers }))
  }
  target.fetch = traced
  return {
    traceId: () => current,
    next() {
      if (taken) current = id(16)
      taken = true
      return current
    },
    stop() {
      if (target.fetch === traced) target.fetch = original
    },
  }
}
