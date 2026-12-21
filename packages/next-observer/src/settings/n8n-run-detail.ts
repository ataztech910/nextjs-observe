import { z } from 'zod'
import { SettingsError } from './ai.js'
import { readN8n } from './n8n-http.js'
import type { FlowGraphEdge, FlowGraphNode, FlowRun, FlowRunDetail, FlowStep, FlowStepStatus } from './n8n-flow-types.js'

const maxBytes = 4 * 1024 * 1024
const maxNodes = 200
const maxEdges = 800
const maxSteps = 1200
const name = z.string().min(1).max(256)
const index = z.number().int().min(0).max(1_000_000)
const errorSummary = z.object({ type: z.string().regex(/^[A-Za-z][A-Za-z0-9._-]{0,80}$/).optional() }).nullish()
const node = z.object({
  name, type: name.optional(),
  position: z.tuple([z.number(), z.number()]).optional(),
})
const connection = z.object({ node: name, type: name.optional(), index: index.optional() })
const schema = z.object({
  id: name.optional(), nodes: z.array(z.unknown()),
  connections: z.record(z.string(), z.record(z.string(), z.array(z.unknown()))).optional(),
})
const origin = z.object({ previousNode: name, previousNodeOutput: index.optional() })
const attempt = z.object({
  startTime: z.number().int().nonnegative().nullish(), executionTime: z.number().nonnegative().nullish(),
  executionIndex: index.nullish(), executionStatus: z.string().optional(), source: z.array(z.unknown()).optional(),
  redactedError: errorSummary, error: z.unknown().optional(),
  data: z.object({ main: z.array(z.unknown()).optional() }).nullish(),
})
const execution = z.object({
  id: z.union([z.string(), z.number()]).transform(String), workflowId: name,
  status: z.string().max(32).optional(), workflowVersionId: name.nullish(), workflowData: z.unknown().optional(),
  customData: z.unknown().optional(),
  data: z.object({ resultData: z.object({
    runData: z.record(z.string(), z.unknown()).optional(), lastNodeExecuted: name.optional(), redactedError: errorSummary,
  }).optional() }).nullish(),
})

type AttemptEdge = { from: string; to: string; output?: number }
type Graph = { nodes: Omit<FlowGraphNode, 'status'>[]; edges: Omit<FlowGraphEdge, 'observed'>[]; partial: boolean }
type Execution = z.output<typeof execution>
type StepEvidence = {
  steps: FlowStep[]; edges: AttemptEdge[]; partial: boolean; emptyOutputs: Map<string, Set<number>>
}

function stepStatus(value: string | undefined, failed: boolean): FlowStepStatus {
  if (failed || value === 'error' || value === 'crashed') return 'error'
  if (value === 'success' || value === 'waiting' || value === 'running' || value === 'skipped') return value
  return 'no-data'
}

function snapshot(raw: unknown, workflowId: string): Graph | undefined {
  const graph = schema.safeParse(raw)
  if (!graph.success || (graph.data.id && graph.data.id !== workflowId)) return
  const nodes = new Map<string, Omit<FlowGraphNode, 'status'>>()
  let partial = graph.data.nodes.length > maxNodes
  for (const rawNode of graph.data.nodes.slice(0, maxNodes)) {
    const parsed = node.safeParse(rawNode)
    if (parsed.success) nodes.set(parsed.data.name, parsed.data)
    else partial = true
  }
  if (!nodes.size) return
  const edges = new Map<string, Omit<FlowGraphEdge, 'observed'>>()
  for (const [from, ports] of Object.entries(graph.data.connections ?? {})) {
    if (!nodes.has(from)) continue
    for (const [channel, outputs] of Object.entries(ports)) {
      for (const [output, targets] of outputs.entries()) {
        if (!Array.isArray(targets)) continue
        for (const target of targets) {
          const parsed = connection.safeParse(target)
          if (!parsed.success || !nodes.has(parsed.data.node)) continue
          const to = parsed.data.node
          const input = parsed.data.index
          if (edges.size >= maxEdges) { partial = true; break }
          edges.set(JSON.stringify([from, to, channel, output, input]), { from, to, channel, output, input })
        }
      }
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()], partial }
}

function evidence(data: Execution | undefined): StepEvidence {
  const result = data?.data?.resultData
  const entries = Object.entries(result?.runData ?? {})
  const steps: (FlowStep & { order: number })[] = []
  const edges: AttemptEdge[] = []
  const emptyOutputs = new Map<string, Set<number>>()
  let partial = entries.length > maxNodes
  outer: for (const [node, rawAttempts] of entries.slice(0, maxNodes)) {
    if (!name.safeParse(node).success || !Array.isArray(rawAttempts)) { partial = true; continue }
    for (const [key, raw] of rawAttempts.entries()) {
      if (steps.length >= maxSteps) { partial = true; break outer }
      const parsed = attempt.safeParse(raw)
      if (!parsed.success) { partial = true; continue }
      const value = parsed.data
      const failed = Boolean(value.error || value.redactedError)
      const status = stepStatus(value.executionStatus, failed)
      if (rawAttempts.length === 1 && status === 'success' && value.data?.main) {
        const empty = new Set<number>()
        for (const [output, items] of value.data.main.entries()) {
          if (Array.isArray(items) && !items.length) empty.add(output)
        }
        emptyOutputs.set(node, empty)
      }
      steps.push({
        node, attempt: key + 1, status, startMs: value.startTime ?? null, durationMs: value.executionTime ?? null,
        order: value.executionIndex ?? Number.MAX_SAFE_INTEGER,
        ...(value.redactedError?.type ? { errorType: value.redactedError.type } : {}),
      })
      for (const source of (value.source ?? []).slice(0, 100)) {
        const previous = origin.safeParse(source)
        if (!previous.success) continue
        if (edges.length >= maxEdges) { partial = true; break }
        edges.push({ from: previous.data.previousNode, to: node, output: previous.data.previousNodeOutput })
      }
    }
  }
  steps.sort((a, b) => (a.startMs ?? Number.MAX_SAFE_INTEGER) - (b.startMs ?? Number.MAX_SAFE_INTEGER) || a.order - b.order)
  return { steps: steps.map(({ order: _, ...step }) => step), edges, partial, emptyOutputs }
}

function buildGraph(topology: Graph | undefined, trace: StepEvidence, kind: FlowRunDetail['graph']['kind'], status: string) {
  const statuses = new Map<string, FlowStepStatus>()
  for (const step of trace.steps) statuses.set(step.node, step.status)
  const skipped = kind === 'snapshot' && status === 'success' && trace.steps.length > 0 && !trace.partial && !topology?.partial
  const nodes = new Map<string, FlowGraphNode>()
  for (const node of topology?.nodes ?? []) {
    nodes.set(node.name, { ...node, status: statuses.get(node.name) ?? (skipped ? 'skipped' : 'no-data') })
  }
  for (const [name, status] of statuses) if (!nodes.has(name) && nodes.size < maxNodes) nodes.set(name, { name, status })

  const edges: FlowGraphEdge[] = (topology?.edges ?? []).map(edge => ({ ...edge, observed: false }))
  const observed = new Set<string>()
  for (const origin of trace.edges) {
    if (!nodes.has(origin.from) || !nodes.has(origin.to)) continue
    const key = JSON.stringify([origin.from, origin.to, origin.output])
    if (observed.has(key)) continue
    observed.add(key)
    const candidates = edges.filter(edge => edge.from === origin.from && edge.to === origin.to &&
      (origin.output === undefined || edge.output === origin.output))
    if (candidates.length === 1 && kind !== 'current') candidates[0].observed = true
    else if (edges.length < maxEdges) edges.push({ ...origin, channel: 'recorded', observed: true })
  }
  if (kind === 'snapshot' && (status === 'error' || status === 'crashed') && !trace.partial && !topology?.partial) {
    for (const node of nodes.values()) {
      if (node.status !== 'no-data' || statuses.has(node.name)) continue
      const inbound = edges.filter(edge => edge.to === node.name && edge.channel !== 'recorded')
      if (inbound.length && inbound.every(edge => edge.channel === 'main' && edge.output !== undefined &&
        trace.emptyOutputs.get(edge.from)?.has(edge.output))) {
        node.status = 'skipped'
      }
    }
  }
  return { nodes: [...nodes.values()], edges }
}

export async function n8nRunDetail(request: typeof fetch, url: string, key: string, run: FlowRun): Promise<FlowRunDetail> {
  const signal = AbortSignal.timeout(10_000)
  const workflow = encodeURIComponent(run.workflowId)
  const id = encodeURIComponent(run.id)
  const read = (path: string) => readN8n(request, url, key, path, signal, true, maxBytes)
  let data: Execution | undefined
  let note: string | undefined
  try {
    const raw = await read('/executions/' + id + '?includeData=true&redactExecutionData=true')
    if (raw === null) note = 'Execution details are no longer available from n8n.'
    else {
      const parsed = execution.safeParse(raw)
      if (!parsed.success || parsed.data.id !== run.id || parsed.data.workflowId !== run.workflowId) {
        throw new SettingsError(502, 'The n8n API returned invalid execution details.')
      }
      data = parsed.data
    }
  } catch (error) {
    if (!(error instanceof SettingsError)) throw error
    note = error.message
  }

  const trace = evidence(data)
  let topology = snapshot(data?.workflowData, run.workflowId)
  let kind: FlowRunDetail['graph']['kind'] = topology ? 'snapshot' : 'unavailable'
  if (!topology && !signal.aborted) {
    try { topology = snapshot(await read('/workflows/' + workflow), run.workflowId) }
    catch (error) {
      if (!(error instanceof SettingsError)) throw error
      note ??= error.message
    }
    if (topology) kind = 'current'
  }
  if (!topology && trace.steps.length) kind = 'recorded'
  if (trace.partial || topology?.partial) note ??= 'Some recorded data could not be displayed.'
  if (!trace.steps.length) note ??= 'n8n did not return recorded steps for this execution.'
  const tags = z.object({ traceId: z.unknown().optional(), trace_id: z.unknown().optional() }).nullish().safeParse(data?.customData)
  const traceId = tags.success ? [tags.data?.traceId, tags.data?.trace_id].find(
    (id): id is string => typeof id === 'string' && /^[a-f0-9]{32}$/.test(id) && !/^0+$/.test(id)
  ) : undefined
  const status = data?.status ?? run.status
  const graph = buildGraph(topology, trace, kind, status)
  return {
    run: { ...run, status }, n8nUrl: url + '/workflow/' + workflow + '/executions/' + id,
    graph: { kind, ...(kind === 'snapshot' && data?.workflowVersionId ? { version: data.workflowVersionId } : {}), ...graph },
    steps: trace.steps,
    ...(traceId ? { traceId } : {}),
    ...(note ? { note } : {}),
    ...(data?.data?.resultData?.redactedError?.type ? { errorType: data.data.resultData.redactedError.type } : {}),
  }
}
