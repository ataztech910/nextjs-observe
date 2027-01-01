import { AiUsageSummary } from '@/components/ai-usage'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type BoardMessage } from '@/api'
import { PromptBox, Suggestions } from '@/components/conversation/prompt-box'
import { ConversationMessage, ConversationPanel } from '@/components/conversation/conversation'
import type { SessionGoalSource } from '../../../../src/boards/session-goal'
import { stepWords, SUGGESTIONS, turnAlert } from '@/lib/boards'

const GOAL_DRAFT = 'Create a conversion goal on this board using the attached session as an example.\n\nCount this as success: '

/**
 * The board's chat: say what to show or how it should look, and the board changes on the right while the builder works.
 * `first` is the request a new board was made with: sent once, as soon as the chat is ready.
 */
export function BoardChat({ boardId, empty, first, goalSource, onFirstSent }: { boardId: string; empty: boolean; first?: string; goalSource?: SessionGoalSource; onFirstSent?: () => void }) {
  const queryClient = useQueryClient()
  const builder = useQuery({ queryKey: ['board-builder'], queryFn: api.boardBuilder, staleTime: Infinity })
  const messages = useQuery({ queryKey: ['board-messages', boardId], queryFn: () => api.boardMessages(boardId) })
  const [pending, setPending] = useState<string>()
  const [status, setStatus] = useState<string>()
  const [error, setError] = useState<string>()
  const stop = useRef<AbortController>(undefined)
  const sentFirst = useRef(false)
  const end = useRef<HTMLDivElement>(null)
  const enabled = builder.data?.enabled === true

  const send = useCallback(async (text: string, source?: SessionGoalSource) => {
    setPending(text)
    setError(undefined)
    setStatus('Thinking…')
    stop.current = new AbortController()
    const last = queryClient.getQueryData<BoardMessage[]>(['board-messages', boardId])?.at(-1)
    let failed: string | undefined
    try {
      await api.boardChat(boardId, text, (event) => {
        if (event.type === 'step') setStatus(stepWords(event.tool))
        if (event.type === 'board') queryClient.setQueryData(['board', boardId], event.board)
        if (event.type === 'reply' && source) onFirstSent?.()
        if (event.type === 'error' && event.message !== 'stopped') failed = event.message
      }, stop.current.signal, source)
    } catch (failure) {
      if ((failure as Error).name !== 'AbortError') failed = (failure as Error).message
    } finally {
      setPending(undefined)
      setStatus(undefined)
      await queryClient.invalidateQueries({ queryKey: ['board-messages', boardId] })
      setError(turnAlert(failed, last, queryClient.getQueryData<BoardMessage[]>(['board-messages', boardId]) ?? []))
      await queryClient.invalidateQueries({ queryKey: ['board', boardId] })
      void queryClient.invalidateQueries({ queryKey: ['ai-usage'] })
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
      void queryClient.invalidateQueries({ queryKey: ['board-home'] })
    }
  }, [boardId, queryClient, onFirstSent])

  useEffect(() => () => stop.current?.abort(), [])
  useEffect(() => {
    if (!first || goalSource || sentFirst.current || !enabled || !messages.data) return
    sentFirst.current = true
    onFirstSent?.()
    if (messages.data.length === 0) void send(first)
  }, [first, goalSource, enabled, messages.data, send, onFirstSent])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [messages.data?.length, pending])

  const lines: BoardMessage[] = [...(messages.data ?? []), ...(pending ? [{ role: 'user' as const, text: pending, atMs: Date.now(), goalSource }] : [])]
  return (
    <ConversationPanel as="aside" label="Board chat" className="lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]">
      <AiUsageSummary scope="boards" reference={boardId} live={pending !== undefined} />
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto" data-testid="board-messages">
        {lines.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {enabled ? 'Say what this board should show — and later, how it should look: bigger numbers, what goes on top, which colour.' : builder.data?.reason ?? ''}
          </p>
        )}
        {lines.map((m, i) => (
          <ConversationMessage key={i} role={m.role} className="whitespace-pre-wrap">
            {m.text}
            {m.goalSource && <SessionLink source={m.goalSource} />}
          </ConversationMessage>
        ))}
        {error && <p role="alert" className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</p>}
        <div ref={end} />
      </div>
      {enabled && empty && !pending && !goalSource && <Suggestions items={SUGGESTIONS} onPick={(text) => void send(text)} />}
      {enabled
        ? <>
          {goalSource && <div className="flex items-center justify-between gap-2 px-1 text-xs">
            <SessionLink source={goalSource} />
            <button type="button" disabled={pending !== undefined} className="text-muted-foreground hover:underline" onClick={onFirstSent}>Remove reference</button>
          </div>}
          <PromptBox key={goalSource ? `${goalSource.app}/${goalSource.session}/${goalSource.checkpoint ?? ''}` : 'board'}
            onSend={(text) => void send(text, goalSource)} busy={pending !== undefined} status={status}
            initialText={goalSource ? GOAL_DRAFT : undefined} requireEdit={Boolean(goalSource)}
            placeholder={empty ? 'What do you want to watch?' : 'Change the board: “make the numbers bigger”, “add errors of /api/markets for a week”…'} />
        </>
        : builder.data && <p className="text-xs text-muted-foreground">{builder.data.reason}</p>}
      {pending !== undefined && <button type="button" className="self-start text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => stop.current?.abort()}>Stop</button>}
    </ConversationPanel>
  )
}

function SessionLink({ source }: { source: SessionGoalSource }) {
  return (
    <Link to="/semantic" search={{ app: source.app, session: source.session, checkpoint: source.checkpoint }}
      className="block text-xs text-conversation underline-offset-2 hover:underline">
      {source.checkpoint ? 'Open selected event' : 'Open recorded session'} · {source.app}
    </Link>
  )
}
