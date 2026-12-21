import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { Target } from 'lucide-react'
import { useState } from 'react'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import type { SessionGoalSource } from '../../../../src/boards/session-goal'

const NEW_BOARD = ''

export function SessionToBoard({ source }: { source: SessionGoalSource }) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState(NEW_BOARD)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const boards = useQuery({ queryKey: ['boards'], queryFn: api.boards, enabled: open })
  const builder = useQuery({ queryKey: ['board-builder'], queryFn: api.boardBuilder, enabled: open, staleTime: Infinity })

  function openBoard(boardId: string) {
    return navigate({
      to: '/boards/$boardId', params: { boardId },
      search: { goalApp: source.app, goalSession: source.session, goalCheckpoint: source.checkpoint },
    })
  }

  const create = useMutation({
    mutationFn: () => api.createBoard(`Goals · ${source.app}`),
    onSuccess: async (board) => {
      queryClient.setQueryData(['board', board.id], board)
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
      await openBoard(board.id)
    },
  })

  if (!open) {
    return <Button type="button" variant="outline" size="sm" onClick={() => setOpen(true)}>
      <Target aria-hidden /> {source.checkpoint ? 'Use this event for a goal' : 'Create goal on a board'}
    </Button>
  }

  return (
    <div className="space-y-1">
      <div className="flex flex-wrap items-center gap-2">
        <select aria-label="Board for the goal" className="h-8 max-w-56 rounded-md border bg-card px-2 text-sm"
          value={target} onChange={(event) => setTarget(event.target.value)} disabled={create.isPending}>
          <option value={NEW_BOARD}>New board</option>
          {boards.data?.map(({ id, title }) => <option key={id} value={id}>{title}</option>)}
        </select>
        <Button type="button" size="sm" disabled={create.isPending || !builder.data?.enabled}
          onClick={() => target ? void openBoard(target) : create.mutate()}>Open board chat</Button>
        <Button type="button" variant="ghost" size="sm" disabled={create.isPending} onClick={() => setOpen(false)}>Cancel</Button>
      </div>
      {(create.error || boards.error || builder.error) && <p role="alert" className="text-xs text-destructive">
        {(create.error ?? boards.error ?? builder.error)?.message}
      </p>}
      {builder.data && !builder.data.enabled && <p className="text-xs text-muted-foreground">{builder.data.reason}</p>}
    </div>
  )
}
