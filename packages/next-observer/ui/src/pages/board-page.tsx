import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { House, LayoutGrid } from 'lucide-react'
import { useCallback, useState } from 'react'
import { api, type Board, type BoardSummary, type HomeBoards } from '@/api'
import { BoardLayoutEditor } from '@/components/boards/board-layout-editor'
import { Grid } from '@/components/boards/board-grid'
import { BoardTitle } from '@/components/boards/board-title'
import { BoardChat } from '@/components/boards/board-chat'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import type { SessionGoalSource } from '../../../src/boards/session-goal'
import { MAX_HOME_BOARDS } from '@/lib/boards'

/** A board and its chat side by side, like a report in Studio: say what to change on the left, see it on the right. */
export function BoardPage({ boardId, ask, goalSource }: { boardId: string; ask?: string; goalSource?: SessionGoalSource }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const board = useQuery({ queryKey: ['board', boardId], queryFn: () => api.board(boardId) })
  const [editing, setEditing] = useState(false)
  const change = useMutation({
    mutationFn: ({ version, action }: { version: number; action: Record<string, unknown> }) => api.changeBoard(boardId, version, action),
    onSuccess: ({ board: next }, { action }) => {
      queryClient.setQueryData<Board>(['board', boardId], (current) =>
        current && current.version > next.version ? current : next)
      if (action.action !== 'rename') return
      queryClient.setQueryData<BoardSummary[]>(['boards'], (boards) =>
        boards?.map((summary) => summary.id === next.id ? { ...summary, title: next.title, updatedAt: next.updatedAt } : summary))
      queryClient.setQueryData<HomeBoards>(['board-home'], (home) => home && {
        ...home,
        boards: home.boards.map((current) => current.id === next.id && current.version <= next.version ? next : current),
      })
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
      void queryClient.invalidateQueries({ queryKey: ['board-home'] })
    },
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
      <BoardChat key={boardId} boardId={boardId} empty={data.blocks.length === 0} first={ask} goalSource={goalSource} onFirstSent={firstSent} />
      <div className="min-w-0 space-y-3">
        <header className="flex flex-wrap items-end gap-3">
          <div className="min-w-0 flex-1">
            <BoardTitle key={boardId} title={data.title} saving={change.isPending}
              onRename={async (title) => { await change.mutateAsync({ version: data.version, action: { action: 'rename', title } }) }} />
            {data.description && <p className="truncate text-sm text-muted-foreground">{data.description}</p>}
          </div>
          <Button variant={onHome ? 'secondary' : 'outline'} size="sm" disabled={setHome.isPending || home.isLoading || homeFull} onClick={() => setHome.mutate()}
            title={onHome ? 'This board is on the Overview tab, next to the standard overview. Click to take it off.' : homeFull ? `The Overview tab already holds ${MAX_HOME_BOARDS} boards: take one off there first` : 'Show this board on the Overview tab, next to the standard overview and the boards already there'}>
            <House aria-hidden /> {onHome ? 'On Overview' : 'Add to Overview'}
          </Button>
          {data.blocks.length > 0 && (
            <Button className="hidden md:inline-flex" variant={editing ? 'secondary' : 'outline'} size="sm"
              aria-pressed={editing} disabled={change.isPending} onClick={() => setEditing(!editing)}>
              <LayoutGrid aria-hidden /> {editing ? 'Done' : 'Edit layout'}
            </Button>
          )}
          <Link to="/boards" className="text-sm text-muted-foreground hover:text-foreground">All boards</Link>
          <Button variant="ghost" size="sm" onClick={async () => {
            if (await confirm({ title: `Delete the board “${data.title}”?`, body: 'Its blocks and its chat go with it. This cannot be undone.', action: 'Delete board' })) remove.mutate()
          }}>Delete</Button>
        </header>
        {change.isPending && <p role="status" className="sr-only">Saving board…</p>}
        {change.error && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
        {data.blocks.length === 0
          ? <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">The board is empty. Say in the chat what it should show.</p>
          : editing ? <BoardLayoutEditor key={boardId} board={data} saving={change.isPending}
            onSave={async (positions, version) => { await change.mutateAsync({ version, action: { action: 'set_layout', positions } }) }} />
          : <Grid board={data} onRemove={async (id) => {
            const block = data.blocks.find((b) => b.id === id)
            if (await confirm({ title: `Remove “${block?.title ?? 'this block'}”?`, body: 'The block leaves the board. Ask in the chat to add it again.', action: 'Remove block' })) change.mutate({ version: data.version, action: { action: 'remove', ids: [id] } })
          }} />}
        {confirmDialog}
      </div>
    </div>
  )
}
