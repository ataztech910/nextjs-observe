import { AiUsageSummary } from '@/components/ai-usage'
import { useQuery } from '@tanstack/react-query'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useEffect, useRef, useSyncExternalStore } from 'react'
import { api, type ChatEvent } from '@/api'
import { AnomalyView } from '@/components/chat/anomaly-view'
import { CopyPrompt } from '@/components/copy-prompt'
import { EvidenceCardView } from '@/components/chat/evidence-cards'
import { PinToBoard } from '@/components/boards/pin-to-board'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { ConversationMessage, ConversationPanel } from '@/components/conversation/conversation'
import { PromptBox, Suggestions } from '@/components/conversation/prompt-box'
import { PageHeader } from '@/components/page-header'
import { reportPrompt } from '@/lib/agent-prompt'
import { chatStore } from '@/lib/chat-store'
import { investigations, notedText, shownTurn, type Turn, type TurnState } from '@/lib/chat-turns'
import { renderInline } from '@/lib/inline-markdown'

// The three workshop scenarios, one click away.
const SUGGESTIONS = [
  "Checkout is slow. What's causing it and which deployment introduced it?",
  'There are 500 errors on product pages. Which operation is failing and why?',
  'The product catalog is slower than expected but no single span stands out. What is wrong?',
]

const chatRoute = getRouteApi('/chat')

const STATE: Record<TurnState, { label: string; tone: string }> = {
  running: { label: 'investigating', tone: 'text-conversation' },
  answered: { label: 'report', tone: 'text-muted-foreground' },
  stopped: { label: 'stopped', tone: 'text-muted-foreground' },
  failed: { label: 'failed', tone: 'text-destructive' },
  noted: { label: 'noted', tone: 'text-muted-foreground' },
}

export function ChatPage() {
  const info = useQuery({ queryKey: ['chat-info'], queryFn: api.chatInfo })
  const chatEnabled = info.data?.enabled ?? false
  const { turns, selectedId } = useSyncExternalStore(chatStore.subscribe, chatStore.get)
  // Only the user's own questions block the input; a proactive investigation runs alongside.
  const running = turns.some((t) => t.running && !t.proactive)

  useEffect(() => {
    chatStore.setEnabled(chatEnabled)
  }, [chatEnabled])
  // Proactive turns: the detector found an anomaly and the agents investigate without being asked.
  useEffect(() => chatStore.listen(), [])

  // A question handed over in the URL (?ask=…, from the regression banner) is sent once, then removed from the URL so
  // a reload or the back button does not ask it again.
  const { ask: handedOver, draft } = chatRoute.useSearch()
  const navigate = useNavigate({ from: '/chat' })
  const sentRef = useRef<string>(undefined)
  useEffect(() => {
    if (!handedOver || !chatEnabled || sentRef.current === handedOver) return
    sentRef.current = handedOver
    void navigate({ search: {}, replace: true })
    void chatStore.ask(handedOver)
  }, [handedOver, chatEnabled, navigate])

  const list = investigations(turns)
  const shown = shownTurn(turns, selectedId)

  const sidebar = list.length > 0 && (
    <nav aria-label="Investigation history" className="max-h-56 space-y-1 overflow-y-auto rounded-xl border bg-card/50 p-2 lg:sticky lg:top-8 lg:max-h-[calc(100dvh-6rem)]" data-testid="investigations">
      <p className="px-2 pb-1 font-mono text-[11px] tracking-wider text-muted-foreground uppercase">History · {list.length}</p>
      {list.map((item) => (
        <button
          key={item.id}
          type="button"
          aria-current={item.id === shown?.id ? 'true' : undefined}
          onClick={() => chatStore.select(item.id)}
          className="block w-full rounded-lg border border-transparent px-2 py-1.5 text-left hover:bg-muted/50 aria-[current=true]:border-conversation/40 aria-[current=true]:bg-conversation/10"
          data-testid="investigation"
          data-state={item.state}
        >
          <span className="line-clamp-2 text-sm">{item.title}</span>
          <span className="mt-0.5 flex items-center gap-2 font-mono text-[11px] text-muted-foreground">
            <span className={item.kind === 'anomaly' ? (item.severity === 'critical' ? 'text-destructive' : 'text-warning') : ''}>{item.kind === 'anomaly' ? (item.severity ?? 'anomaly') : 'question'}</span>
            <span className={`${STATE[item.state].tone} ${item.state === 'running' ? 'animate-pulse' : ''}`}>{STATE[item.state].label}</span>
            <span className="ml-auto tabular-nums">{new Date(item.startedAtMs).toLocaleTimeString()}</span>
          </span>
        </button>
      ))}
    </nav>
  )

  const turn = shown && <>
    <AiUsageSummary scope="investigations" reference={shown.id} live={shown.running} />
    <TurnView key={shown.id} turn={shown} onStop={() => chatStore.stop(shown)} />
  </>

  return (
    <div data-conversation="incident" className="mx-auto max-w-6xl space-y-4">
      <PageHeader title="Investigations" subtitle="Investigate errors and regressions with evidence from your traces.">
        {info.data?.enabled && (
          <Badge variant={info.data.mode === 'mock' ? 'outline' : 'secondary'} className="font-mono" data-testid="chat-mode">
            {info.data.mode === 'mock' ? 'MOCK — no real model' : 'REAL model'}
          </Badge>
        )}
        {turns.length > 0 && chatEnabled && (
          <Button type="button" variant="outline" size="sm" onClick={chatStore.newConversation} disabled={running}>
            New investigation
          </Button>
        )}
      </PageHeader>

      <div className={sidebar ? 'grid items-start gap-4 lg:grid-cols-[17rem_minmax(0,1fr)]' : ''}>
        {sidebar}
        <ConversationPanel label="Investigation conversation">
          {info.data && !info.data.enabled && (
            <div className="space-y-1 rounded-lg border p-3 text-sm" data-testid="chat-disabled">
              <p className="font-medium">Investigations are disabled</p>
              <p className="text-muted-foreground">{info.data.reason}</p>
            </div>
          )}
          {info.isLoading && <p role="status" className="px-1 text-sm text-muted-foreground">Loading investigations…</p>}
          {info.isError && <p role="alert" className="px-1 text-sm text-destructive">{info.error.message}</p>}
          {turn}
          {chatEnabled && !shown && <Suggestions items={SUGGESTIONS} onPick={(question) => void chatStore.ask(question)} disabled={running} />}
          {chatEnabled && (
            <PromptBox key={draft} initialText={draft} onSend={(question) => {
              if (draft) void navigate({ search: {}, replace: true })
              void chatStore.ask(question)
            }} busy={running} label="Question"
              status={running ? 'Investigating…' : undefined}
              placeholder={shown ? 'Ask a follow-up…' : 'What should we investigate?'} />
          )}
        </ConversationPanel>
      </div>
    </div>
  )
}

function TurnView({ turn, onStop }: { turn: Turn; onStop: () => void }) {
  const anomaly = turn.events.find((e): e is Extract<ChatEvent, { type: 'anomaly' }> => e.type === 'anomaly')
  const steps = turn.events.filter((e): e is Extract<ChatEvent, { type: 'step' }> => e.type === 'step')
  const cards = turn.events.flatMap((e) => (e.type === 'card' ? [e.card] : []))
  const report = turn.events.find((e): e is Extract<ChatEvent, { type: 'report' }> => e.type === 'report')
  const error = turn.events.find((e): e is Extract<ChatEvent, { type: 'error' }> => e.type === 'error')
  const stopped = turn.events.some((e) => e.type === 'stopped')
  const noted = turn.events.find((e): e is Extract<ChatEvent, { type: 'noted' }> => e.type === 'noted')
  const hasBody = steps.length > 0 || cards.length > 0 || report || error || stopped || noted || turn.running
  return (
    <div className="space-y-2" data-testid="chat-turn" data-proactive={turn.proactive ? 'true' : undefined}>
      {anomaly ? (
        <AnomalyView anomaly={anomaly.anomaly} />
      ) : (
        <ConversationMessage role="user" className="whitespace-pre-wrap">{turn.question}</ConversationMessage>
      )}
      {hasBody && (
        <ConversationMessage role="assistant" className="space-y-3">
          <ol className="space-y-1 font-mono text-xs text-muted-foreground" data-testid="chat-steps">
            {steps.map((s, i) => (
              <li key={i}>
                <span className={s.agent === 'orchestrator' ? 'text-foreground' : 'pl-4'}>
                  {s.agent} → {s.tool}
                </span>
                {Object.keys(s.args).length > 0 && <span className="ml-1 opacity-70">{JSON.stringify(s.args).slice(0, 120)}</span>}
              </li>
            ))}
            {turn.running && (
              <li className="flex items-center gap-3">
                <span className="animate-pulse">{turn.proactive ? 'agents are investigating on their own…' : 'working…'}</span>
                <Button type="button" variant="outline" size="sm" className="h-6 px-2 font-sans text-xs" onClick={onStop} data-testid="chat-stop">
                  Stop
                </Button>
              </li>
            )}
            {stopped && <li data-testid="chat-stopped">stopped — what was found until then is above</li>}
            {noted && <li data-testid="chat-noted">{notedText(noted, (ms) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }))}</li>}
          </ol>
          {cards.length > 0 && (
            <div className="grid gap-2 sm:grid-cols-2" data-testid="chat-cards">
              {cards.map((card, i) => (
                <div key={i} className="space-y-1">
                  <EvidenceCardView card={card} />
                  <PinToBoard card={card} />
                </div>
              ))}
            </div>
          )}
          {report && (
            <p className="whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]" data-testid="chat-report">
              {renderInline(report.text)}
            </p>
          )}
          {report && (
            <div className="flex justify-end">
              <CopyPrompt build={() => reportPrompt(turn.question, report.text, cards)} />
            </div>
          )}
          {error && (
            <p className="text-destructive" data-testid="chat-error">
              {error.message}
            </p>
          )}
        </ConversationMessage>
      )}
    </div>
  )
}
