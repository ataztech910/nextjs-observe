import type { N8nHistoryDays, N8nWorkflow } from './n8n-types.js'

export const flowStatuses = ['success', 'failed', 'running', 'waiting', 'canceled'] as const
export type FlowStatus = typeof flowStatuses[number]
export type FlowSearch = { project?: string; source?: string; workflow?: string; status?: FlowStatus; days?: N8nHistoryDays }

export type FlowSource = {
  id: string; project: string; label: string; historyDays: N8nHistoryDays; workflows: N8nWorkflow[]
}

export type FlowStats = {
  runs: number; failures: number; completed: number; p95Ms: number | null; lastRunMs: number | null
}

type WorkflowIdentity = {
  sourceId: string; sourceLabel: string; project: string; workflowId: string; name: string
}

export type FlowSummary = WorkflowIdentity & FlowStats & { active: boolean }
export type FlowRun = WorkflowIdentity & {
  id: string; status: string; mode: string; occurredAt: number; durationMs: number | null; retryOf: string | null
}
export type FlowReport = {
  fromMs: number; toMs: number; total: FlowStats; workflows: FlowSummary[];
  series: { startMs: number; runs: number; failures: number }[]
}
export type FlowRunPage = { runs: FlowRun[]; nextCursor: string | null }

export type FlowStepStatus = 'success' | 'error' | 'waiting' | 'running' | 'skipped' | 'no-data'
export type FlowStep = {
  node: string; attempt: number; status: FlowStepStatus; startMs: number | null; durationMs: number | null; errorType?: string
}
export type FlowGraphNode = { name: string; type?: string; position?: [number, number]; status: FlowStepStatus }
export type FlowGraphEdge = { from: string; to: string; channel: string; output?: number; input?: number; observed: boolean }
export type FlowRunDetail = {
  run: FlowRun; n8nUrl: string;
  graph: { kind: 'snapshot' | 'current' | 'recorded' | 'unavailable'; version?: string; nodes: FlowGraphNode[]; edges: FlowGraphEdge[] };
  steps: FlowStep[]; note?: string; errorType?: string; traceId?: string;
}

export type N8nFailure = {
  sourceId: string; url: string; project: string; workflowId: string; name: string;
  runId: string; failedAt: number
}

export interface FlowBoardQueries {
  sources(): Promise<FlowSource[]>
  metrics(search: FlowSearch): Promise<FlowStats>
  trend(search: FlowSearch): Promise<Pick<FlowReport, 'fromMs' | 'toMs' | 'series'>>
}
