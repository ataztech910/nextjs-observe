import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { api } from '@/api'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export function BoardsPage() {
  const boards = useQuery({ queryKey: ['boards'], queryFn: api.boards })
  const queryClient = useQueryClient()
  const navigate = useNavigate()
  const [title, setTitle] = useState('')
  const create = useMutation({
    mutationFn: (name: string) => api.createBoard(name),
    onSuccess: async (board) => {
      await queryClient.invalidateQueries({ queryKey: ['boards'] })
      await navigate({ to: '/boards/$boardId', params: { boardId: board.id } })
    },
  })

  function submit(event: FormEvent) {
    event.preventDefault()
    if (title.trim()) create.mutate(title.trim())
  }

  return (
    <div className="space-y-5">
      <PageHeader title="Boards" count={boards.data?.length} subtitle="Live pages of blocks you put together — from the chat or by hand." />
      <form className="flex max-w-xl flex-wrap gap-2" onSubmit={submit}>
        <Input aria-label="New board title" placeholder="New board, e.g. Market health" value={title} maxLength={200} onChange={(event) => setTitle(event.target.value)} className="min-w-48 flex-1" />
        <Button type="submit" disabled={!title.trim() || create.isPending}>Create board</Button>
      </form>
      {create.error && <p role="alert" className="text-sm text-destructive">{create.error.message}</p>}
      {boards.error && <p role="alert" className="text-sm text-destructive">{boards.error.message}</p>}
      {boards.data?.length === 0 && (
        <Card className="max-w-xl gap-1 px-4 py-4">
          <h2 className="font-medium">No boards yet</h2>
          <p className="text-sm text-muted-foreground">Create one above, or open <Link to="/chat" className="underline underline-offset-4">Chat</Link> and use <span className="font-medium">Pin to board</span> under any card an investigation finds: it becomes a block that keeps updating.</p>
        </Card>
      )}
      <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {boards.data?.map((board) => (
          <li key={board.id}>
            <Link to="/boards/$boardId" params={{ boardId: board.id }} className="block rounded-xl border bg-card px-4 py-3 hover:bg-accent" data-testid="board-link">
              <span className="block truncate font-medium">{board.title}</span>
              {board.description && <span className="block truncate text-sm text-muted-foreground">{board.description}</span>}
              <span className="mt-1 block font-mono text-xs text-muted-foreground">{board.blocks} block{board.blocks === 1 ? '' : 's'} · changed {new Date(board.updatedAt).toLocaleString()}</span>
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
