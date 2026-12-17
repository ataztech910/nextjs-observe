import { useMutation, useQuery } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { api } from '@/api'
import { PromptBox, Suggestions } from '@/components/conversation/prompt-box'
import { SUGGESTIONS, titleFrom } from '@/lib/boards'

/** Start with what you want to watch: the board is made from the sentence, then refined in its own chat. */
export function BoardsPage() {
  const boards = useQuery({ queryKey: ['boards'], queryFn: api.boards })
  const builder = useQuery({ queryKey: ['board-builder'], queryFn: api.boardBuilder, staleTime: Infinity })
  const navigate = useNavigate()
  const start = useMutation({
    mutationFn: (prompt: string) => api.createBoard(titleFrom(prompt)),
    onSuccess: (board, prompt) => navigate({ to: '/boards/$boardId', params: { boardId: board.id }, search: { ask: prompt } }),
  })
  const enabled = builder.data?.enabled === true

  return (
    <div className="space-y-10">
      <section className="mx-auto max-w-2xl space-y-4 pt-6 text-center">
        <h1 className="text-3xl font-semibold tracking-tight">What do you want to watch?</h1>
        <p className="text-sm text-muted-foreground">Say it in a sentence. A live board is put together from your traces, checks and services — then change it by saying what to change.</p>
        <div className="text-left">
          <PromptBox large autoFocus busy={start.isPending} onSend={(text) => start.mutate(text)}
            placeholder="e.g. checkout latency and its errors, the checks, and what changed with the last deploy"
            status={start.error ? <span className="text-destructive">{start.error.message}</span> : !enabled && builder.data ? builder.data.reason : undefined} />
        </div>
        <div className="flex justify-center"><Suggestions items={SUGGESTIONS} disabled={start.isPending} onPick={(text) => start.mutate(text)} /></div>
      </section>

      {boards.error && <p role="alert" className="text-sm text-destructive">{boards.error.message}</p>}
      {(boards.data?.length ?? 0) > 0 && (
        <section className="space-y-3">
          <h2 className="text-sm font-medium text-muted-foreground">Your boards</h2>
          <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {boards.data!.map((board) => (
              <li key={board.id}>
                <Link to="/boards/$boardId" params={{ boardId: board.id }} className="block rounded-xl border bg-card px-4 py-3 hover:bg-accent" data-testid="board-link">
                  <span className="block truncate font-medium">{board.title}</span>
                  <span className="mt-1 block font-mono text-xs text-muted-foreground">{board.blocks} block{board.blocks === 1 ? '' : 's'} · changed {new Date(board.updatedAt).toLocaleString()}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  )
}
