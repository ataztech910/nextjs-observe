import { useInfiniteQuery, useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Activity, ArrowRight, Bot, ChevronDown, CircleAlert, LayoutGrid, LoaderCircle, MessageSquare, MessageSquarePlus, MousePointerClick, Play } from 'lucide-react'
import { useState } from 'react'
import { SessionToBoard } from '@/components/boards/session-to-board'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Timeline, TimelineItem } from '@/components/ui/timeline'
import { semanticRequest } from '@/lib/semantic-api'
import type { SemanticActivity, SemanticCheckpoint, SemanticSessionSummary, SemanticTurn } from '../../../src/collector/semantic-types'

const PAGE_SIZE = 50
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
const labels = {
  page: { title: 'Page opened', icon: ArrowRight },
  prompt: { title: 'Prompt sent', icon: MessageSquare },
  reply: { title: 'Studio replied', icon: Bot },
  action: { title: 'User action', icon: MousePointerClick },
  failure: { title: 'Studio error', icon: CircleAlert },
  render: { title: 'Report rendered', icon: LayoutGrid },
  building: { title: 'Report updating', icon: LoaderCircle },
  feedback: { title: 'Feedback submitted', icon: MessageSquarePlus },
  state: { title: 'State changed', icon: Activity },
} satisfies Record<SemanticActivity['kind'], { title: string; icon: typeof Activity }>

type Tab = 'timeline' | 'conversation' | 'details'
const tabs = { timeline: 'Timeline', conversation: 'Conversation', details: 'Details' } as const

export function SemanticSessionView({ app, sessionId, summary, replayOrigin, initialCheckpoint }: {
  app: string; sessionId: string; summary?: SemanticSessionSummary; replayOrigin?: string; initialCheckpoint?: string
}) {
  const [tab, setTab] = useState<Tab>(initialCheckpoint ? 'details' : 'timeline')
  const [checkpointId, setCheckpointId] = useState<string | undefined>(initialCheckpoint)
  const key = `${app}/${sessionId}`
  const base = `sessions/${key}`
  const summaryQuery = useQuery({
    queryKey: ['semantic-workbench', key, 'summary'], queryFn: () => semanticRequest<SemanticSessionSummary>(`${base}/summary`),
    enabled: !summary, retry: false,
  })
  const session = summary ?? summaryQuery.data
  const selected = checkpointId ?? session?.latestCheckpointId
  const activity = useInfiniteQuery({
    queryKey: ['semantic-workbench', key, 'activity'],
    queryFn: ({ pageParam }) => semanticRequest<SemanticActivity[]>(`${base}/activity?offset=${pageParam}`),
    initialPageParam: 0,
    getNextPageParam: (last, _all, offset) => last.length === PAGE_SIZE ? offset + PAGE_SIZE : undefined,
    enabled: tab === 'timeline', retry: false,
  })
  const conversation = useQuery({
    queryKey: ['semantic-workbench', key, 'conversation'],
    queryFn: async () => {
      const result: SemanticTurn[] = []
      for (let offset = 0; offset < 500; offset += PAGE_SIZE) {
        const part = await semanticRequest<SemanticTurn[]>(`${base}/interactions?offset=${offset}`)
        result.push(...part)
        if (part.length < PAGE_SIZE) break
      }
      return result
    },
    enabled: tab === 'conversation', retry: false,
  })
  const checkpoint = useQuery({
    queryKey: ['semantic-workbench', key, selected, 'details'],
    queryFn: () => semanticRequest<SemanticCheckpoint>(`${base}/checkpoints/${selected}`),
    enabled: !!selected && (tab === 'details' || (tab === 'timeline' && !!checkpointId)), retry: false,
  })
  const rows = activity.data?.pages.flat() ?? []
  const error = summaryQuery.error || (tab === 'timeline' ? activity.error : tab === 'conversation' ? conversation.error : checkpoint.error)
  const target = replayOrigin && selected
    ? `${replayOrigin}/replay?app=${encodeURIComponent(app)}&session=${encodeURIComponent(sessionId)}&checkpoint=${encodeURIComponent(selected)}`
    : undefined

  return <Card className="min-w-0 gap-0 overflow-visible py-0">
    <div className="sticky top-14 z-20 rounded-t-2xl bg-card md:top-0">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b px-4 py-4 sm:px-5">
        <div className="min-w-0 flex-1 space-y-1">
          <h2 className="break-words text-lg font-semibold">{session?.firstPrompt?.trim() || session?.firstRoute || 'Recorded session'}</h2>
          <p className="text-sm text-muted-foreground">{app}{session && ` · ${session.count} ${session.count === 1 ? 'checkpoint' : 'checkpoints'}`}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {session && <SessionToBoard source={{ app, session: sessionId }} />}
          {target && <Button asChild size="sm"><a href={target}><Play aria-hidden />{checkpointId ? 'Replay from here' : 'Replay latest state'}</a></Button>}
        </div>
      </header>
      <nav aria-label="Session details" className="flex flex-wrap gap-1 border-b p-2 sm:px-4">
        {(Object.keys(tabs) as Tab[]).map((value) => <Button key={value} type="button" size="sm"
          variant={tab === value ? 'secondary' : 'ghost'} aria-pressed={tab === value} onClick={() => setTab(value)}>{tabs[value]}</Button>)}
      </nav>
    </div>
    <div className="min-w-0 p-4 sm:p-5">
      {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
      {tab === 'timeline' && <>
        {activity.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading timeline…</p>}
        {rows.length > 0 && <Timeline aria-label="Session timeline">
          {rows.map((event) => {
            const { icon: Icon, title } = labels[event.kind]
            const active = selected === event.id
            const expanded = checkpointId === event.id
            const previewId = `checkpoint-preview-${event.id}`
            return <TimelineItem key={event.id} active={active} tone={event.kind === 'failure' ? 'danger' : 'default'} marker={<Icon className="size-4" />}>
              <div className="min-w-0 overflow-hidden rounded-lg border border-transparent data-[active=true]:border-signal/30 data-[active=true]:bg-signal/5" data-active={active}>
                <button type="button" aria-expanded={expanded} aria-controls={previewId}
                  onClick={() => setCheckpointId(expanded ? undefined : event.id)}
                  className="group grid w-full min-w-0 grid-cols-[minmax(0,1fr)_1rem] items-start gap-2 px-3 py-2.5 text-left hover:bg-accent">
                  <span className="min-w-0">
                    <span className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
                      <strong className="text-sm font-medium">{title}</strong>
                      <time className="font-mono text-xs text-muted-foreground" dateTime={new Date(event.timestamp).toISOString()}>{time(event.timestamp)}</time>
                      <span className="text-xs text-muted-foreground">#{event.sequence}</span>
                    </span>
                    {!expanded && event.summary && <span className="mt-1 line-clamp-2 break-words text-sm">{event.summary}</span>}
                    {!expanded && event.expected && <span className="mt-0.5 line-clamp-2 break-words text-sm"><span className="text-muted-foreground">Expected: </span>{event.expected}</span>}
                    <span className="block truncate font-mono text-xs text-muted-foreground" title={event.route}>{event.route}</span>
                  </span>
                  <ChevronDown aria-hidden className="mt-0.5 size-4 text-muted-foreground transition-transform group-aria-expanded:rotate-180" />
                </button>
                <div id={previewId} hidden={!expanded}>
                  {expanded && <EventPreview event={event} data={checkpoint.data} loading={checkpoint.isLoading}
                    error={checkpoint.error?.message} replayUrl={target} openDetails={() => setTab('details')}
                    openConversation={() => setTab('conversation')}
                    goalAction={<SessionToBoard source={{ app, session: sessionId, checkpoint: event.id }} />} />}
                </div>
              </div>
            </TimelineItem>
          })}
        </Timeline>}
        {activity.hasNextPage && <Button className="mt-3" variant="outline" size="sm" disabled={activity.isFetchingNextPage} onClick={() => void activity.fetchNextPage()}>Load more events</Button>}
      </>}
      {tab === 'conversation' && <>
        {conversation.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading conversation…</p>}
        {conversation.data && <Conversation entries={conversation.data} onCheckpoint={(id) => { setCheckpointId(id); setTab('details') }} />}
      </>}
      {tab === 'details' && <>
        {checkpoint.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading checkpoint…</p>}
        {checkpoint.data && <CheckpointDetails data={checkpoint.data} endpoint={`/api/semantic/${base}/checkpoints/${checkpoint.data.id}`}
          goalAction={<SessionToBoard source={{ app, session: sessionId, checkpoint: checkpoint.data.id }} />} />}
      </>}
    </div>
  </Card>
}

function EventPreview({ event, data, loading, error, replayUrl, openDetails, openConversation, goalAction }: {
  event: SemanticActivity
  data?: SemanticCheckpoint
  loading: boolean
  error?: string
  replayUrl?: string
  openDetails: () => void
  openConversation: () => void
  goalAction: React.ReactNode
}) {
  const interaction = data?.interaction
  const text = interaction?.response ?? interaction?.prompt ?? event.summary
  const components = data?.state.components ?? []

  return <section aria-label={`Event preview for checkpoint ${event.sequence}`} className="space-y-3 border-t border-signal/20 px-3 py-3">
    {event.kind === 'feedback' ? <dl className="grid gap-x-3 gap-y-1 text-sm sm:grid-cols-[6rem_minmax(0,1fr)]">
      {event.summary && <><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground sm:pt-0.5">Problem</dt><dd className="whitespace-pre-wrap break-words">{event.summary}</dd></>}
      {event.expected && <><dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground sm:pt-0.5">Expected</dt><dd className="whitespace-pre-wrap break-words">{event.expected}</dd></>}
    </dl> : text && <p className="whitespace-pre-wrap break-words text-sm">{text}</p>}
    {loading && <p role="status" className="text-xs text-muted-foreground">Loading checkpoint…</p>}
    {error && <p role="alert" className="text-xs text-destructive">{error}</p>}
    {data?.incomplete && <p role="status" className="text-xs text-warning">Some application data is missing from this capture.</p>}
    {components.length > 0 && <div>
      <p className="text-xs font-medium text-muted-foreground">Recorded components</p>
      <ul className="mt-1 flex flex-wrap gap-1">
        {components.map(({ id, type }) => <li key={id} className="max-w-full break-all rounded bg-muted px-2 py-1 font-mono text-xs">{type} · {id}</li>)}
      </ul>
    </div>}
    <div className="flex flex-wrap gap-2">
      {replayUrl && <Button asChild size="sm"><a href={replayUrl}><Play aria-hidden /> Replay this event</a></Button>}
      {goalAction}
      <Button type="button" variant="outline" size="sm" onClick={openDetails}>Open details</Button>
      {interaction && <Button type="button" variant="ghost" size="sm" onClick={openConversation}>Open conversation</Button>}
    </div>
  </section>
}

function Conversation({ entries, onCheckpoint }: { entries: SemanticTurn[]; onCheckpoint: (id: string) => void }) {
  const groups = new Map<string, { first: SemanticTurn; parts: Map<number, string>; count: number }>()
  for (const entry of entries) {
    const { interaction } = entry
    const raw = interaction.output
    const meta = raw && typeof raw === 'object' && !Array.isArray(raw) ? raw : undefined
    const index = meta?.index
    const messageId = interaction.conversationId && typeof index === 'number' ? `${interaction.conversationId}/${index}` : interaction.id
    const group = groups.get(messageId) ?? { first: entry, parts: new Map<number, string>(), count: 1 }
    group.parts.set(typeof meta?.part === 'number' ? meta.part : 0, interaction.response ?? interaction.prompt ?? '')
    if (typeof meta?.total === 'number') group.count = Math.max(group.count, meta.total)
    groups.set(messageId, group)
  }

  if (!groups.size) return <p className="text-sm text-muted-foreground">No Studio conversation recorded in this session.</p>
  return <ol className="space-y-3">
    {[...groups.values()].map(({ first, parts, count }) => {
      const { interaction } = first
      return <li key={first.checkpointId} className="space-y-2 rounded-lg border bg-background/30 p-3">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <strong className="text-sm font-medium">{interaction.response === undefined ? 'Product owner' : interaction.status === 'failed' ? 'Studio error' : 'Studio'}</strong>
          <button type="button" className="text-xs text-signal underline underline-offset-2" onClick={() => onCheckpoint(first.checkpointId)}>Checkpoint #{first.sequence}</button>
        </div>
        <p className="whitespace-pre-wrap break-words text-sm">{[...parts].sort(([a], [b]) => a - b).map(([, text]) => text).join('')}</p>
        {parts.size < count && <p className="text-xs text-warning">Part of this message is missing.</p>}
      </li>
    })}
  </ol>
}

function CheckpointDetails({ data, endpoint, goalAction }: { data: SemanticCheckpoint; endpoint: string; goalAction: React.ReactNode }) {
  return <div className="min-w-0 space-y-3">
    <div>
      <h3 className="break-all font-mono text-sm font-medium">{data.state.route}</h3>
      <p className="mt-1 text-xs text-muted-foreground">Checkpoint #{data.sequence} · {data.appVersion ?? 'Unknown application version'} · {new Date(data.timestamp).toLocaleString()}</p>
    </div>
    {data.incomplete && <p role="status" className="text-sm text-warning">Some application data is missing from this capture.</p>}
    <div className="flex flex-wrap gap-4 text-sm">
      {goalAction}
      {data.traceId && <Link to="/traces/$traceId" params={{ traceId: data.traceId }} className="underline underline-offset-4">Open trace</Link>}
      <a href={endpoint} download={`checkpoint-${data.id}.json`} className="underline underline-offset-4">Export fixture</a>
    </div>
    {data.state.components.map((entry) => <details className="rounded border p-3" key={entry.id}>
      <summary className="break-words text-sm">{entry.type} · {entry.id}{entry.parentId ? ` · parent ${entry.parentId}` : ''}</summary>
      <pre className="mt-2 overflow-auto text-xs">{JSON.stringify(entry, null, 2)}</pre>
    </details>)}
    <details className="rounded border p-3"><summary className="text-sm">Checkpoint JSON</summary>
      <pre className="mt-2 overflow-auto text-xs">{JSON.stringify(data, null, 2)}</pre>
    </details>
  </div>
}
