import { useQuery } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { api } from '@/api'
import { DurationChart, RequestsChart, RouteList } from '@/components/dashboard/charts'
import { Change, Legend, Panel, Stat, TimeAxis } from '@/components/dashboard/panel'
import { lazy, Suspense, useState } from 'react'
import { PageHeader } from '@/components/page-header'
import { OverviewPeriodPicker } from '@/components/overview-period-picker'
import { DEFAULT_WINDOW, parseWindow } from '@/components/window-picker'
import { rememberApplication, usePreferredApplication } from '@/lib/application-preference'
import { OVERVIEW_WINDOWS, parseFixedPeriod } from '@/lib/overview-period'
import type { TrafficMetric } from '@/components/dashboard/recorded-traffic'
import { formatDuration } from '@/lib/waterfall'

const RecordedTraffic = lazy(() => import('@/components/dashboard/recorded-traffic').then((module) => ({ default: module.RecordedTraffic })))
const REFRESH_MS = 15_000
const dashboardRoute = getRouteApi('/')
const pct = (n: number) => `${Math.round(n * 100)}%`

export function DashboardPage() {
  // `view` is kept as the period changes: with a board on Overview as tabs it says which tab is open.
  const { window = DEFAULT_WINDOW, service: linkedService, fromMs, toMs, view } = dashboardRoute.useSearch()
  const preferred = usePreferredApplication()
  const service = linkedService ?? preferred
  const navigate = useNavigate({ from: '/' })
  const [metric, setMetric] = useState<TrafficMetric>('sessions')
  const period = parseFixedPeriod(fromMs, toMs)
  const windowMs = period ? period.toMs - period.fromMs : OVERVIEW_WINDOWS[window]
  const overview = useQuery({
    queryKey: ['overview', windowMs, service, period?.toMs],
    queryFn: () => api.overview(windowMs, service, period?.toMs),
    refetchInterval: period && period.toMs <= Date.now() ? false : windowMs >= OVERVIEW_WINDOWS['24h'] ? 60_000 : REFRESH_MS,
  })
  const services = useQuery({ queryKey: ['services'], queryFn: api.services, refetchInterval: REFRESH_MS })
  const o = overview.data
  const choices = [...new Set([
    ...(services.data ?? []).filter(({ name }) => !name.endsWith('-browser')).map(({ name }) => name),
    ...(o?.recordedApps ?? []),
    ...(service ? [service] : []),
  ])].sort()
  const liveErrorWindow = period ? undefined : parseWindow(window)

  function selectService(name: string | undefined) {
    if (!name || o?.recordedApps?.includes(name)) rememberApplication(name)
    void navigate({ search: (previous) => ({ ...previous, service: name }), replace: true })
  }

  return (
    <div className="space-y-6">
      <PageHeader title="Overview" subtitle="Requests, latency, errors and recorded traffic compared with the previous period.">
        <select
          aria-label="Service or application"
          className="h-8 rounded-md border bg-card px-2 text-sm"
          value={service ?? ''}
          onChange={(event) => selectService(event.target.value || undefined)}
        >
          <option value="">All services and apps</option>
          {choices.map((name) => <option key={name} value={name}>{name}</option>)}
        </select>
      </PageHeader>

      <OverviewPeriodPicker window={window} period={period}
        onWindow={(next) => void navigate({ search: { view, service: linkedService, window: next === DEFAULT_WINDOW ? undefined : next } })}
        onPeriod={(next) => void navigate({ search: { view, service: linkedService, ...next } })} />

      {o?.recordedVisits && <Suspense fallback={null}>
        <RecordedTraffic traffic={o.recordedVisits} fromMs={o.fromMs} toMs={o.toMs} app={service} metric={metric} onMetricChange={setMetric} />
      </Suspense>}

      {!o ? (
        <p className="text-muted-foreground">{overview.isError ? 'The observer is not reachable.' : 'Loading…'}</p>
      ) : (
        <>
          <div className="grid gap-4 lg:grid-cols-2">
            <Panel
              title="Requests"
              testId="panel-requests"
              count={o.requests.total}
              change={<Change value={o.requests.change} />}
              aside={
                <>
                  <span className="tabular-nums">{o.requests.perSecond}/s</span>
                  <Legend tone="bg-foreground/40">2/3xx</Legend>
                  <Legend tone="bg-warning">4xx</Legend>
                  <Legend tone="bg-destructive">5xx</Legend>
                </>
              }
            >
              <RequestsChart series={o.requests.series} windowMs={windowMs} />
              <TimeAxis fromMs={o.fromMs} toMs={o.toMs} />
            </Panel>
            <Panel
              title="Duration"
              testId="panel-duration"
              change={<Change value={o.duration.change} upIsBad />}
              aside={
                <>
                  <Stat label="AVG">{o.duration.avgMs === null ? '—' : formatDuration(o.duration.avgMs)}</Stat>
                  <Stat label="P95">{o.duration.p95Ms === null ? '—' : formatDuration(o.duration.p95Ms)}</Stat>
                </>
              }
            >
              <DurationChart series={o.duration.series} />
              <TimeAxis fromMs={o.fromMs} toMs={o.toMs} />
            </Panel>
          </div>

          <div className="grid gap-4 lg:grid-cols-3">
            <Panel
              title="Errors"
              testId="panel-errors"
              count={o.errors.count}
              change={<Change value={o.errors.change} upIsBad />}
              aside={liveErrorWindow && (
                <Link to="/errors" search={{ window: liveErrorWindow === DEFAULT_WINDOW ? undefined : liveErrorWindow, service }} className="hover:text-signal">
                  view all →
                </Link>
              )}
            >
              <div className="space-y-1">
                <div className={`font-mono text-4xl font-medium tabular-nums ${o.errors.count > 0 ? 'text-destructive' : ''}`} data-testid="error-rate">
                  {pct(o.errors.rate)}
                </div>
                <p className="text-sm text-muted-foreground">of requests failed with 5xx</p>
              </div>
              <div className="mt-4 flex h-12 items-end gap-0.5" aria-hidden>
                {o.requests.series.map((b) => {
                  const max = Math.max(1, ...o.requests.series.map((x) => x.serverErrors))
                  return <span key={b.startMs} className={`flex-1 rounded-[2px] ${b.serverErrors ? 'bg-destructive' : 'bg-foreground/10'}`} style={{ height: b.serverErrors ? `${(b.serverErrors / max) * 100}%` : '2px' }} />
                })}
              </div>
            </Panel>
            <Panel title="Slowest" testId="panel-slowest" aside="P95">
              <RouteList
                rows={o.slowest}
                value={(r) => formatDuration(r.p95Ms)}
                meta={(r) => `${r.count} ${r.count === 1 ? 'call' : 'calls'}${r.errorRate > 0 ? ` · ${pct(r.errorRate)} errors` : ''}${r.coldOnly ? ' · cold start only' : ''}`}
                empty="No requests in this window."
              />
            </Panel>
            <Panel title="Busiest" testId="panel-busiest" aside="CALLS">
              <RouteList rows={o.busiest} value={(r) => String(r.count)} meta={(r) => `${pct(r.share)} of requests`} empty="No requests in this window." />
            </Panel>
          </div>
        </>
      )}
    </div>
  )
}
