import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { Pin } from 'lucide-react'
import { useState } from 'react'
import { api, type EvidenceCard } from '@/api'
import { Button } from '@/components/ui/button'

const NEW = '__new__'
// Pins made in this tab, by card: the chat redraws its cards as an investigation goes on, and a card pinned a moment
// ago must still say so.
const pinned = new Map<string, { id: string; title: string }>()

/** Under a chat card: pins it to a board as a block that keeps asking the same question. */
export function PinToBoard({ card }: { card: EvidenceCard }) {
  const [open, setOpen] = useState(false)
  const [target, setTarget] = useState(NEW)
  const queryClient = useQueryClient()
  const key = JSON.stringify(card)
  const [done, setDone] = useState(() => pinned.get(key))
  const boards = useQuery({ queryKey: ['boards'], queryFn: api.boards, enabled: open })
  const pin = useMutation({
    mutationFn: () => api.pin(card, target === NEW ? { title: 'Pinned from chat' } : { boardId: target }),
    onSuccess: ({ board }) => {
      pinned.set(key, { id: board.id, title: board.title })
      setDone({ id: board.id, title: board.title })
      queryClient.setQueryData(['board', board.id], board)
      void queryClient.invalidateQueries({ queryKey: ['boards'] })
    },
  })

  if (done) {
    return (
      <p className="text-xs text-muted-foreground" data-testid="pinned">
        Pinned to <Link to="/boards/$boardId" params={{ boardId: done.id }} className="text-signal underline-offset-2 hover:underline">{done.title}</Link>
      </p>
    )
  }
  if (!open) {
    return (
      <Button variant="ghost" size="xs" className="text-muted-foreground" onClick={() => setOpen(true)}>
        <Pin aria-hidden /> Pin to board
      </Button>
    )
  }
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <select aria-label="Board to pin to" className="h-6 max-w-48 rounded-md border bg-card px-1.5 text-xs" value={target} onChange={(event) => setTarget(event.target.value)}>
        <option value={NEW}>New board</option>
        {boards.data?.map((b) => <option key={b.id} value={b.id}>{b.title}</option>)}
      </select>
      <Button size="xs" disabled={pin.isPending} onClick={() => pin.mutate()}>Pin</Button>
      <Button variant="ghost" size="xs" onClick={() => setOpen(false)}>Cancel</Button>
      {pin.error && <span role="alert" className="text-destructive">{pin.error.message}</span>}
    </div>
  )
}
