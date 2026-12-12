import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { api, type CheckRule, type CheckStatus, type PlaywrightTestResult } from '@/api'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { agoWords, checkBadge, checkQuestion, everyWords, expectWords, finishedAtMs, passedWords, sortChecks, summaryWords, traceWorthOpening, type CheckBadge } from '@/lib/checks'

const REFRESH_MS = 2000

const EXAMPLE = `export default [
  { name: 'catalog answers fast', url: '/api/products', expect: { status: 200, maxMs: 300 } },
  { name: 'guests cannot see orders', url: '/api/orders', expect: { status: [401, 403] } },
  // One of your Playwright tests, run every hour in its own process:
  { name: 'checkout works', playwright: 'e2e/checkout.spec.ts', everySeconds: 3600 },
]`

/** A Playwright run in one line: "3 of 4 tests passed · 42 s". */
function testsWords(tests: PlaywrightTestResult[]): string {
  const ran = tests.filter((t) => t.status !== 'skipped')
  const passed = ran.filter((t) => t.status === 'passed').length
  const flaky = tests.filter((t) => t.flaky).length
  return `${passed} of ${ran.length} ${ran.length === 1 ? 'test' : 'tests'} passed${flaky ? ` (${flaky} flaky)` : ''}`
}

// Red only for what is down now; a check that fails now and then is amber, like slow spans elsewhere.
const TONE: Record<CheckBadge, { label: string; badge: string }> = {
  failing: { label: 'failing', badge: 'bg-destructive/15 text-destructive' },
  unreliable: { label: 'unreliable', badge: 'bg-warning/15 text-warning' },
  // Its latest run failed, once: amber like "unreliable" — not red (one failure is not an incident), not "passing".
  'failed-once': { label: 'failed once', badge: 'bg-warning/15 text-warning' },
  passing: { label: 'passing', badge: 'bg-signal/15 text-signal' },
  waiting: { label: 'waiting', badge: 'bg-muted text-muted-foreground' },
}

/**
 * "5s ago", counting on its own. A leaf, so the second-by-second tick redraws this text and not the page. `clock` is
 * the observer's time when its answer arrived — ages do not depend on this machine's clock.
 */
function Ago({ atMs, clock }: { atMs: number; clock: { nowMs: number; receivedAtMs: number } }) {
  const [, tick] = useState(0)
  useEffect(() => {
    const timer = setInterval(() => tick((n) => n + 1), 1000)
    return () => clearInterval(timer)
  }, [])
  return <>{agoWords(clock.nowMs + (Date.now() - clock.receivedAtMs) - atMs)}</>
}

export function ChecksPage() {
  const checks = useQuery({ queryKey: ['checks'], queryFn: api.checks, refetchInterval: REFRESH_MS })
  const data = checks.data
  const rule = data?.rule
  const list = data ? sortChecks(data.checks, rule) : []

  return (
    <div className="space-y-6">
      <PageHeader title="Checks" count={data ? list.length : undefined} subtitle="Requests the observer sends on a timer — is the app up, fast enough, still refusing what it must refuse." />

      {!data ? (
        <p className="text-muted-foreground">{checks.isError ? 'The observer is not reachable.' : 'Loading…'}</p>
      ) : list.length === 0 ? (
        <Card className="gap-3 px-5 py-8" data-testid="checks-empty">
          <p className="font-medium">No checks yet</p>
          <p className="text-sm text-muted-foreground">
            Put <span className="font-mono text-foreground">observe.checks.ts</span> in the app root and restart the observer:
          </p>
          <pre className="overflow-x-auto rounded-md bg-muted px-4 py-3 font-mono text-xs">{EXAMPLE}</pre>
        </Card>
      ) : (
        <>
          <p className="font-mono text-sm text-muted-foreground" data-testid="checks-summary">
            {summaryWords(list, rule, data.investigates)}
          </p>
          <div className="space-y-4">
            {list.map((c) => (
              <CheckCard key={c.name} check={c} all={list} rule={rule} clock={{ nowMs: data.nowMs, receivedAtMs: checks.dataUpdatedAt }} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function CheckCard({ check: c, all, rule, clock }: { check: CheckStatus; all: CheckStatus[]; rule: CheckRule | undefined; clock: { nowMs: number; receivedAtMs: number } }) {
  const navigate = useNavigate()
  const state = checkBadge(c, rule)
  const tone = TONE[state]
  const peak = Math.max(1, ...c.history.map((r) => r.durationMs))
  const trace = traceWorthOpening(c, rule)
  const queryClient = useQueryClient()
  const [refused, setRefused] = useState<string>()
  const runNow = useMutation({
    mutationFn: () => api.runCheck(c.name),
    onSuccess: (start) => {
      setRefused(start.started ? undefined : start.reason)
      void queryClient.invalidateQueries({ queryKey: ['checks'] })
    },
  })
  const failedTests = c.last?.tests?.filter((t) => t.status !== 'passed' && t.status !== 'skipped') ?? []
  return (
    <Card className="gap-0 py-0" data-testid="check" data-state={state}>
      <div className="grid gap-x-6 gap-y-4 px-5 py-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="min-w-0 space-y-2">
          <div className="flex flex-wrap items-center gap-2">
            <span className={`rounded-md px-1.5 py-0.5 font-mono text-[11px] tracking-wider uppercase ${tone.badge}`} data-testid="check-state">
              {tone.label}
            </span>
            <span className="font-medium" data-testid="check-name">
              {c.name}
            </span>
            {c.running && (
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] tracking-wider text-muted-foreground uppercase" data-testid="check-running">
                running
              </span>
            )}
            {c.queued && (
              <span className="rounded-md bg-muted px-1.5 py-0.5 font-mono text-[11px] tracking-wider text-muted-foreground uppercase" data-testid="check-queued" title="Another Playwright check is using the browser; this one runs next.">
                waiting for the browser
              </span>
            )}
          </div>
          <p className="font-mono text-sm break-all text-muted-foreground">
            <span className="text-foreground">{c.playwright ? 'Playwright' : c.method}</span> {c.url}
            {c.playwright?.grep && <> · grep {JSON.stringify(c.playwright.grep)}</>}
            {c.playwright?.project && <> · project {c.playwright.project}</>}
          </p>
          <p className="text-sm text-muted-foreground">
            expects <span className="font-mono text-foreground">{c.playwright ? 'all tests pass' : expectWords(c.expect)}</span> · {everyWords(c.everySeconds)}
          </p>
          {c.last &&
            (c.last.ok ? (
              <p className="font-mono text-sm text-muted-foreground" data-testid="check-last">
                {c.last.tests ? testsWords(c.last.tests) : c.last.status} · {Math.round(c.last.durationMs)} ms · <Ago atMs={finishedAtMs(c.last)} clock={clock} />
              </p>
            ) : (
              <p className="font-mono text-sm break-words text-destructive" data-testid="check-last">
                {c.last.reason} · <Ago atMs={finishedAtMs(c.last)} clock={clock} />
              </p>
            ))}
          {!c.last && <p className="font-mono text-sm text-muted-foreground">no run yet — the first one comes a few seconds after the app starts answering</p>}
          {failedTests.length > 0 && (
            <ul className="space-y-1.5" data-testid="check-tests">
              {failedTests.slice(0, 8).map((t) => (
                <li key={t.title} className="font-mono text-xs">
                  <span className="text-destructive">{t.status}</span> <span className="text-foreground">{t.title}</span> · {Math.round(t.durationMs)} ms
                  {t.error && <pre className="mt-0.5 whitespace-pre-wrap break-words text-muted-foreground">{t.error}</pre>}
                </li>
              ))}
            </ul>
          )}
          {c.last?.limits && (
            <p className="font-mono text-xs text-muted-foreground" data-testid="check-limits">
              browser limits: {c.last.limits}
              {c.last.artifacts?.length ? <> · artifacts: {c.last.artifacts.join(', ')}</> : null}
            </p>
          )}
        </div>

        <div className="space-y-2">
          <div className="flex items-baseline justify-between font-mono text-[11px] tracking-wider text-muted-foreground uppercase">
            <span data-testid="check-passed">{c.history.length > 0 ? passedWords(c.history) : 'no runs'}</span>
            {c.failures > 0 && <span className="text-destructive">{c.failures} in a row</span>}
          </div>
          {/* One bar per run, oldest first: height is the time it took, red is a failed run. */}
          <div className="flex h-8 items-end gap-0.5" data-testid="check-history">
            {c.history.map((r) => (
              <span
                key={r.traceId}
                title={`${new Date(r.atMs).toLocaleTimeString()} · ${r.ok ? `${r.status} · ${Math.round(r.durationMs)} ms` : r.reason}`}
                className={`max-w-2 flex-1 rounded-[2px] ${r.ok ? 'bg-signal/70' : 'bg-destructive'}`}
                // A failed run is often the fastest one (an instant 500) — it must not shrink to a dot.
                style={{ height: `${Math.max((r.durationMs / peak) * 100, r.ok ? 12 : 45)}%` }}
              />
            ))}
          </div>
        </div>
      </div>

      <div className="flex flex-wrap items-center gap-x-5 gap-y-2 border-t px-5 py-2.5 font-mono text-xs text-muted-foreground">
        {trace ? (
          <span className="flex items-center gap-2">
            {c.playwright
              ? trace.ok ? 'server spans of the last run' : 'server spans of the last failed run'
              : trace.ok ? 'last trace' : trace.status === undefined ? 'last failed trace, if the request arrived' : 'last failed trace'}
            <Link to="/traces/$traceId" params={{ traceId: trace.traceId }} className="text-signal underline-offset-2 hover:underline" data-testid="check-trace">
              {trace.traceId.slice(0, 6)}…{trace.traceId.slice(-4)}
            </Link>
          </span>
        ) : (
          <span>{c.last ? 'no trace — the failed request reached nobody' : 'no trace yet'}</span>
        )}
        {refused && <span className="text-warning" data-testid="check-run-refused">{refused}</span>}
        <Button type="button" size="sm" variant="outline" className="ml-auto font-sans" data-testid="check-run-now" disabled={Boolean(c.running || c.queued) || runNow.isPending} onClick={() => runNow.mutate()}>
          {c.running ? 'Running…' : c.queued ? 'Waiting…' : 'Run now'}
        </Button>
        <Button type="button" size="sm" variant="outline" className="font-sans" data-testid="check-investigate" onClick={() => void navigate({ to: '/chat', search: { ask: checkQuestion(c, rule, all) } })}>
          Investigate
        </Button>
      </div>
    </Card>
  )
}
