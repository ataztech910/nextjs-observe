import { Link } from '@tanstack/react-router'
import type { FunnelStep } from '@/api'
import { percent } from '@/lib/goals'
import { stepTime } from '@/lib/boards'
import { cn } from '@/lib/utils'

/**
 * A funnel, step by step: a bar for the visits that got this far (against all visits of the period), the step's own
 * conversion from the step before, the drop-off, and how long the step took. With `app`, the visits that stopped before
 * a step are listed, each one click from its replay.
 */
export function FunnelView({ steps, visits, app, compact }: { steps: (Omit<FunnelStep, 'droppedVisits'> & Partial<Pick<FunnelStep, 'droppedVisits'>>)[]; visits: number; app?: string; compact?: boolean }) {
  return (
    <ol className={cn('space-y-3', compact && 'space-y-2 text-sm')} data-testid="funnel">
      {steps.map((step, i) => {
        const share = visits ? step.sessions / visits : 0
        return (
          <li key={i} className="space-y-1">
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-0.5">
              <span className="font-mono text-xs text-muted-foreground">{i + 1}</span>
              <span className="min-w-0 flex-1 truncate font-medium" title={step.name}>{step.name}</span>
              <span className="font-mono tabular-nums">{step.sessions}</span>
              <span className="w-32 whitespace-nowrap text-right font-mono text-xs tabular-nums text-muted-foreground" title={i === 0 ? 'of all visits' : 'of the visits that took the step before'}>
                {percent(step.conversion)} {i === 0 ? 'of visits' : 'of step ' + i}
              </span>
            </div>
            <div className="h-3 rounded-sm bg-muted" title={`${step.sessions} of ${visits} visits (${percent(visits ? share : null)})`}>
              <div className="h-3 rounded-sm bg-signal" style={{ width: `${Math.max(step.sessions ? 1 : 0, share * 100)}%` }} />
            </div>
            <p className="flex flex-wrap gap-x-3 text-xs text-muted-foreground">
              {step.dropped > 0 && <span className="text-destructive/90">−{step.dropped} {i === 0 ? 'never started' : 'dropped off before this step'}</span>}
              {step.medianMs !== null && <span>{stepTime(step.medianMs, i === 0)}</span>}
            </p>
            {app && step.droppedVisits && step.droppedVisits.length > 0 && i > 0 && (
              <details className="text-xs">
                <summary className="cursor-pointer text-muted-foreground hover:text-foreground">Visits that stopped here ({step.droppedVisits.length}{step.dropped > step.droppedVisits.length ? ` of ${step.dropped}` : ''})</summary>
                <ul className="mt-1 space-y-0.5">
                  {step.droppedVisits.map((v) => (
                    <li key={v.session} className="flex gap-3 font-mono">
                      <span className="tabular-nums">{new Date(v.startMs).toLocaleString()}</span>
                      <span>{v.version ?? '—'}</span>
                      <Link to="/semantic" search={{ app, session: v.session }} className="text-signal underline-offset-2 hover:underline">Open session</Link>
                    </li>
                  ))}
                </ul>
              </details>
            )}
          </li>
        )
      })}
    </ol>
  )
}
