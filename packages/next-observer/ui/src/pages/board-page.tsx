import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { api, type Board, type NewBlock } from '@/api'
import { BlockView } from '@/components/boards/block-view'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { noteBlock, operationBlock, PRESETS, ROW_HEIGHT } from '@/lib/boards'

const SCALES = ['S', 'M', 'L', 'XL'] as const

export function BoardPage({ boardId }: { boardId: string }) {
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const board = useQuery({ queryKey: ['board', boardId], queryFn: () => api.board(boardId) })
  const [adding, setAdding] = useState(false)
  const change = useMutation({
    mutationFn: (input: Record<string, unknown>) => api.changeBoard(boardId, board.data!.version, input),
    onSuccess: ({ board: next }) => {
      queryClient.setQueryData(['board', boardId], next)
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
    },
    // Changed elsewhere in the meantime (another tab, a pin from the chat): show the latest instead of overwriting it.
    onError: () => void queryClient.invalidateQueries({ queryKey: ['board', boardId] }),
  })
  const remove = useMutation({
    mutationFn: () => api.deleteBoard(boardId),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] })
      await navigate({ to: '/boards' })
    },
  })

  if (board.isLoading) return <p role="status" className="text-sm text-muted-foreground">Loading board…</p>
  if (board.error || !board.data) {
    return <div className="space-y-2"><p role="alert" className="text-sm text-destructive">{board.error?.message ?? 'Board not found'}</p><Link to="/boards" className="text-sm underline">All boards</Link></div>
  }
  const data = board.data
  const add = (block: NewBlock) => change.mutate({ action: 'add', blocks: [block] }, { onSuccess: () => setAdding(false) })

  return (
    <div className="space-y-4" data-density={data.theme.density}>
      <PageHeader title={data.title} count={data.blocks.length} subtitle={data.description ?? 'Every block keeps its question and asks it again on its own.'}>
        <label className="flex items-center gap-1.5 text-xs text-muted-foreground">
          Size
          <select aria-label="Board size" className="h-8 rounded-md border bg-card px-2 text-sm text-card-foreground" value={data.theme.scale}
            onChange={(event) => change.mutate({ action: 'theme', theme: { scale: event.target.value } })}>
            {SCALES.map((s) => <option key={s}>{s}</option>)}
          </select>
        </label>
        <Button variant="outline" onClick={() => setAdding(!adding)} aria-expanded={adding}>Add block</Button>
        <Button variant="ghost" onClick={() => { if (window.confirm(`Delete the board "${data.title}"?`)) remove.mutate() }}>Delete board</Button>
      </PageHeader>
      {change.error && <p role="alert" className="text-sm text-destructive">{change.error.message}</p>}
      {adding && <AddBlock onAdd={add} pending={change.isPending} />}
      {data.blocks.length === 0 && !adding && (
        <Card className="max-w-xl gap-1 px-4 py-4">
          <h2 className="font-medium">An empty board</h2>
          <p className="text-sm text-muted-foreground">Use <span className="font-medium">Add block</span>, or <span className="font-medium">Pin to board</span> under a card in <Link to="/chat" className="underline underline-offset-4">Chat</Link>.</p>
        </Card>
      )}
      <Grid board={data} onRemove={(id) => change.mutate({ action: 'remove', ids: [id] })} />
    </div>
  )
}

function Grid({ board, onRemove }: { board: Board; onRemove: (id: string) => void }) {
  // Phones get one column in the order of the spec; from md up, every block sits where its layout says.
  return (
    <div className="grid grid-cols-1 gap-3 md:grid-cols-12" style={{ gridAutoRows: `minmax(${ROW_HEIGHT[board.theme.density]}, auto)` }} data-testid="board-grid">
      {[...board.blocks].sort((a, b) => a.layout.y - b.layout.y || a.layout.x - b.layout.x).map((block) => (
        <BlockView key={block.id} board={board} block={block} onRemove={() => onRemove(block.id)} />
      ))}
    </div>
  )
}

function AddBlock({ onAdd, pending }: { onAdd: (block: NewBlock) => void; pending: boolean }) {
  const [operation, setOperation] = useState('')
  const [metric, setMetric] = useState<'p95' | 'errorRate' | 'count'>('p95')
  const [note, setNote] = useState('')
  const submit = (make: () => NewBlock | undefined) => (event: FormEvent) => {
    event.preventDefault()
    const block = make()
    if (block) onAdd(block)
  }
  return (
    <Card className="gap-3 px-4 py-4" data-testid="add-block">
      <div className="flex flex-wrap gap-2">
        {PRESETS.map(({ label, block }) => <Button key={label} variant="outline" size="sm" disabled={pending} onClick={() => onAdd(block)}>{label}</Button>)}
      </div>
      <form className="flex flex-wrap items-center gap-2" onSubmit={submit(() => (operation.trim() ? operationBlock(operation.trim(), metric) : undefined))}>
        <Input aria-label="Operation" placeholder="One operation, e.g. GET /api/markets" value={operation} onChange={(event) => setOperation(event.target.value)} className="min-w-56 flex-1" />
        <select aria-label="Number" className="h-8 rounded-md border bg-card px-2 text-sm" value={metric} onChange={(event) => setMetric(event.target.value as typeof metric)}>
          <option value="p95">p95 · last hour</option><option value="errorRate">error rate · last hour</option><option value="count">calls · last hour</option>
        </select>
        <Button type="submit" size="sm" disabled={pending || !operation.trim()}>Add number</Button>
      </form>
      <form className="flex flex-wrap items-center gap-2" onSubmit={submit(() => (note.trim() ? noteBlock(note.trim()) : undefined))}>
        <Input aria-label="Note" placeholder="A note for the board" value={note} maxLength={2000} onChange={(event) => setNote(event.target.value)} className="min-w-56 flex-1" />
        <Button type="submit" size="sm" disabled={pending || !note.trim()}>Add note</Button>
      </form>
    </Card>
  )
}
