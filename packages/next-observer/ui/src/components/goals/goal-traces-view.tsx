import { useQuery } from '@tanstack/react-query'
import { api, type GoalTraces, type StepTraces } from '@/api'
import { Card } from '@/components/ui/card'
import { formatMs } from '@/lib/boards'
import { COHORT_LABEL, percent, tracedShare } from '@/lib/goals'
import { cn } from '@/lib/utils'

/**
 * A goal next to the server's traces: conversion by version with the p95 and failures of those visits' requests, visits
 * split by whether they met a failure, and — for a funnel — what the traces of the visits that dropped off show. Asked
 * for apart from the goal: reading traces can take a moment, the rest of the page does not wait for it.
 */
export function GoalTracesView({ goalId, range }: { goalId: string; range: { fromMs: number; toMs: number } }) {
  const traces = useQuery({ queryKey: ['goal-traces', goalId, range.fromMs], queryFn: () => api.goalTraces(goalId, range.fromMs, range.toMs), refetchInterval: 120_000 })
  return (
    <Card className="gap-4 px-4 py-4" data-testid="goal-traces">
      <h2 className="text-sm font-medium">Next to the traces <span className="font-normal text-muted-foreground">— what the server did during these visits; a link, not proof of a cause</span></h2>
      {traces.isLoading ? <p role="status" className="text-sm text-muted-foreground">Reading the traces of these visits…</p>
        : traces.error || !traces.data ? <p role="alert" className="text-sm text-destructive">{traces.error?.message ?? 'Could not read the traces'}</p>
          : <Body data={traces.data} />}
    </Card>
  )
}

function Body({ data }: { data: GoalTraces }) {
  const share = tracedShare(data.cohorts)
  if (data.examined === 0) return <p className="text-sm text-muted-foreground">No visits in this period.</p>
  if (share === 0) {
    return (
      <p className="text-sm text-muted-foreground">
        None of these {data.examined} visits has a trace to join: their checkpoints carry no <code className="font-mono">traceId</code>, or the traces
        are past retention. The recorder sends the trace id of each checkpoint when the page's requests to its own server carry a <code className="font-mono">traceparent</code>.
      </p>
    )
  }
  return (
    <>
      {data.examined < data.visits && <p className="text-xs text-muted-foreground">The newest {data.examined} of {data.visits} visits.</p>}
      <div className="grid gap-4 lg:grid-cols-2">
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">By app version</h3>
          <table className="w-full text-sm" data-testid="goal-traces-versions">
            <thead><tr className="text-left text-xs text-muted-foreground"><th className="py-1 pr-2 font-normal">Version</th><th className="pr-2 text-right font-normal">Conversion</th><th className="pr-2 text-right font-normal" title="requests of these visits">Requests</th><th className="pr-2 text-right font-normal">p95</th><th className="text-right font-normal" title="requests where something failed">Failed</th></tr></thead>
            <tbody>
              {data.byVersion.map((r) => (
                <tr key={r.version} className="border-t">
                  <td className="py-1.5 pr-2 font-mono text-xs">{r.version}</td>
                  <td className="pr-2 text-right font-mono tabular-nums" title={`${r.convertedSessions} of ${r.sessions} visits`}>{percent(r.conversion)}</td>
                  <td className="pr-2 text-right font-mono tabular-nums text-muted-foreground">{r.requests}</td>
                  <td className="pr-2 text-right font-mono tabular-nums">{r.p95Ms === null ? '—' : formatMs(r.p95Ms)}</td>
                  <td className={cn('text-right font-mono tabular-nums', r.errorRate && 'text-destructive')}>{percent(r.errorRate)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
        <section className="space-y-2">
          <h3 className="text-xs font-medium text-muted-foreground">Visits that met a failure <span className="font-normal">— before reaching the goal, or anywhere when they did not</span></h3>
          <ul className="space-y-2 text-sm" data-testid="goal-traces-cohorts">
            {data.cohorts.map((c) => (
              <li key={c.cohort} className="space-y-1">
                <div className="flex items-baseline gap-2">
                  <span className="min-w-0 flex-1">{COHORT_LABEL[c.cohort]}</span>
                  <span className="font-mono text-xs tabular-nums text-muted-foreground">{c.sessions} visits</span>
                  <span className="w-14 text-right font-mono font-medium tabular-nums" title={`${c.convertedSessions} of ${c.sessions} converted`}>{percent(c.conversion)}</span>
                </div>
                <div className="h-2 rounded-sm bg-muted"><div className={cn('h-2 rounded-sm', c.cohort === 'errors' ? 'bg-destructive' : c.cohort === 'clean' ? 'bg-signal' : 'bg-muted-foreground/40')} style={{ width: `${(c.conversion ?? 0) * 100}%` }} /></div>
              </li>
            ))}
          </ul>
        </section>
      </div>
      {data.steps && <DropOffs steps={data.steps} />}
    </>
  )
}

function DropOffs({ steps }: { steps: StepTraces[] }) {
  const shown = steps.filter((s) => s.dropped > 0)
  if (!shown.length) return null
  return (
    <section className="space-y-3" data-testid="goal-traces-dropoffs">
      <h3 className="text-xs font-medium text-muted-foreground">Where visits dropped off <span className="font-normal">— their traces from the last step they took</span></h3>
      {shown.map((s) => (
        <div key={s.step} className="space-y-1 border-l-2 border-destructive/40 pl-3 text-sm">
          <p><span className="font-medium">Before “{s.name}”</span> <span className="text-muted-foreground">— {s.dropped} visits stopped{s.traced < s.dropped ? `, ${s.traced} with traces` : ''}</span></p>
          {s.errors.length === 0 ? <p className="text-xs text-muted-foreground">No failures in their traces.</p> : (
            <ul className="space-y-0.5 text-xs">
              {s.errors.map((e) => (
                <li key={e.name + (e.message ?? '')} className="flex gap-2">
                  <span className="font-mono">{e.name}</span>
                  <span className="min-w-0 flex-1 truncate text-destructive" title={e.message ?? undefined}>{e.message ?? 'failed'}</span>
                  <span className="font-mono tabular-nums text-muted-foreground">{e.visits} {e.visits === 1 ? 'visit' : 'visits'}</span>
                </li>
              ))}
            </ul>
          )}
          {s.slow.length > 0 && (
            <ul className="space-y-0.5 text-xs text-muted-foreground">
              {s.slow.slice(0, 3).map((r) => (
                <li key={r.name} className="flex gap-2">
                  <span className="font-mono text-foreground">{r.name}</span>
                  <span>p95 <span className="font-mono text-foreground">{formatMs(r.p95Ms)}</span>{r.continuedP95Ms !== null && <> · <span className="font-mono">{formatMs(r.continuedP95Ms)}</span> in the visits that went on</>}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      ))}
    </section>
  )
}
