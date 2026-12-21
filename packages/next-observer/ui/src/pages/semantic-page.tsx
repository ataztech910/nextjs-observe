import { keepPreviousData, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { RefreshCw, Search } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { rememberApplication, usePreferredApplication } from '@/lib/application-preference'
import { semanticRequest } from '@/lib/semantic-api'
import { semanticReplayOrigin } from '../../../src/collector/semantic-replay-origin'
import type { SemanticSessionIndex, SemanticSessionSummary } from '../../../src/collector/semantic-types'
import { SemanticFeedback } from './semantic-feedback'
import { SemanticSessionView } from './semantic-session-view'

const route = getRouteApi('/semantic')
const minute = 60_000
const periods = {
  all: 0,
  '1h': 60 * minute,
  '24h': 24 * 60 * minute,
  '7d': 7 * 24 * 60 * minute,
  '30d': 30 * 24 * 60 * minute,
} as const
type Period = keyof typeof periods
type Traffic = 'people' | 'automated' | 'all'

const timestamp = (ms: number) => new Date(ms).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })

export function sessionDuration(session: SemanticSessionSummary): string {
  const seconds = Math.max(0, Math.floor((session.updatedAt - session.startedAt) / 1000))
  const hours = Math.floor(seconds / 3600)
  const minutes = Math.floor(seconds / 60) % 60
  if (hours) return `${hours}h ${minutes}m`
  return minutes ? `${minutes}m ${seconds % 60}s` : `${seconds}s`
}

export function SemanticPage() {
  const { replay, view, app, session, checkpoint } = route.useSearch()
  const navigate = useNavigate({ from: '/semantic' })
  const queryClient = useQueryClient()
  const [offset, setOffset] = useState(0)
  const application = usePreferredApplication()
  const [period, setPeriod] = useState<Period>('all')
  // People by default: a session an automated browser recorded is not what a person did.
  const [traffic, setTraffic] = useState<Traffic>('people')
  const [draft, setDraft] = useState('')
  const [query, setQuery] = useState('')
  const sessions = useQuery({
    queryKey: ['semantic-workbench', 'index', { offset, application, period, query, traffic }],
    queryFn: () => {
      const params = new URLSearchParams({ offset: String(offset) })
      if (application) params.set('app', application)
      if (period !== 'all') params.set('since', String(Date.now() - periods[period]))
      if (query) params.set('q', query)
      if (traffic !== 'all') params.set('traffic', traffic)
      return semanticRequest<SemanticSessionIndex>('session-index?' + params)
    },
    enabled: view !== 'feedback',
    retry: false,
    placeholderData: keepPreviousData,
  })
  const entries = sessions.data?.sessions ?? []
  const selected = app && session ? { app, sessionId: session } : !sessions.isPlaceholderData ? entries[0] : undefined
  const key = selected ? `${selected.app}/${selected.sessionId}` : ''
  const active = entries.find((entry) => entry.app === selected?.app && entry.sessionId === selected.sessionId)
  const origin = semanticReplayOrigin(replay) ?? sessions.data?.replayOrigin

  function clearSelection() {
    setOffset(0)
    void navigate({ search: (previous) => ({ ...previous, app: undefined, session: undefined, checkpoint: undefined }), replace: true })
  }

  function search(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    setQuery(draft.trim())
    clearSelection()
  }

  return <div className="space-y-5">
    <PageHeader title="Semantic sessions">
      {view !== 'feedback' && <Button variant="outline" type="button" onClick={() => void queryClient.invalidateQueries({ queryKey: ['semantic-workbench'] })}>
        <RefreshCw aria-hidden /> Refresh
      </Button>}
    </PageHeader>
    <nav aria-label="Semantic sections" className="flex flex-wrap gap-2 border-b pb-2">
      <Button variant={view !== 'feedback' ? 'secondary' : 'ghost'} size="sm" aria-pressed={view !== 'feedback'}
        onClick={() => void navigate({ search: (previous) => ({ ...previous, view: undefined }) })}>Sessions</Button>
      <Button variant={view === 'feedback' ? 'secondary' : 'ghost'} size="sm" aria-pressed={view === 'feedback'}
        onClick={() => void navigate({ search: (previous) => ({ ...previous, view: 'feedback' }) })}>Product feedback</Button>
    </nav>

    {view === 'feedback' ? <SemanticFeedback /> : <>
      <form className="flex flex-wrap items-end gap-3" onSubmit={search}>
        <div className="grid gap-1 text-xs text-muted-foreground">
          <label htmlFor="semantic-period">Period</label>
          <select id="semantic-period" className="h-9 rounded-md border bg-card px-2.5 text-sm text-card-foreground" value={period}
            onChange={(event) => { setPeriod(event.target.value as Period); clearSelection() }}>
            <option value="all">All time</option><option value="1h">Last hour</option>
            <option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option><option value="30d">Last 30 days</option>
          </select>
        </div>
        <div className="grid gap-1 text-xs text-muted-foreground">
          <label htmlFor="semantic-application">Application</label>
          <select id="semantic-application" className="h-9 rounded-md border bg-card px-2.5 text-sm text-card-foreground" value={application ?? ''}
            onChange={(event) => { rememberApplication(event.target.value || undefined); clearSelection() }}>
            <option value="">All applications</option>
            {application && !sessions.data?.applications.includes(application) && <option>{application}</option>}
            {sessions.data?.applications.map((name) => <option key={name}>{name}</option>)}
          </select>
        </div>
        <div className="grid gap-1 text-xs text-muted-foreground">
          <label htmlFor="semantic-traffic">Traffic</label>
          <select id="semantic-traffic" className="h-9 rounded-md border bg-card px-2.5 text-sm text-card-foreground" value={traffic}
            onChange={(event) => { setTraffic(event.target.value as Traffic); clearSelection() }}>
            <option value="people">People</option><option value="automated">Automated browsers</option><option value="all">Everyone</option>
          </select>
        </div>
        <label className="grid min-w-48 flex-1 gap-1 text-xs text-muted-foreground">Search sessions
          <Input type="search" value={draft} maxLength={200} onChange={(event) => setDraft(event.target.value)} placeholder="Prompt, route or session ID" />
        </label>
        <Button type="submit" variant="outline"><Search aria-hidden /> Search</Button>
      </form>

      {sessions.error && <p role="alert" className="text-sm text-destructive">{sessions.error.message}</p>}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-[minmax(14rem,20rem)_minmax(0,1fr)]">
        <aside aria-label="Recorded sessions" className="min-w-0 space-y-3 lg:sticky lg:top-4">
          {sessions.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading sessions…</p>}
          {!sessions.isLoading && !sessions.error && !entries.length && <Card className="gap-1 px-4 py-4">
            <h2 className="font-medium">No sessions found</h2>
            <p className="text-sm text-muted-foreground">{query || application || period !== 'all' || traffic !== 'all' ? 'Try another search, period or traffic.' : 'Recorded sessions will appear here.'}</p>
          </Card>}
          <div className="grid max-h-72 gap-2 overflow-y-auto pr-1 lg:max-h-[calc(100dvh-15rem)]" aria-busy={sessions.isPlaceholderData}>
            {entries.map((row) => {
              const rowKey = `${row.app}/${row.sessionId}`
              return <button key={rowKey} type="button" aria-pressed={key === rowKey} disabled={sessions.isPlaceholderData}
                className="min-w-0 rounded-lg border bg-card px-4 py-3 text-left hover:bg-accent aria-pressed:border-signal/50 aria-pressed:bg-signal/10 disabled:opacity-70"
                onClick={() => void navigate({ search: (previous) => ({ ...previous, app: row.app, session: row.sessionId, checkpoint: undefined }) })}>
                <span className="line-clamp-2 break-words text-sm font-medium">{row.firstPrompt?.trim() || row.firstRoute}</span>
                <span className="mt-1 flex flex-wrap gap-x-2 gap-y-1 text-xs text-muted-foreground">
                  <span>{row.app}</span><span>{timestamp(row.startedAt)}</span><span>{sessionDuration(row)}</span>
                  {row.source === 'automated' && <span className="text-warning" data-testid="session-source">automated browser</span>}
                  {row.feedbackCount > 0 && <span className="text-signal">{row.feedbackCount} {row.feedbackCount === 1 ? 'feedback item' : 'feedback items'}</span>}
                </span>
              </button>
            })}
          </div>
          <div className="flex flex-wrap gap-2">
            {offset > 0 && <Button variant="outline" size="sm" disabled={sessions.isPlaceholderData} onClick={() => setOffset(offset - 50)}>Newer sessions</Button>}
            {sessions.data?.nextOffset != null && <Button variant="outline" size="sm" disabled={sessions.isPlaceholderData}
              onClick={() => setOffset(sessions.data?.nextOffset ?? 0)}>Older sessions</Button>}
          </div>
        </aside>

        {selected && <SemanticSessionView key={`${key}/${checkpoint ?? ''}`} app={selected.app} sessionId={selected.sessionId} summary={active} replayOrigin={origin} initialCheckpoint={checkpoint} />}
      </div>
    </>}
  </div>
}
