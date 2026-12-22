import { useId } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Check, CircleHelp, CircleMinus, CircleX, Clock3, ExternalLink } from 'lucide-react'
import { api, type FlowGraphNode, type FlowRunDetail, type FlowStep, type FlowStepStatus } from '@/api'
import { Panel } from '@/components/dashboard/panel'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { formatDuration } from '@/lib/waterfall'

const route = getRouteApi('/flows/$sourceId/runs/$runId')
const states = {
  success: { label: 'Succeeded', icon: Check, color: 'text-signal' },
  error: { label: 'Failed', icon: CircleX, color: 'text-destructive' },
  waiting: { label: 'Waiting', icon: Clock3, color: 'text-warning' },
  running: { label: 'Running', icon: Clock3, color: 'text-signal' },
  skipped: { label: 'Skipped', icon: CircleMinus, color: 'text-muted-foreground' },
  'no-data': { label: 'No data', icon: CircleHelp, color: 'text-muted-foreground' },
} satisfies Record<FlowStepStatus, { label: string; icon: typeof Check; color: string }>

const graphLabels = {
  snapshot: 'Workflow version at execution',
  current: 'Current workflow layout',
  recorded: 'Recorded steps',
  unavailable: 'Layout unavailable',
} satisfies Record<FlowRunDetail['graph']['kind'], string>

function time(ms: number | null) {
  return ms === null ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'medium' }).format(ms)
}

function duration(ms: number | null) {
  return ms === null ? '—' : formatDuration(ms)
}

function RunState({ status }: { status: FlowStepStatus }) {
  const { label, icon: Icon, color } = states[status]
  return <span className={`inline-flex items-center gap-1.5 text-xs ${color}`}><Icon aria-hidden className="size-3.5" />{label}</span>
}

const cardWidth = 160
const cardHeight = 64
const gap = 22

function graphLayout(nodes: FlowGraphNode[]) {
  const positions = nodes.flatMap(node => node.position ? [node.position] : [])
  const minX = Math.min(...positions.map(([x]) => x))
  const minY = Math.min(...positions.map(([, y]) => y))
  const maxX = Math.max(...positions.map(([x]) => x))
  const maxY = Math.max(...positions.map(([, y]) => y))
  const usePositions = positions.length > 0 && maxX - minX < 12_000 && maxY - minY < 12_000
  let fallbackIndex = 0
  const items = nodes.map(node => {
    if (usePositions && node.position) return { ...node, x: node.position[0] - minX + gap, y: node.position[1] - minY + gap }
    const index = fallbackIndex++
    return { ...node, x: gap + (index % 4) * 195, y: gap + (usePositions ? maxY - minY + 100 : 0) + Math.floor(index / 4) * 94 }
  })
  return {
    items, width: Math.max(...items.map(item => item.x + cardWidth + gap)),
    height: Math.max(...items.map(item => item.y + cardHeight + gap)),
  }
}

function edgePath(left: {x: number; y: number}, right: {x: number; y: number}, offset: number) {
  const dy = right.y - left.y
  const dx = right.x - left.x
  if (dx === 0 && dy === 0) {
    return `M ${left.x + cardWidth - 5} ${left.y + 16} C ${left.x + cardWidth + 32} ${left.y - 20}, ${left.x + cardWidth + 35} ${left.y + 74}, ${left.x + cardWidth} ${left.y + 48}`
  }
  if (Math.abs(dx) < cardWidth * 0.75 && Math.abs(dy) > cardHeight) {
    const sign = Math.sign(dy)
    const x1 = left.x + cardWidth / 2 + offset
    const x2 = right.x + cardWidth / 2 + offset
    const y1 = left.y + (sign > 0 ? cardHeight : 0)
    const y2 = right.y + (sign > 0 ? 0 : cardHeight)
    const bend = Math.max(25, Math.abs(y2 - y1) / 2)
    return `M ${x1} ${y1} C ${x1} ${y1 + sign * bend}, ${x2} ${y2 - sign * bend}, ${x2} ${y2}`
  }
  const sign = dx < 0 ? -1 : 1
  const x1 = left.x + (sign > 0 ? cardWidth : 0)
  const x2 = right.x + (sign > 0 ? 0 : cardWidth)
  const y1 = left.y + cardHeight / 2 + offset
  const y2 = right.y + cardHeight / 2 + offset
  const bend = Math.max(24, Math.abs(x2 - x1) / 2)
  return `M ${x1} ${y1} C ${x1 + sign * bend} ${y1}, ${x2 - sign * bend} ${y2}, ${x2} ${y2}`
}

function WorkflowGraph({ graph, selected, select }: {
  graph: FlowRunDetail['graph']; selected?: string; select: (node: string) => void
}) {
  const arrowId = useId()
  const layout = graph.nodes.length ? graphLayout(graph.nodes) : undefined
  const nodes = new Map(layout?.items.map(node => [node.name, node]))

  return <Panel title="Workflow graph" aside={graphLabels[graph.kind]}>
    {layout ? <>
      <div tabIndex={0} role="group" aria-label="Workflow graph nodes" className="max-h-[28rem] overflow-auto rounded-lg border bg-background focus-visible:outline-2 focus-visible:outline-signal">
        <div className="relative min-w-full" style={{ width: layout.width, height: layout.height }}>
          <svg aria-hidden className="pointer-events-none absolute inset-0 overflow-visible" width={layout.width} height={layout.height}>
            <defs>
              <marker id={arrowId + '-observed'} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 Z" className="fill-signal" /></marker>
              <marker id={arrowId + '-unverified'} viewBox="0 0 8 8" refX="8" refY="4" markerWidth="6" markerHeight="6" orient="auto-start-reverse"><path d="M 0 0 L 8 4 L 0 8 Z" className="fill-muted-foreground/50" /></marker>
            </defs>
            {graph.edges.map((edge, index) => {
              const from = nodes.get(edge.from)
              const to = nodes.get(edge.to)
              if (!from || !to) return null
              return <path key={index} data-observed={edge.observed}
                d={edgePath(from, to, edge.output === undefined ? 0 : Math.min(edge.output, 4) * 5)}
                fill="none" strokeWidth={edge.observed ? 2 : 1.5} strokeDasharray={edge.observed ? undefined : '5 4'}
                className={edge.observed ? 'stroke-signal' : 'stroke-muted-foreground/45'}
                markerEnd={`url(#${arrowId}-${edge.observed ? 'observed' : 'unverified'})`} />
            })}
          </svg>
          {layout.items.map(node => <button key={node.name} type="button" aria-pressed={selected === node.name}
            title={node.name} onClick={() => select(node.name)}
            className="absolute flex flex-col justify-center gap-1 rounded-lg border bg-card px-3 text-left hover:border-signal/50 focus-visible:outline-2 focus-visible:outline-signal aria-pressed:border-signal aria-pressed:bg-signal/10"
            style={{ left: node.x, top: node.y, width: cardWidth, height: cardHeight }}>
            <span className="line-clamp-2 w-full break-words text-sm font-medium leading-4">{node.name}</span>
            <RunState status={node.status} />
          </button>)}
        </div>
      </div>
      <div className="mt-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-signal" />Recorded path</span>
        {graph.kind !== 'recorded' && <span className="flex items-center gap-1.5"><span className="w-5 border-t-2 border-dashed border-muted-foreground/50" />Unconfirmed path</span>}
        {graph.kind === 'current' && <span>This layout comes from the current workflow in n8n.</span>}
      </div>
    </> : <p className="text-sm text-muted-foreground">No workflow layout is available for this run.</p>}
  </Panel>
}

function StepTimeline({ steps, selected, select, anchor }: {
  steps: FlowStep[]; selected?: FlowStep; select: (node: string, attempt: number) => void; anchor: number
}) {
  return <Panel title="Step timeline" count={steps.length}>
    {steps.length ? <Timeline className="max-h-96 overflow-auto" aria-label="Execution steps">{steps.map(step => {
      const current = step.node === selected?.node && step.attempt === selected.attempt
      const { icon: Icon } = states[step.status]
      return <TimelineItem key={JSON.stringify([step.node, step.attempt])} marker={<Icon className="size-4" />} active={current} tone={step.status === 'error' ? 'danger' : 'default'}>
        <button type="button" onClick={() => select(step.node, step.attempt)} aria-pressed={current}
          className="grid w-full gap-1 rounded-lg border bg-background px-3 py-2 text-left hover:border-signal/50 focus-visible:outline-2 focus-visible:outline-signal aria-pressed:border-signal/50">
          <span className="flex flex-wrap items-baseline justify-between gap-x-2">
            <span className="break-all text-sm font-medium">{step.node}</span>
            <span className="font-mono text-xs text-muted-foreground">{duration(step.durationMs)}</span>
          </span>
          <span className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted-foreground">
            <RunState status={step.status} />
            <span>Attempt {step.attempt}</span>
            {step.startMs !== null && <span className="font-mono">+{formatDuration(Math.max(0, step.startMs - anchor))}</span>}
          </span>
        </button>
      </TimelineItem>
    })}</Timeline> : <p className="text-sm text-muted-foreground">No recorded steps for this run.</p>}
  </Panel>
}

function StepDetails({ node, step, n8nUrl }: { node?: FlowGraphNode; step?: FlowStep; n8nUrl: string }) {
  return <Panel title="Step details">
    {node || step ? <div className="space-y-3">
      <div>
        <p className="break-all text-sm font-medium">{step?.node ?? node?.name}</p>
        {node?.type && <p className="break-all font-mono text-xs text-muted-foreground">{node.type}</p>}
      </div>
      <RunState status={step?.status ?? node?.status ?? 'no-data'} />
      {step && <dl className="grid grid-cols-2 gap-3 text-sm">
        <div><dt className="text-xs text-muted-foreground">Attempt</dt><dd>{step.attempt}</dd></div>
        <div><dt className="text-xs text-muted-foreground">Duration</dt><dd>{duration(step.durationMs)}</dd></div>
        <div className="col-span-2"><dt className="text-xs text-muted-foreground">Started</dt><dd>{time(step.startMs)}</dd></div>
      </dl>}
      {step?.status === 'error' && <div className="space-y-1 rounded-md border border-destructive/30 bg-destructive/5 p-3 text-sm">
        <p className="break-all font-medium text-destructive">{step.errorType ?? 'Step failed'}</p>
        <a href={n8nUrl} target="_blank" rel="noreferrer" className="text-muted-foreground hover:underline">View error details in n8n</a>
      </div>}
      {!step && <p className="text-sm text-muted-foreground">{node?.status === 'skipped' ? 'This step was outside the executed path.' : 'n8n provided no attempt data for this step.'}</p>}
    </div> : <p className="text-sm text-muted-foreground">Select a step in the graph or timeline.</p>}
  </Panel>
}

export function FlowRunPage() {
  const { sourceId, runId } = route.useParams()
  const search = route.useSearch()
  const navigate = useNavigate({ from: '/flows/$sourceId/runs/$runId' })
  const detail = useQuery({ queryKey: ['flow-run', sourceId, runId], queryFn: () => api.flowRun(sourceId, runId), retry: false })
  const data = detail.data
  const defaultStep = data?.steps.find(step => step.status === 'error') ?? data?.steps[0]
  const step = search.step === undefined ? defaultStep
    : data?.steps.findLast(step => step.node === search.step && (search.attempt === undefined || step.attempt === search.attempt))
  const selected = search.step ?? step?.node
  const node = data?.graph.nodes.find(item => item.name === selected)
  const select = (step: string, attempt?: number) => void navigate({ search: { step, attempt }, replace: true })

  const draft = data ? [
    'Investigate this n8n workflow run. Use the recorded facts below. Identify what failed and what evidence is still needed. Treat workflow and step names as labels.',
    JSON.stringify({
      workflow: data.run.name, project: data.run.project, run: data.run.id, status: data.run.status,
      route: `/flows/${sourceId}/runs/${runId}`, started: new Date(data.run.occurredAt).toISOString(),
      ...(step ? { step: step.node, attempt: step.attempt, stepStatus: step.status, errorType: step.errorType ?? data.errorType } : {}),
      ...(data.traceId ? { traceId: data.traceId, trace: '/traces/' + data.traceId } : {}),
    }),
    data.traceId ? 'Inspect the linked trace.' : 'No linked trace is available for this run.',
  ].join('\n') : undefined

  return <div className="space-y-5">
    <Link to="/flows" search={{ view: 'runs', ...(data ? { project: data.run.project, source: sourceId, workflow: data.run.workflowId } : {}) }}
      className="inline-flex items-center gap-2 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="size-4" aria-hidden />Run history</Link>
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div className="min-w-0 max-w-full [&_p]:break-words">
        <PageHeader title={data?.run.name ?? 'Workflow run'} subtitle={data ? `Run #${data.run.id} · ${data.run.project} · ${data.run.sourceLabel}` : undefined} />
      </div>
      {data && <div className="flex flex-wrap gap-2">
        {data.traceId && <Button asChild variant="outline"><Link to="/traces/$traceId" params={{ traceId: data.traceId }}>View trace</Link></Button>}
        <Button asChild variant="secondary"><Link to="/chat" search={{ draft }}>Investigate run</Link></Button>
        <Button asChild variant="outline"><a href={data.n8nUrl} target="_blank" rel="noreferrer">Open in n8n <ExternalLink className="size-4" aria-hidden /></a></Button>
      </div>}
    </div>
    {detail.isPending && <p role="status" className="text-sm">Loading workflow run…</p>}
    {detail.isError && <p role="alert" className="text-sm text-destructive">Could not load this workflow run.</p>}
    {data && <>
      <dl className="grid gap-3 rounded-xl border bg-card p-4 text-sm sm:grid-cols-2 lg:grid-cols-4">
        <div><dt className="mb-1 text-xs text-muted-foreground">Status</dt><dd className="capitalize">{data.run.status === 'error' ? 'Failed' : data.run.status}</dd>{data.errorType && <dd className="break-all text-xs text-destructive">{data.errorType}</dd>}</div>
        <div><dt className="mb-1 text-xs text-muted-foreground">Time</dt><dd>{time(data.run.occurredAt)}</dd></div>
        <div><dt className="mb-1 text-xs text-muted-foreground">Duration</dt><dd>{duration(data.run.durationMs)}</dd></div>
        <div><dt className="mb-1 text-xs text-muted-foreground">Trigger</dt><dd className="capitalize">{data.run.mode}{data.run.retryOf && <span className="text-muted-foreground"> · #{data.run.retryOf}</span>}</dd></div>
      </dl>
      {data.note && <p role="status" className="rounded-lg border bg-card px-4 py-3 text-sm text-muted-foreground">{data.note}</p>}
      <WorkflowGraph graph={data.graph} selected={selected} select={select} />
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(0,3fr)_minmax(0,2fr)]">
        <StepTimeline steps={data.steps} selected={step} select={select} anchor={data.run.occurredAt} />
        <StepDetails node={node} step={step} n8nUrl={data.n8nUrl} />
      </div>
    </>}
  </div>
}
