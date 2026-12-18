import type { FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useEffect, useState } from 'react'
import { Link, useNavigate } from '@tanstack/react-router'
import { api, type CheckRule, type CheckStatus, type PlaywrightTestResult } from '@/api'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { useConfirm } from '@/components/ui/confirm'
import { agoWords, checkBadge, checkQuestion, everyWords, expectWords, finishedAtMs, passedWords, sortChecks, summaryWords, traceWorthOpening, type CheckBadge } from '@/lib/checks'

const REFRESH_MS = 2000

const EXAMPLE = `{
  "name": "Catalog is available",
  "url": "/markets",
  "expect": { "status": 200 },
  "cron": "*/15 * * * *"
}`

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
      <PageHeader title="Synthetic tests" count={data ? list.length : undefined} subtitle="Scheduled HTTP tests and Playwright runs." />
      {data?.managesChecks && <ImportTests scheduled={data.checks.flatMap(({ playwright }) => playwright ? [playwright.spec] : [])} />}

      {!data ? (
        <p className="text-muted-foreground">{checks.isError ? 'The observer is not reachable.' : 'Loading…'}</p>
      ) : list.length === 0 ? (
        <Card className="gap-3 px-5 py-8" data-testid="checks-empty">
          <p className="font-medium">No tests yet</p>
          <p className="text-sm text-muted-foreground">Import a test definition or add a deployed Playwright spec.</p>
          <pre className="overflow-x-auto rounded-md bg-muted px-4 py-3 font-mono text-xs">{EXAMPLE}</pre>
        </Card>
      ) : (
        <>
          <p className="font-mono text-sm text-muted-foreground" data-testid="checks-summary">
            {summaryWords(list.filter((test) => !test.paused), rule, data.investigates)}{list.some((test) => test.paused) && ` · ${list.filter((test) => test.paused).length} paused`}
          </p>
          <div className="space-y-4">
            {list.map((c) => (
              <CheckCard key={c.name} check={c} all={list} manage={data.managesChecks} rule={rule} clock={{ nowMs: data.nowMs, receivedAtMs: checks.dataUpdatedAt }} />
            ))}
          </div>
        </>
      )}
    </div>
  )
}

function CheckCard({ check: c, all, rule, clock, manage }: { check: CheckStatus; all: CheckStatus[]; rule: CheckRule | undefined; clock: { nowMs: number; receivedAtMs: number }; manage?: boolean }) {
  const navigate = useNavigate()
  const state = checkBadge(c, rule)
  const tone = c.paused ? { label: 'paused', badge: 'bg-muted text-muted-foreground' } : TONE[state]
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
    <Card className="gap-0 py-0" data-testid="check" data-state={c.paused ? 'paused' : state}>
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
            expects <span className="font-mono text-foreground">{c.playwright ? 'all tests pass' : expectWords(c.expect)}</span> · {c.cron ? <code>{c.cron} UTC</code> : everyWords(c.everySeconds)}
          </p>
          {c.nextRunMs && <p className="text-xs text-muted-foreground">Next run {new Date(c.nextRunMs).toLocaleString(undefined, { timeZone: 'UTC' })} UTC</p>}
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
          {!c.last && <p className="font-mono text-sm text-muted-foreground">No run yet</p>}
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
        <Button type="button" size="sm" variant="outline" className="ml-auto font-sans" data-testid="check-run-now" disabled={Boolean(c.paused || c.running || c.queued) || runNow.isPending} onClick={() => runNow.mutate()}>
          {c.running ? 'Running…' : c.queued ? 'Waiting…' : 'Run now'}
        </Button>
        <Button type="button" size="sm" variant="outline" className="font-sans" data-testid="check-investigate" onClick={() => void navigate({ to: '/chat', search: { ask: checkQuestion(c, rule, all) } })}>
          Investigate
        </Button>
      </div>
      {manage && <TestSettings check={c} />}
    </Card>
  )
}

function useTestManagement() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: api.manageCheck,
    onSuccess: () => queryClient.invalidateQueries({ queryKey: ['checks'] }),
  })
}

function ImportTests({ scheduled }: { scheduled: string[] }) {
  const [open, setOpen] = useState(false)
  const [files, setFiles] = useState<File[]>([])
  const [spec, setSpec] = useState('')
  const [fileError, setFileError] = useState('')
  const [schedule, setSchedule] = useState('')
  const [reading, setReading] = useState(false)
  const upload = useTestManagement()
  const deployed = useQuery({ queryKey: ['deployed-playwright-tests'], queryFn: api.playwrightSpecs, enabled: open })

  const standalone = deployed.data?.uploadsEnabled === true
  const busy = reading || upload.isPending
  const available = deployed.data?.specs.filter((path) => !scheduled.includes(path)) ?? []
  if (!open) return <Button type="button" size="sm" onClick={() => setOpen(true)}>Import tests</Button>

  function close() {
    setOpen(false)
    setFiles([])
    setSchedule('')
    setSpec('')
    setFileError('')
    upload.reset()
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (busy) return
    setReading(true)
    try {
      await importSelected()
    } finally {
      setReading(false)
    }
  }

  async function importSelected() {
    setFileError('')
    let action: Record<string, unknown>
    if (spec) {
      action = { action: 'add_playwright', spec }
    } else if (files.length === 1 && /\.json$/i.test(files[0].name)) {
      if (files[0].size > 60 * 1024) {
        setFileError('Choose a JSON file smaller than 60 KB.')
        return
      }
      try {
        action = { action: 'import', checks: JSON.parse(await files[0].text()) }
      } catch {
        setFileError('The file is not valid JSON.')
        return
      }
    } else if (standalone) {
      const file = files[0]
      if (files.length !== 1 || !/\.(spec|test)\.tsx?$/.test(file.name) || !file.size || file.size > 1024 * 1024) {
        setFileError('Choose one Playwright TypeScript file, up to 1 MB.')
        return
      }
      try {
        action = { action: 'upload_playwright', filename: file.name, source: await file.text(), cron: schedule }
      } catch {
        setFileError('Could not read the selected Playwright file.')
        return
      }
    } else if (files.length && files.length <= 25 && files.every((file) => /\.(spec|test)\.tsx?$/.test(file.name) && file.size <= 1024 * 1024)) {
      try {
        const [{ sha256 }, { bytesToHex }] = await Promise.all([import('@noble/hashes/sha2.js'), import('@noble/hashes/utils.js')])
        const references = await Promise.all(files.map(async (file) => ({
          name: file.name,
          sha256: bytesToHex(sha256(new Uint8Array(await file.arrayBuffer()))),
        })))
        action = { action: 'import_playwright', files: references }
      } catch {
        setFileError('Could not read the selected Playwright files.')
        return
      }
    } else {
      setFileError('Choose one JSON file or up to 25 Playwright TypeScript files, up to 1 MB each.')
      return
    }
    try {
      await upload.mutateAsync(action)
      close()
    } catch {
      // The API error is shown below the inputs.
    }
  }

  return (
    <form className="space-y-2 rounded-xl border bg-card p-4" onSubmit={(event) => void submit(event)}>
      <div className="flex flex-wrap items-end gap-2">
        <label className="grid gap-1 text-sm">Test definitions or Playwright files
          <Input type="file" accept=".json,.ts,.tsx" multiple={!standalone} disabled={busy || Boolean(spec)}
            onChange={(event) => { setFiles(Array.from(event.target.files ?? [])); setFileError(''); upload.reset() }} />
        </label>
        {available.length > 0 && (
          <label className="grid gap-1 text-sm">Deployed Playwright test
            <select className="h-8 max-w-72 rounded-lg border bg-card px-2 text-sm" disabled={busy}
              value={spec} onChange={(event) => { setSpec(event.target.value); setFileError(''); upload.reset() }}>
              <option value="">Choose from the server</option>
              {available.map((path) => <option key={path} value={path}>{path}</option>)}
            </select>
          </label>
        )}
        {standalone && !spec && files.length === 1 && /\.(spec|test)\.tsx?$/.test(files[0].name) && (
          <label className="grid gap-1 text-sm">Schedule (cron)
            <Input placeholder="Hourly by default" value={schedule} disabled={busy}
              onChange={(event) => setSchedule(event.target.value)} />
          </label>
        )}
        <Button type="submit" size="sm" disabled={(!spec && !files.length) || busy}>Import</Button>
        <Button type="button" size="sm" variant="ghost" disabled={busy} onClick={close}>Cancel</Button>
      </div>
      <p className="text-xs text-muted-foreground">{standalone
        ? 'Upload a standalone Playwright file or choose a test deployed with your project.'
        : 'A TypeScript file is matched against a deployed test. Enable the isolated Playwright runner to upload standalone files.'}</p>
      {(fileError || upload.error || deployed.error) && <p role="alert" className="text-sm text-destructive">{fileError || upload.error?.message || deployed.error?.message}</p>}
    </form>
  )
}

function TestSettings({ check }: { check: CheckStatus }) {
  const action = useTestManagement()
  const [cron, setCron] = useState<string>()
  const [dialog, confirm] = useConfirm()

  return (
    <div className="space-y-2 border-t px-5 py-2.5">
      <div className="flex flex-wrap items-center gap-2">
        <Button type="button" variant="outline" size="sm" disabled={action.isPending}
          onClick={() => action.mutate({ action: 'pause', name: check.name, paused: !check.paused })}>
          {check.paused ? 'Resume' : 'Pause'}
        </Button>
        {cron === undefined && <Button type="button" variant="outline" size="sm" disabled={action.isPending}
          onClick={() => { action.reset(); setCron(check.cron ?? '') }}>Edit schedule</Button>}
        <Button type="button" variant="ghost" size="sm" disabled={action.isPending} className="text-destructive"
          onClick={async () => {
            if (await confirm({ title: `Delete “${check.name}”?`, body: 'Its scheduled runs will stop.', action: 'Delete test' })) {
              action.mutate({ action: 'remove', name: check.name })
            }
          }}>Delete</Button>
      </div>
      {cron !== undefined && <form className="flex flex-wrap items-end gap-2" onSubmit={async (event) => {
        event.preventDefault()
        try {
          await action.mutateAsync({ action: 'schedule', name: check.name, cron })
          setCron(undefined)
        } catch {
          // Keep the schedule available for correction.
        }
      }}>
        <label className="grid gap-1 text-sm">Cron schedule (UTC)
          <Input className="font-mono" placeholder="*/15 * * * *" value={cron} maxLength={120} disabled={action.isPending}
            onChange={(event) => setCron(event.target.value)} />
        </label>
        <Button type="submit" size="sm" disabled={action.isPending}>Save schedule</Button>
        <Button type="button" variant="ghost" size="sm" disabled={action.isPending} onClick={() => { setCron(undefined); action.reset() }}>Cancel</Button>
        <p className="basis-full text-xs text-muted-foreground">Leave empty to use the original interval.</p>
      </form>}
      {action.error && <p role="alert" className="text-sm text-destructive">{action.error.message}</p>}
      {dialog}
    </div>
  )
}
