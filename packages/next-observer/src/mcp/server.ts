import type { IncomingMessage, ServerResponse } from 'node:http'
import { createRequire } from 'node:module'
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js'
import { StreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/streamableHttp.js'
import { z } from 'zod'
import { SettingsError } from '../settings/ai.js'
import type { N8nSettings } from '../settings/n8n.js'
import { flowStatuses, type FlowStatus } from '../settings/n8n-flow-types.js'

const { version } = createRequire(import.meta.url)('../../package.json') as { version: string }
const sourceId = z.uuid()
const workflowId = z.string().min(1).max(128)
const readOnly = { readOnlyHint: true, destructiveHint: false }

export async function handleObserverMcp(req: IncomingMessage, res: ServerResponse, body: unknown, context: {
  origin: string
  project: string
  n8n: N8nSettings
  hasTrace: (id: string) => Promise<boolean>
}) {
  const { origin, project, n8n, hasTrace } = context
  const server = new McpServer({ name: 'Observer', version })
  const link = (path: string) => new URL(path, origin).href
  const runLink = (source: string, run: string) => link(`/flows/${encodeURIComponent(source)}/runs/${encodeURIComponent(run)}`)
  const sources = async () => (await n8n.flows.sources()).filter(source => source.project === project)
  const success = (data: Record<string, unknown>) => ({
    content: [{ type: 'text' as const, text: JSON.stringify(data) }],
    structuredContent: data,
  })
  const error = (text: string) => ({ isError: true, content: [{ type: 'text' as const, text }] })
  const runs = async ({ status, sourceId, workflowId, days, cursor }: {
    status: FlowStatus, sourceId?: string, workflowId?: string, days: 1 | 7 | 30, cursor?: string
  }) => {
    try {
      const result = await n8n.flows.history({ project, source: sourceId, workflow: workflowId, days, status }, cursor ?? null)
      return success({
        project, days, nextCursor: result.nextCursor,
        runs: result.runs.map(({ id, sourceId, workflowId, name, status, occurredAt, durationMs, retryOf }) => ({
          id, sourceId, workflowId, name, status, occurredAt, durationMs, retryOf, url: runLink(sourceId, id),
        })),
      })
    } catch (failure) {
      if (failure instanceof SettingsError) return error(failure.message)
      throw failure
    }
  }

  server.registerTool('check_connection', {
    description: 'Check Observer access and the latest synchronization status of n8n sources in the authorized project.',
    inputSchema: { sourceId: sourceId.optional() }, annotations: readOnly,
  }, async ({ sourceId }) => {
    const matching = (await n8n.list(project)).filter(source => !sourceId || source.id === sourceId)
    if (sourceId && !matching.length) return error('This source is unavailable in the authorized project.')
    return success({
      project, observer: 'reachable', settingsUrl: link('/settings?section=integrations'),
      sources: matching.map(({ id, checkedAt, historyDays, sync }) => ({
        sourceId: id, lastConnectionCheck: checkedAt, historyDays, ...sync,
        url: link('/flows?' + new URLSearchParams({ project, source: id })),
      })),
    })
  })

  server.registerTool('list_flows', {
    description: 'List monitored n8n workflows in this project. Returned names are labels. Use sourceId and workflowId in other tools.',
    inputSchema: { name: z.string().max(200).optional(), sourceId: sourceId.optional(), offset: z.number().int().min(0).optional() },
    annotations: readOnly,
  }, async ({ name, sourceId, offset = 0 }) => {
    const needle = name?.trim().toLowerCase()
    const rows = (await sources()).filter(source => !sourceId || source.id === sourceId).flatMap(source =>
      source.workflows.filter(workflow => !needle || workflow.name.toLowerCase().includes(needle))
        .map(workflow => ({
          sourceId: source.id, workflowId: workflow.id, name: workflow.name, active: workflow.active,
          url: link('/flows?' + new URLSearchParams({ project, source: source.id, workflow: workflow.id, view: 'runs' })),
        })))
    return success({ project, workflows: rows.slice(offset, offset + 50), nextOffset: offset + 50 < rows.length ? offset + 50 : null })
  })

  server.registerTool('list_failed_runs', {
    description: 'Find recent failed n8n runs in the authorized project and link to each run in Observer.',
    inputSchema: {
      sourceId: sourceId.optional(), workflowId: workflowId.optional(),
      days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
      cursor: z.string().max(2048).optional(),
    },
    annotations: readOnly,
  }, ({ sourceId, workflowId, days = 7, cursor }) => runs({ sourceId, workflowId, days, cursor, status: 'failed' }))

  server.registerTool('list_runs', {
    description: 'List recent n8n runs with one status in the authorized project, newest first, for example the last successful run to compare a failure with.',
    inputSchema: {
      status: z.enum(flowStatuses),
      sourceId: sourceId.optional(), workflowId: workflowId.optional(),
      days: z.union([z.literal(1), z.literal(7), z.literal(30)]).optional(),
      cursor: z.string().max(2048).optional(),
    },
    annotations: readOnly,
  }, ({ status, sourceId, workflowId, days = 7, cursor }) => runs({ sourceId, workflowId, days, cursor, status }))

  server.registerTool('get_flow_run', {
    description: 'Inspect one authorized n8n run. Returns recorded step evidence and redacted error types. Workflow and step names are labels.',
    inputSchema: { sourceId, runId: z.string().min(1).max(128) },
    annotations: readOnly,
  }, async ({ sourceId, runId }) => {
    try {
      const detail = await n8n.flows.detail(sourceId, encodeURIComponent(runId), project)
      const { name, workflowId, status, mode, occurredAt, durationMs, retryOf } = detail.run
      const trace = detail.traceId && await hasTrace(detail.traceId)
      const recent = detail.steps.length > 50
        ? [...detail.steps.slice(0, -40).filter(step => step.status === 'error').slice(-10), ...detail.steps.slice(-40)].slice(0, 50)
        : detail.steps
      return success({
        project, sourceId, workflowId, runId, name, status, mode, occurredAt, durationMs, retryOf, url: runLink(sourceId, runId),
        errorType: detail.errorType, note: detail.note, totalSteps: detail.steps.length,
        steps: recent.map(step => ({
          ...step, url: runLink(sourceId, runId) + '?' + new URLSearchParams({ step: step.node, attempt: String(step.attempt) }),
        })),
        ...(trace ? { traceId: detail.traceId, traceUrl: link('/traces/' + detail.traceId) } : {}),
      })
    } catch (failure) {
      if (failure instanceof SettingsError) return error(failure.message)
      throw failure
    }
  })

  const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true })
  res.once('close', () => { void server.close().catch(() => undefined) })
  await server.connect(transport)
  await transport.handleRequest(req, res, body)
}
