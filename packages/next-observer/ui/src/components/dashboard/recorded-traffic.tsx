import type { Overview } from '@/api'
import { formatOverviewTime } from '@/lib/overview-period'
import { Change, Legend, Panel, TimeAxis } from './panel'

type Traffic = NonNullable<Overview['recordedVisits']>
export type TrafficMetric = 'sessions' | 'browsers'

const LABEL: Record<TrafficMetric, string> = { sessions: 'Sessions', browsers: 'Unique browsers' }
const relativeChange = (current: number, previous: number) => previous ? current / previous - 1 : null

export function RecordedTraffic({ traffic, fromMs, toMs, app, metric, onMetricChange }: {
  traffic: Traffic; fromMs: number; toMs: number; app?: string; metric: TrafficMetric; onMetricChange: (metric: TrafficMetric) => void
}) {
  const windowMs = toMs - fromMs

  return <section aria-label="Recorded traffic" className="space-y-3">
    <div className="flex flex-wrap items-baseline justify-between gap-2">
      <h2 className="text-sm font-medium">Recorded traffic</h2>
      <span className="text-xs text-muted-foreground">{app ?? 'All recorded apps'}</span>
    </div>

    <div className="grid gap-4 sm:grid-cols-2">
      <Panel title="Recorded sessions" testId="panel-recorded-sessions"
        change={<Change value={relativeChange(traffic.sessions, traffic.previous.sessions)} />}>
        <div className="font-mono text-3xl font-medium tabular-nums">{traffic.sessions.toLocaleString()}</div>
        <p className="mt-1 text-sm text-muted-foreground">Previous period: {traffic.previous.sessions.toLocaleString()}</p>
      </Panel>
      <Panel title="Unique browsers" testId="panel-unique-browsers"
        change={<Change value={relativeChange(traffic.browsers, traffic.previous.browsers)} />}>
        <div className="font-mono text-3xl font-medium tabular-nums">{traffic.browsers.toLocaleString()}</div>
        <p className="mt-1 text-sm text-muted-foreground">Previous period: {traffic.previous.browsers.toLocaleString()}</p>
        {traffic.sessionsWithoutBrowser > 0 && <p className="text-sm text-muted-foreground">
          {traffic.sessionsWithoutBrowser.toLocaleString()} {traffic.sessionsWithoutBrowser === 1 ? 'session' : 'sessions'} without a browser ID
        </p>}
      </Panel>
    </div>

    <Panel title="Activity over time" testId="panel-visit-trend" aside={
      <div role="group" aria-label="Traffic metric" className="flex rounded-md border">
        {(Object.keys(LABEL) as TrafficMetric[]).map((key) => (
          <button key={key} type="button" className="px-2.5 py-1 aria-pressed:bg-muted aria-pressed:text-foreground"
            aria-pressed={metric === key} onClick={() => onMetricChange(key)}>{LABEL[key]}</button>
        ))}
      </div>
    }>
      <div className="mb-3 flex flex-wrap gap-4 text-xs text-muted-foreground">
        <Legend tone="bg-chart-1">Current period</Legend>
        <Legend tone="bg-foreground/30">Previous period</Legend>
      </div>
      <VisitChart traffic={traffic} metric={metric} windowMs={windowMs} />
      <div className="pl-8"><TimeAxis fromMs={fromMs} toMs={toMs} /></div>
      {traffic[metric] === 0 && traffic.previous[metric] === 0 && <p className="mt-2 text-xs text-muted-foreground">
        {metric === 'sessions' ? 'No recorded sessions in either period.' : 'No browsers identified in either period.'}
      </p>}
      {metric === 'browsers' && traffic.previous.sessionsWithoutBrowser > 0 && <p className="mt-2 text-xs text-muted-foreground">
        Previous period includes {traffic.previous.sessionsWithoutBrowser.toLocaleString()} {traffic.previous.sessionsWithoutBrowser === 1 ? 'session' : 'sessions'} without a browser ID.
      </p>}
    </Panel>
  </section>
}

function VisitChart({ traffic, metric, windowMs }: { traffic: Traffic; metric: TrafficMetric; windowMs: number }) {
  const bucketMs = windowMs / traffic.series.length
  const time = (ms: number) => formatOverviewTime(ms, windowMs, true)
  const buckets = traffic.series.map((current, index) => ({
    current, previous: traffic.previousSeries[index],
  }))
  const max = Math.max(1, ...buckets.map(({ current, previous }) => Math.max(current[metric], previous[metric])))

  return <div className="flex gap-2" role="img" aria-label={`${LABEL[metric]} over time: current and previous period`}>
    <div className="flex w-6 shrink-0 flex-col justify-between text-right font-mono text-xs text-muted-foreground" aria-hidden>
      <span>{max.toLocaleString()}</span><span>0</span>
    </div>
    <div className="relative flex h-36 min-w-0 flex-1 items-end gap-px border-y px-1 sm:gap-1">
      <div className="pointer-events-none absolute inset-x-0 top-1/2 border-t border-dashed" aria-hidden />
      {buckets.map(({ current, previous }) => (
        <div key={current.startMs} className="z-10 flex h-full min-w-0 flex-1 items-end gap-px"
          title={`Current ${time(current.startMs)}–${time(current.startMs + bucketMs)}: ${current[metric]} · Previous ${time(previous.startMs)}–${time(previous.startMs + bucketMs)}: ${previous[metric]}`}>
          <span className="min-w-0 flex-1 rounded-t-sm bg-chart-1" style={{ height: `${100 * current[metric] / max}%` }} />
          <span className="min-w-0 flex-1 rounded-t-sm bg-foreground/30" style={{ height: `${100 * previous[metric] / max}%` }} />
        </div>
      ))}
    </div>
  </div>
}
