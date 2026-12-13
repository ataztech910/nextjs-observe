import { useQuery, useQueryClient } from '@tanstack/react-query'
import { useCallback, useEffect, useRef, useState } from 'react'
import { api, type BoardMessage } from '@/api'
import { PromptBox, Suggestions } from '@/components/boards/prompt-box'
import { stepWords, SUGGESTIONS } from '@/lib/boards'
import { cn } from '@/lib/utils'

/**
 * The board's chat: say what to show or how it should look, and the board changes on the right while the builder works.
 * `first` is the request a new board was made with: sent once, as soon as the chat is ready.
 */
export function BoardChat({ boardId, empty, first, onFirstSent }: { boardId: string; empty: boolean; first?: string; onFirstSent?: () => void }) {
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

  const send = useCallback(async (text: string) => {
    setPending(text)
    setError(undefined)
    setStatus('Thinking…')
    stop.current = new AbortController()
    try {
      await api.boardChat(boardId, text, (event) => {
        if (event.type === 'step') setStatus(stepWords(event.tool))
        if (event.type === 'board') queryClient.setQueryData(['board', boardId], event.board)
        if (event.type === 'error' && event.message !== 'stopped') setError(event.message)
      }, stop.current.signal)
    } catch (failure) {
      if ((failure as Error).name !== 'AbortError') setError((failure as Error).message)
    } finally {
      setPending(undefined)
      setStatus(undefined)
      await queryClient.invalidateQueries({ queryKey: ['board-messages', boardId] })
      await queryClient.invalidateQueries({ queryKey: ['board', boardId] })
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
      void queryClient.invalidateQueries({ queryKey: ['board-home'] })
    }
  }, [boardId, queryClient])

  useEffect(() => () => stop.current?.abort(), [])
  useEffect(() => {
    if (!first || sentFirst.current || !enabled || !messages.data) return
    sentFirst.current = true
    onFirstSent?.()
    if (messages.data.length === 0) void send(first)
  }, [first, enabled, messages.data, send, onFirstSent])
  useEffect(() => { end.current?.scrollIntoView({ block: 'end' }) }, [messages.data?.length, pending])

  const lines: BoardMessage[] = [...(messages.data ?? []), ...(pending ? [{ role: 'user' as const, text: pending, atMs: Date.now() }] : [])]
  return (
    <aside aria-label="Board chat" className="flex min-h-0 flex-col gap-3 rounded-xl border bg-card/50 p-3 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-2rem)]">
      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto" data-testid="board-messages">
        {lines.length === 0 && (
          <p className="text-sm text-muted-foreground">
            {enabled ? 'Say what this board should show — and later, how it should look: bigger numbers, what goes on top, which colour.' : builder.data?.reason ?? ''}
          </p>
        )}
        {lines.map((m, i) => (
          <p key={i} className={cn('whitespace-pre-wrap rounded-lg px-3 py-2 text-sm [overflow-wrap:anywhere]', m.role === 'user' ? 'ml-6 bg-muted' : 'mr-6 border')}>
            {m.text}
          </p>
        ))}
        {error && <p role="alert" className="rounded-lg border border-destructive/40 px-3 py-2 text-sm text-destructive">{error}</p>}
        <div ref={end} />
      </div>
      {enabled && empty && !pending && <Suggestions items={SUGGESTIONS} onPick={(text) => void send(text)} />}
      {enabled
        ? <PromptBox onSend={(text) => void send(text)} busy={pending !== undefined} status={status} placeholder={empty ? 'What do you want to watch?' : 'Change the board: “make the numbers bigger”, “add errors of /api/markets for a week”…'} />
        : builder.data && <p className="text-xs text-muted-foreground">{builder.data.reason}</p>}
      {pending !== undefined && <button type="button" className="self-start text-xs text-muted-foreground underline-offset-2 hover:underline" onClick={() => stop.current?.abort()}>Stop</button>}
    </aside>
  )
}
