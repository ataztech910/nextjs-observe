import { useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ArrowLeft, Pencil } from 'lucide-react'
import { useMemo, useState, type ReactNode } from 'react'
import { api, type GoalDetail } from '@/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { conversionChange, goalWords, KIND_LABEL, percent, PERIODS, type PeriodKey } from '@/lib/goals'
import { GoalForm } from '@/pages/goals-page'
import { FunnelView } from '@/components/goals/funnel-view'
import { GoalTracesView } from '@/components/goals/goal-traces-view'
import { cn } from '@/lib/utils'

const goalRoute = getRouteApi('/goals/$goalId')

/** One goal up close: how often visits reach it, over time, by version and entry page, and the visits themselves. */
export function GoalPage({ goalId }: { goalId: string }) {
  const { period = '7d' } = goalRoute.useSearch()
  const navigate = useNavigate({ from: '/goals/$goalId' })
  const queryClient = useQueryClient()
  const [editing, setEditing] = useState(false)
  const [allVisits, setAllVisits] = useState(false)
  const range = useMemo(() => {
    const toMs = Date.now()
    return { fromMs: toMs - PERIODS.find((p) => p.key === period)!.ms, toMs }
  }, [period])
  const detail = useQuery({ queryKey: ['goal', goalId, period], queryFn: () => api.goalDetail(goalId, range.fromMs, range.toMs), refetchInterval: 60_000 })

  if (detail.isLoading) return <p role="status" className="text-sm text-muted-foreground">Loading goal…</p>
  if (detail.error || !detail.data) {
    return <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{detail.error?.message ?? 'Goal not found'}</p><Link to="/goals" className="text-sm underline">All goals</Link></div>
  }
  const { goal, result, byVersion, byEntry, byPage, visits, bucketMs, funnel } = detail.data
  const change = conversionChange(result.conversion, result.previous.conversion, result.previous.sessions)

  return (
    <div className="space-y-5" data-testid="goal-page">
      <div className="flex flex-wrap items-start gap-3">
        <div className="min-w-0 flex-1 space-y-1">
          <Link to="/goals" search={{ period, app: goal.app }} className="inline-flex items-center gap-1 text-xs text-muted-foreground hover:text-foreground"><ArrowLeft className="size-3" aria-hidden /> All goals</Link>
          <h1 className="truncate text-2xl font-semibold tracking-tight" title={goal.name}>{goal.name}</h1>
          <p className="truncate font-mono text-sm text-muted-foreground" title={goalWords(goal)}>{KIND_LABEL[goal.kind]} · {goalWords(goal)} · {goal.app}{goal.version > 1 ? ` · v${goal.version}` : ''}</p>
        </div>
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.key} type="button" aria-pressed={period === p.key} onClick={() => void navigate({ search: { period: p.key === '7d' ? undefined : (p.key as PeriodKey) }, replace: true })}
              className={cn('rounded px-2.5 py-1 text-xs', period === p.key ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {p.label}
            </button>
          ))}
        </div>
        <Button variant="outline" onClick={() => setEditing(!editing)} aria-expanded={editing}><Pencil aria-hidden /> Edit</Button>
      </div>

      {editing && <GoalForm key={goal.id + goal.version} app={goal.app} goal={goal} range={range} onDone={() => { setEditing(false); void queryClient.invalidateQueries({ queryKey: ['goal', goalId] }) }} />}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <Kpi label="Conversion" value={percent(result.conversion)} note={change ? <span className={cn(change.better === true && 'text-emerald-500', change.better === false && 'text-destructive')}>{change.text} against the period before</span> : 'no visits in the period before'} />
        <Kpi label="Visits that reached it" value={`${result.convertedSessions} / ${result.sessions}`} note="converted visits / all visits" />
        <Kpi label="Reaches" value={String(result.reaches)} note={result.reachesPerUser !== null ? `${result.reachesPerUser} per visitor who reached it` : '—'} />
        <Kpi label="Visitors" value={`${result.convertedBrowsers} / ${result.browsers}`} note={result.sessionsWithoutBrowser ? `${result.sessionsWithoutBrowser} visits without a browser id are not here` : 'browsers that reached it / all browsers'} />
      </div>

      {funnel && (
        <Card className="gap-3 px-4 py-4">
          <h2 className="text-sm font-medium">Funnel <span className="font-normal text-muted-foreground">— {result.sessions} visits; each step in this order, in one visit</span></h2>
          <FunnelView steps={funnel} visits={result.sessions} app={goal.app} />
        </Card>
      )}

      <Card className="gap-3 px-4 py-4">
        <h2 className="text-sm font-medium">Visits and conversions by {bucketMs < 86_400_000 ? 'hour' : 'day'}</h2>
        <Trend series={result.series} bucketMs={bucketMs} />
      </Card>

      <div className="grid gap-3 lg:grid-cols-3">
        <Breakdown title="By app version" hint="did a deployment change it?" rows={byVersion.map((r) => ({ key: r.version, sessions: r.sessions, converted: r.convertedSessions, conversion: r.conversion }))} />
        <Breakdown title="By entry page" hint="where the visit started" rows={byEntry.map((r) => ({ key: r.route, sessions: r.sessions, converted: r.convertedSessions, conversion: r.conversion }))} />
        <Card className="gap-2 px-4 py-4">
          <h2 className="text-sm font-medium">Where it was reached</h2>
          {byPage.length === 0 ? <p className="text-sm text-muted-foreground">Not reached in this period.</p> : (
            <ul className="space-y-1 text-sm">
              {byPage.map((r) => <li key={r.route} className="flex gap-2"><span className="min-w-0 flex-1 truncate font-mono" title={r.route}>{r.route}</span><span className="font-mono tabular-nums">{r.reaches}</span></li>)}
            </ul>
          )}
        </Card>
      </div>

      <GoalTracesView goalId={goalId} range={range} />

      <Card className="gap-2 px-4 py-4">
        <h2 className="text-sm font-medium">Visits <span className="font-normal text-muted-foreground">— the ones that reached it first; open one to replay what the person did</span></h2>
        {visits.length === 0 ? <p className="text-sm text-muted-foreground">No visits in this period.</p> : (
          <table className="w-full text-sm" data-testid="goal-visits">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-2 font-normal">Started</th><th className="pr-2 font-normal">Reached</th><th className="pr-2 font-normal">Entry page</th><th className="pr-3 text-right font-normal">Pages</th><th className="pr-2 font-normal">Version</th><th /></tr></thead>
            <tbody>
              {visits.slice(0, allVisits ? undefined : 15).map((v) => (
                <tr key={v.session} className="border-t">
                  <td className="py-1.5 pr-2 font-mono text-xs tabular-nums">{new Date(v.startMs).toLocaleString()}</td>
                  <td className="pr-2">{v.reached ? <span className="text-emerald-500">yes{v.firstReachMs ? ` · after ${Math.max(1, Math.round((v.firstReachMs - v.startMs) / 1000))} s` : ''}</span> : <span className="text-muted-foreground">no</span>}</td>
                  <td className="max-w-0 truncate pr-2 font-mono text-xs" title={v.entry}>{v.entry}</td>
                  <td className="pr-3 text-right font-mono tabular-nums">{v.pages}</td>
                  <td className="pr-2 font-mono text-xs">{v.version ?? '—'}</td>
                  <td className="text-right"><Link to="/semantic" search={{ app: goal.app, session: v.session }} className="text-xs text-signal underline-offset-2 hover:underline">Open session</Link></td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {!allVisits && visits.length > 15 && <Button variant="ghost" size="sm" className="self-start" onClick={() => setAllVisits(true)}>Show all {visits.length}</Button>}
      </Card>
    </div>
  )
}

function Kpi({ label, value, note }: { label: string; value: string; note: ReactNode }) {
  return (
    <Card className="gap-1 px-4 py-3">
      <p className="text-xs text-muted-foreground">{label}</p>
      <p className="font-mono text-2xl font-semibold tabular-nums">{value}</p>
      <p className="text-xs text-muted-foreground">{note}</p>
    </Card>
  )
}

/** Visits per bucket in grey, the share that converted in colour; the label of each bar says the numbers. */
function Trend({ series, bucketMs }: { series: GoalDetail['result']['series']; bucketMs: number }) {
  const peak = Math.max(1, ...series.map((b) => b.sessions))
  const label = (ms: number) => (bucketMs < 86_400_000 ? new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' }))
  return (
    <div>
      <div className="flex h-32 items-end gap-1" data-testid="goal-trend">
        {series.map((b) => (
          <div key={b.startMs} className="relative flex-1 rounded-sm bg-muted" style={{ height: `${Math.max(2, (b.sessions / peak) * 100)}%` }}
            title={`${label(b.startMs)}: ${b.convertedSessions} of ${b.sessions} visits reached it${b.sessions ? ` (${percent(b.convertedSessions / b.sessions)})` : ''}`}>
            {b.convertedSessions > 0 && <div className="absolute inset-x-0 bottom-0 rounded-sm bg-signal" style={{ height: `${(b.convertedSessions / b.sessions) * 100}%` }} />}
          </div>
        ))}
      </div>
      <div className="mt-1 flex justify-between font-mono text-[0.7rem] text-muted-foreground"><span>{label(series[0]?.startMs ?? 0)}</span><span>{label(series.at(-1)?.startMs ?? 0)}</span></div>
    </div>
  )
}

function Breakdown({ title, hint, rows }: { title: string; hint: string; rows: { key: string; sessions: number; converted: number; conversion: number | null }[] }) {
  return (
    <Card className="gap-2 px-4 py-4">
      <h2 className="text-sm font-medium">{title} <span className="font-normal text-muted-foreground">— {hint}</span></h2>
      {rows.length === 0 ? <p className="text-sm text-muted-foreground">No visits in this period.</p> : (
        <ul className="space-y-1 text-sm">
          {rows.map((r) => (
            <li key={r.key} className="flex items-baseline gap-2">
              <span className="min-w-0 flex-1 truncate font-mono" title={r.key}>{r.key}</span>
              <span className="font-mono tabular-nums text-muted-foreground" title={`${r.converted} of ${r.sessions} visits`}>{r.converted}/{r.sessions}</span>
              <span className="w-14 text-right font-mono font-medium tabular-nums">{percent(r.conversion)}</span>
            </li>
          ))}
        </ul>
      )}
    </Card>
  )
}
