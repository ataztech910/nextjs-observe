import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { House } from 'lucide-react'
import { useCallback } from 'react'
import { api, type Board } from '@/api'
import { BlockView } from '@/components/boards/block-view'
import { BoardChat } from '@/components/boards/board-chat'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { MAX_HOME_BOARDS, ROW_HEIGHT } from '@/lib/boards'

/** A board and its chat side by side, like a report in Studio: say what to change on the left, see it on the right. */
export function BoardPage({ boardId, ask }: { boardId: string; ask?: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const board = useQuery({ queryKey: ['board', boardId], queryFn: () => api.board(boardId) })
  const change = useMutation({
    mutationFn: (input: Record<string, unknown>) => api.changeBoard(boardId, board.data!.version, input),
    onSuccess: ({ board: next }) => queryClient.setQueryData(['board', boardId], next),
    // Changed elsewhere in the meantime (the chat, another tab): show the latest instead of overwriting it.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['board', boardId] }),
  })
  const home = useQuery({ queryKey: ['board-home'], queryFn: api.homeBoards })
  const onHome = home.data?.boards.some((b) => b.id === boardId) ?? false
  // The Overview tab holds ten boards; an eleventh waits until one is taken off.
  const homeFull = !onHome && (home.data?.boards.length ?? 0) >= MAX_HOME_BOARDS
  const setHome = useMutation({
    mutationFn: () => api.changeHome(onHome ? { remove: boardId } : { add: boardId }),
    onSuccess: (answer) => queryClient.setQueryData(['board-home'], answer),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteBoard(boardId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] })
      await navigate({ to: '/boards' })
    },
  })
  const [confirmDialog, confirm] = useConfirm()
  // The first request lives in the address only until it is sent: a reload must not send it again.
  const firstSent = useCallback(() => void navigate({ to: '/boards/$boardId', params: { boardId }, search: {}, replace: true }), [navigate, boardId])

  if (board.isLoading) return <p role="status" className="text-sm text-muted-foreground">Loading board…</p>
  if (board.error || !board.data) {
    return <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{board.error?.message ?? 'Board not found'}</p><Link to="/boards" className="text-sm underline">All boards</Link></div>
  }
  const data = board.data

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[22rem_minmax(0,1fr)]">
      <BoardChat boardId={boardId} empty={data.blocks.length === 0} first={ask} onFirstSent={firstSent} />
      <div className="min-w-0 space-y-3">
        <header className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <h1 className="truncate text-2xl font-semibold tracking-tight">{data.title}</h1>
            {data.description && <p className="truncate text-sm text-muted-foreground">{data.description}</p>}
          </div>
          <Button variant={onHome ? 'secondary' : 'outline'} size="sm" disabled={setHome.isPending || home.isLoading || homeFull} onClick={() => setHome.mutate()}
            title={onHome ? 'This board is on the Overview tab, next to the standard overview. Click to take it off.' : homeFull ? `The Overview tab already holds ${MAX_HOME_BOARDS} boards: take one off there first` : 'Show this board on the Overview tab, next to the standard overview and the boards already there'}>
            <House aria-hidden /> {onHome ? 'On Overview' : 'Add to Overview'}
          </Button>
          <Link to="/boards" className="text-sm text-muted-foreground hover:text-foreground">All boards</Link>
          <Button variant="ghost" size="sm" onClick={async () => {
            if (await confirm({ title: `Delete the board “${data.title}”?`, body: 'Its blocks and its chat go with it. This cannot be undone.', action: 'Delete board' })) remove.mutate()
          }}>Delete</Button>
        </header>
        {change.error && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
        {data.blocks.length === 0
          ? <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">The board is empty. Say in the chat what it should show.</p>
          : <Grid board={data} onRemove={async (id) => {
            const block = data.blocks.find((b) => b.id === id)
            if (await confirm({ title: `Remove “${block?.title ?? 'this block'}”?`, body: 'The block leaves the board. Ask in the chat to add it again.', action: 'Remove block' })) change.mutate({ action: 'remove', ids: [id] })
          }} />}
        {confirmDialog}
      </div>
    </div>
  )
}

export function Grid({ board, onRemove }: { board: Board; onRemove?: (id: string) => void }) {
  // Phones get one column in the order of the spec; from md up, every block sits where its layout says.
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-12" style={{ gridAutoRows: `minmax(${ROW_HEIGHT[board.theme.density]}, auto)` }} data-testid="board-grid">
      {[...board.blocks].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x).map((block) => (
        <BlockView key={block.id} board={board} block={block} onRemove={onRemove && (() => onRemove(block.id))} />
      ))}
    </div>
  )
}
