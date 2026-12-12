import { z } from 'zod'

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
const short = z.string().min(1).max(200)
const optionalText = z.string().max(8000).optional()
const component = z.strictObject({
  id, type: id, parentId: id.optional(), version: short.optional(),
  props: z.json().optional(), data: z.json().optional(), state: z.json().optional(),
  config: z.json().optional(), visible: z.boolean().optional(), interactionId: id.optional(),
})
export const checkpoint = z.strictObject({
  schema: z.literal('next-observer/semantic-checkpoint@1'),
  app: id, appVersion: short.optional(), sessionId: id, id,
  previousId: id.nullable(), sequence: z.number().int().positive(),
  timestamp: z.number().int().nonnegative(),
  reason: z.enum(['initial', 'navigation', 'action', 'generation', 'feedback', 'manual']),
  traceId: z.string().regex(/^[0-9a-f]{32}$/).optional(), incomplete: z.boolean().optional(),
  state: z.strictObject({
    route: z.string().max(1024).regex(/^\/(?!\/)/),
    params: z.record(z.string(), z.string()).optional(),
    query: z.record(z.string(), z.string()).optional(),
    context: z.json().optional(),
    components: z.array(component).max(200),
    generatedUi: z.strictObject({ schema: short, payload: z.json(), interactionId: id, status: z.enum(['generated', 'attempted', 'committed', 'failed']) }).optional(),
  }),
  action: z.strictObject({ type: id, componentId: id.optional(), payload: z.json().optional() }).optional(),
  interaction: z.strictObject({
    id, conversationId: id.optional(), prompt: optionalText, response: optionalText,
    output: z.json().optional(), model: short.optional(), provider: short.optional(),
    status: z.enum(['completed', 'failed']), durationMs: z.number().nonnegative().optional(),
  }).optional(),
})

export type SemanticCheckpoint = z.infer<typeof checkpoint>
export type SemanticSummary = Pick<SemanticCheckpoint, 'id' | 'reason' | 'sequence' | 'timestamp' | 'traceId' | 'incomplete'> & { route: string }
export interface SemanticSession { app: string; sessionId: string; count: number; updatedAt: number }

export interface SemanticSessionSummary extends SemanticSession {
  startedAt: number
  firstRoute: string
  firstPrompt: string | null
  latestCheckpointId: string
  feedbackCount: number
  /** 'automated': recorded by a browser driven by automation, not a person. Null for everyone else. */
  source: 'automated' | null
}

export interface SemanticSessionIndex {
  sessions: SemanticSessionSummary[]
  applications: string[]
  nextOffset: number | null
  replayOrigin?: string
}

export interface SemanticActivity extends SemanticSummary {
  kind: 'page' | 'prompt' | 'reply' | 'action' | 'failure' | 'render' | 'building' | 'feedback' | 'state'
  summary?: string
  /** For feedback: the behaviour the product owner expected instead (summary holds the problem they saw). */
  expected?: string
}

export interface SemanticTurn {
  checkpointId: string
  sequence: number
  route: string
  interaction: NonNullable<SemanticCheckpoint['interaction']>
}
