import { trace } from '@opentelemetry/api'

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
}) {
  let latest = options.latest
  let signature = latest ? JSON.stringify(semanticJson(latest.state)) : undefined
  let pending: { body: string; signature: string } | undefined
  let sending = false
  async function flush() {
    if (sending) throw new Error('A semantic checkpoint is already in flight')
    if (!pending) return latest
    sending = true
    try {
      latest = await options.publish(pending.body)
      signature = pending.signature
      pending = undefined
      return latest
    } finally { sending = false }
  }
  return {
    retry: flush,
    async checkpoint(input: CheckpointInput, { onlyIfChanged = false } = {}) {
      if (pending) throw new Error('Retry the pending semantic checkpoint before recording another')
      const state = semanticJson(options.serializeState?.(input.state) ?? input.state)
      const nextSignature = JSON.stringify(state)
      if (onlyIfChanged && signature === nextSignature) return latest
      const body = JSON.stringify(semanticJson({
        ...input,
        state,
        schema: SEMANTIC_SCHEMA,
        app: options.app,
        appVersion: options.appVersion,
        sessionId: options.sessionId,
        timestamp: Date.now(),
        id: checkpointId(),
        previousId: latest?.id ?? null,
        sequence: (latest?.sequence ?? 0) + 1,
        traceId: input.traceId ?? trace.getActiveSpan()?.spanContext().traceId,
      }))
      if (new TextEncoder().encode(body).length > MAX_CHECKPOINT_BYTES) throw new Error('Semantic checkpoint exceeds 64 KiB')
      pending = { body, signature: nextSignature }
      return flush()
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
