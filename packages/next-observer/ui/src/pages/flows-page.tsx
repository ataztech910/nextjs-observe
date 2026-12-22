import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { formatOverviewTime } from '@/lib/overview-period'
import { api, type FlowReport, type FlowRun, type FlowSearch, type FlowSource, type FlowStats, type FlowSummary } from '@/api'
import { Legend, Panel } from '@/components/dashboard/panel'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'

const route = getRouteApi('/flows')
const refresh = 30_000
const control = 'h-9 w-full min-w-0 rounded-md border bg-background px-2.5 text-sm'
const viewButton = 'aria-pressed:border-signal/40 aria-pressed:bg-signal/10 aria-pressed:text-signal'
const statuses: Record<NonNullable<FlowSearch['status']>, string> = {
  success: 'Succeeded', failed: 'Failed', running: 'Running', waiting: 'Waiting', canceled: 'Canceled',
}
const textStatus: Record<string, string> = { error: 'Failed', crashed: 'Crashed', new: 'Queued', cancelled: 'Canceled', ...statuses }

function duration(ms: number | null) {
  if (ms === null) return '—'
  if (ms < 1000) return `${ms} ms`
  if (ms < 60_000) return `${(ms / 1000).toFixed(1)} s`
  return `${(ms / 60_000).toFixed(1)} min`
}

function rate(stats: FlowStats) {
  return stats.completed ? `${(100 * stats.failures / stats.completed).toLocaleString(undefined, { maximumFractionDigits: 1 })}%` : '—'
}

function dateTime(ms: number | null) {
  return ms === null ? '—' : new Intl.DateTimeFormat(undefined, { dateStyle: 'medium', timeStyle: 'short' }).format(ms)
}

export function FlowsPage() {
  const sources = useQuery({ queryKey: ['flow-sources'], queryFn: api.flowSources, staleTime: refresh, retry: false })
  return <div className="space-y-5">
    <PageHeader title="Flows" subtitle="Workflow runs, failures and duration from connected n8n instances." />
    {sources.isPending && <p role="status">Loading workflow sources…</p>}
    {sources.isError && <p role="alert" className="text-sm text-destructive">Could not load workflow sources.</p>}
    {sources.data?.length === 0 && <div className="space-y-3 rounded-xl border bg-card p-5">
      <h2 className="font-medium">Connect a workflow source</h2>
      <p className="text-sm text-muted-foreground">Connect n8n and select the workflows you want to monitor.</p>
      <Link to="/settings" search={{ section: 'integrations' }} className="text-sm font-medium text-signal hover:underline">Open Integrations</Link>
    </div>}
    {sources.data && sources.data.length > 0 && <FlowsDashboard sources={sources.data} />}
  </div>
}

function FlowsDashboard({ sources }: { sources: FlowSource[] }) {
  const search = route.useSearch()
  const navigate = useNavigate({ from: '/flows' })
  const filtersKey = JSON.stringify(search)
  const section = search.view ?? 'workflows'
  const [pages, setPages] = useState<{ filters: string; cursors: string[] }>()
  const cursors = pages?.filters === filtersKey ? pages.cursors : []
  const cursor = cursors.at(-1)
  const report = useQuery({ queryKey: ['flow-report', search], queryFn: () => api.flowReport(search), refetchInterval: refresh, retry: false })
  const history = useQuery({
    queryKey: ['flow-runs', search, cursor], queryFn: () => api.flowRuns(search, cursor), enabled: section === 'runs',
    refetchInterval: cursor ? false : refresh, retry: false,
  })
  const patch = (change: Partial<typeof search>) => {
    setPages(undefined)
    void navigate({ search: previous => ({ ...previous, ...change }), replace: true })
  }
  const projects = [...new Set(sources.map(source => source.project))]
  const projectSources = sources.filter(source => !search.project || source.project === search.project)
  const filteredSources = projectSources.filter(source => !search.source || source.id === search.source)
  const selectedWorkflow = search.source && search.workflow ? JSON.stringify([search.source, search.workflow]) : ''

  return <>
    <div role="group" aria-label="Flow filters" className="grid gap-3 rounded-xl border bg-card p-4 sm:grid-cols-2 xl:grid-cols-5">
      <div className="min-w-0 space-y-1">
        <label htmlFor="flow-project" className="block text-xs text-muted-foreground">Project</label>
        <select id="flow-project" className={control} value={search.project ?? ''} onChange={event => patch({ project: event.target.value || undefined, source: undefined, workflow: undefined })}>
          <option value="">All projects</option>
          {projects.map(project => <option value={project} key={project}>{project}</option>)}
        </select>
      </div>
      <div className="min-w-0 space-y-1">
        <label htmlFor="flow-source" className="block text-xs text-muted-foreground">n8n instance</label>
        <select id="flow-source" className={control} value={search.source ?? ''} onChange={event => patch({ source: event.target.value || undefined, workflow: undefined })}>
          <option value="">All instances</option>
          {projectSources.map(source => <option value={source.id} key={source.id}>{source.label} · {source.project}</option>)}
        </select>
      </div>
      <div className="min-w-0 space-y-1">
        <label htmlFor="flow-workflow" className="block text-xs text-muted-foreground">Workflow</label>
        <select id="flow-workflow" className={control} value={selectedWorkflow} onChange={event => {
          if (!event.target.value) { patch({ workflow: undefined }); return }
          const [source, workflow] = JSON.parse(event.target.value) as [string, string]
          patch({ source, workflow })
        }}>
          <option value="">All workflows</option>
          {filteredSources.map(source => <optgroup key={source.id} label={`${source.label} · ${source.project}`}>
            {source.workflows.map(workflow => <option key={workflow.id} value={JSON.stringify([source.id, workflow.id])}>{workflow.name}</option>)}
          </optgroup>)}
        </select>
      </div>
      <div className="min-w-0 space-y-1">
        <label htmlFor="flow-status" className="block text-xs text-muted-foreground">Status</label>
        <select id="flow-status" className={control} value={search.status ?? ''} onChange={event => {
          const status = (Object.keys(statuses) as NonNullable<FlowSearch['status']>[]).find(value => value === event.target.value)
          patch({ status })
        }}>
          <option value="">All statuses</option>
          {Object.entries(statuses).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </div>
      <div className="min-w-0 space-y-1">
        <label htmlFor="flow-period" className="block text-xs text-muted-foreground">Period</label>
        <select id="flow-period" className={control} value={search.days ?? 7} onChange={event => patch({ days: event.target.value === '1' ? 1 : event.target.value === '30' ? 30 : undefined })}>
          <option value={1}>Last 24 hours</option>
          <option value={7}>Last 7 days</option>
          <option value={30}>Last 30 days</option>
        </select>
      </div>
    </div>

    {filteredSources.some(source => source.historyDays < (search.days ?? 7)) &&
      <p className="text-xs text-muted-foreground">Some instances are configured to import a shorter period.</p>}
    {report.isPending && <p role="status" className="text-sm text-muted-foreground">Loading flow statistics…</p>}
    {report.isError && <p role="alert" className="text-sm text-destructive">Could not load flow statistics.</p>}
    {report.data && <>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <FlowMetric title="Runs" value={report.data.total.runs.toLocaleString()} />
        <FlowMetric title="Failures" value={report.data.total.failures.toLocaleString()} negative={report.data.total.failures > 0} />
        <FlowMetric title="Failure rate" value={rate(report.data.total)} description="Among successful and failed runs" />
        <FlowMetric title="p95 duration" value={duration(report.data.total.p95Ms)} description="Completed runs with timing" />
      </div>
      <RunChart report={report.data} />
    </>}

    <section className="space-y-3">
      <div role="group" aria-label="Flow data view" className="flex flex-wrap gap-2">
        <Button type="button" aria-pressed={section === 'workflows'} variant="outline" className={viewButton} onClick={() => patch({ view: undefined })}>Workflows</Button>
        <Button type="button" aria-pressed={section === 'runs'} variant="outline" className={viewButton} onClick={() => patch({ view: 'runs' })}>Run history</Button>
      </div>
      {section === 'workflows' && report.data && <WorkflowTable workflows={report.data.workflows} showRuns={workflow => {
        patch({ project: workflow.project, source: workflow.sourceId, workflow: workflow.workflowId, view: 'runs' })
      }} />}
      {section === 'runs' && <>
        {history.isPending && <p role="status" className="text-sm text-muted-foreground">Loading run history…</p>}
        {history.isError && <p role="alert" className="text-sm text-destructive">Could not load run history.</p>}
        {history.data && <HistoryTable runs={history.data.runs} />}
        {(cursor || history.data?.nextCursor) && <nav aria-label="Flow history pages" className="flex items-center justify-between gap-2">
          <Button type="button" variant="outline" disabled={!cursor} onClick={() => setPages({ filters: filtersKey, cursors: cursors.slice(0, -1) })}>Newer</Button>
          <span className="text-sm text-muted-foreground">Page {cursors.length + 1}</span>
          <Button type="button" variant="outline" disabled={!history.data?.nextCursor} onClick={() => {
            if (history.data?.nextCursor) setPages({ filters: filtersKey, cursors: [...cursors, history.data.nextCursor] })
          }}>Older</Button>
        </nav>}
      </>}
    </section>
  </>
}

function FlowMetric({ title, value, description, negative }: { title: string; value: string; description?: string; negative?: boolean }) {
  return <Panel title={title}>
    <p className={`font-mono text-2xl font-medium tabular-nums ${negative ? 'text-destructive' : ''}`}>{value}</p>
    {description && <p className="mt-1 text-xs text-muted-foreground">{description}</p>}
  </Panel>
}

function RunChart({ report }: { report: FlowReport }) {
  const max = Math.max(1, ...report.series.map(bucket => bucket.runs))
  const windowMs = report.toMs - report.fromMs
  const bucketMs = windowMs / report.series.length
  const tickLabel = new Intl.DateTimeFormat(undefined, report.series.length === 24
    ? { hour: 'numeric', minute: '2-digit' } : { month: 'short', day: 'numeric' })
  const ticks = [0, 0.25, 0.5, 0.75, 1].map(fraction => report.fromMs + fraction * windowMs)
  return <Panel title="Runs over time">
    <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
      <Legend tone="bg-chart-1">Other runs</Legend>
      <Legend tone="bg-destructive">Failures</Legend>
    </div>
    <div role="img" aria-label={`Runs over time. ${report.total.runs} runs and ${report.total.failures} failures.`} className="flex gap-2">
      <div aria-hidden className="flex w-7 shrink-0 flex-col justify-between text-right font-mono text-xs text-muted-foreground">
        <span>{max.toLocaleString()}</span><span>0</span>
      </div>
      <div className="relative flex h-36 min-w-0 flex-1 items-end gap-px border-y px-1 sm:gap-1">
        <div aria-hidden className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed" />
        {report.series.map(bucket => <div key={bucket.startMs} className="z-10 flex h-full min-w-0 flex-1 flex-col-reverse justify-start overflow-hidden rounded-t-sm"
          title={`${formatOverviewTime(bucket.startMs, windowMs, true)}–${formatOverviewTime(bucket.startMs + bucketMs, windowMs, true)} · ${bucket.runs} runs · ${bucket.failures} failed`}>
          <span className="bg-chart-1" style={{ height: `${100 * (bucket.runs - bucket.failures) / max}%` }} />
          <span className="bg-destructive" style={{ height: `${100 * bucket.failures / max}%` }} />
        </div>)}
      </div>
    </div>
    <div className="mt-2 flex justify-between pl-9 font-mono text-[11px] text-muted-foreground" aria-hidden>
      {ticks.map((tick, index) => <span className={index % 2 ? 'hidden sm:inline' : undefined} key={tick}>{tickLabel.format(tick)}</span>)}
    </div>
    {report.total.runs === 0 && <p className="mt-2 text-xs text-muted-foreground">No imported runs match these filters.</p>}
  </Panel>
}

function WorkflowTable({ workflows, showRuns }: { workflows: FlowSummary[]; showRuns: (workflow: FlowSummary) => void }) {
  if (!workflows.length) return <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">No monitored workflows match these filters.</p>
  return <div className="overflow-x-auto rounded-xl border bg-card">
    <table aria-label="Monitored workflows" className="w-full text-left text-sm">
      <thead className="text-muted-foreground"><tr>{['Workflow', 'Runs', 'Failures', 'Failure rate', 'p95', 'Last run'].map(text =>
        <th key={text} scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">{text}</th>)}</tr></thead>
      <tbody>{workflows.map(workflow => <tr key={JSON.stringify([workflow.sourceId, workflow.workflowId])} className="border-t">
        <td className="px-4 py-3">
          <button type="button" className="text-left font-medium hover:text-signal hover:underline" onClick={() => showRuns(workflow)}>{workflow.name}</button>
          <p className="text-xs text-muted-foreground">{workflow.project} · {workflow.sourceLabel}{workflow.active ? '' : ' · Inactive'}</p>
        </td>
        <td className="px-4 py-3 font-mono">{workflow.runs.toLocaleString()}</td>
        <td className={`px-4 py-3 font-mono ${workflow.failures ? 'text-destructive' : ''}`}>{workflow.failures.toLocaleString()}</td>
        <td className="px-4 py-3 font-mono">{rate(workflow)}</td>
        <td className="whitespace-nowrap px-4 py-3 font-mono">{duration(workflow.p95Ms)}</td>
        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{dateTime(workflow.lastRunMs)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}

function HistoryTable({ runs }: { runs: FlowRun[] }) {
  if (!runs.length) return <p className="rounded-xl border bg-card p-5 text-sm text-muted-foreground">No imported runs match these filters.</p>
  return <div className="overflow-x-auto rounded-xl border bg-card">
    <table aria-label="Workflow run history" className="w-full text-left text-sm">
      <thead className="text-muted-foreground"><tr>{['Workflow', 'Run', 'Status', 'Trigger', 'Time', 'Duration'].map(text =>
        <th key={text} scope="col" className="whitespace-nowrap px-4 py-2.5 font-medium">{text}</th>)}</tr></thead>
      <tbody>{runs.map(run => <tr key={JSON.stringify([run.sourceId, run.id])} className="border-t">
        <td className="px-4 py-3"><p className="font-medium">{run.name}</p><p className="text-xs text-muted-foreground">{run.project} · {run.sourceLabel}</p></td>
        <td className="whitespace-nowrap px-4 py-3 font-mono"><Link
          to="/flows/$sourceId/runs/$runId" params={{ sourceId: run.sourceId, runId: run.id }} search={{}}
          aria-label={`Open run #${run.id} for ${run.name}`} className="font-medium text-signal hover:underline">#{run.id}</Link>{run.retryOf && <p className="text-xs text-muted-foreground">Retry of #{run.retryOf}</p>}</td>
        <td className={`whitespace-nowrap px-4 py-3 ${run.status === 'error' || run.status === 'crashed' ? 'text-destructive' : 'text-muted-foreground'}`}>{textStatus[run.status] ?? run.status}</td>
        <td className="px-4 py-3 capitalize text-muted-foreground">{run.mode}</td>
        <td className="whitespace-nowrap px-4 py-3 text-muted-foreground">{dateTime(run.occurredAt)}</td>
        <td className="whitespace-nowrap px-4 py-3 font-mono">{duration(run.durationMs)}</td>
      </tr>)}</tbody>
    </table>
  </div>
}
