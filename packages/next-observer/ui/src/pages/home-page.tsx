import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api, type Board, type HomeMode } from '@/api'
import { DashboardPage } from '@/pages/dashboard-page'
import { Grid } from '@/components/boards/board-grid'
import { cn } from '@/lib/utils'

const homeRoute = getRouteApi('/')

export const HOME_LAYOUTS: { mode: HomeMode; label: string }[] = [
  { mode: 'tabs', label: 'As tabs' },
  { mode: 'stack', label: 'One after the other' },
  { mode: 'overview-collapsed', label: 'Overview collapsed' },
  { mode: 'board-collapsed', label: 'Boards collapsed' },
]

/**
 * The Overview tab: the standard overview, and the boards someone added to it ("Add to Overview", up to ten) — as
 * tabs, or one after the other with the overview or the boards collapsed. Without boards, the standard overview alone.
 */
export function HomePage() {
  const home = useQuery({ queryKey: ['board-home'], queryFn: api.homeBoards })
  if (home.isLoading) return null
  const boards = home.data?.boards ?? []
  if (boards.length === 0) return <DashboardPage />
  return <OverviewWithBoards boards={boards} mode={home.data?.mode ?? 'stack'} />
}

function OverviewWithBoards({ boards, mode }: { boards: Board[]; mode: HomeMode }) {
  const { view } = homeRoute.useSearch()
  const navigate = useNavigate({ from: '/' })
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: api.changeHome,
    onSuccess: (answer) => queryClient.setQueryData(['board-home'], answer),
  })
  const layout = (
    <label className="flex items-center gap-1.5 text-xs text-muted-foreground" data-testid="overview-layout">
      Layout
      <select aria-label="How the boards sit on Overview" value={mode} disabled={save.isPending}
        onChange={(event) => save.mutate({ mode: event.target.value as HomeMode })}
        className="h-7 rounded-md border bg-card px-1.5 text-xs text-card-foreground">
        {HOME_LAYOUTS.map((l) => <option key={l.mode} value={l.mode}>{l.label}</option>)}
      </select>
    </label>
  )
  const actions = (board: Board) => (
    <span className="flex shrink-0 items-center gap-3 text-xs font-normal text-muted-foreground">
      <Link to="/boards/$boardId" params={{ boardId: board.id }} className="hover:text-foreground">Edit board</Link>
      <button type="button" className="cursor-pointer hover:text-foreground" disabled={save.isPending} onClick={() => save.mutate({ remove: board.id })}>Remove from Overview</button>
    </span>
  )

  if (mode === 'tabs') {
    const open = boards.find((b) => b.id === view)
    const tab = (id: string | undefined, label: string) => (
      <button key={id ?? 'overview'} type="button" role="tab" aria-selected={open?.id === id}
        onClick={() => void navigate({ search: (prev) => ({ ...prev, view: id }) })}
        className={cn('-mb-px max-w-56 shrink-0 cursor-pointer truncate border-b-2 px-3 py-2 text-sm', open?.id === id ? 'border-signal text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
        title={label}>
        {label}
      </button>
    )
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b">
          <div role="tablist" aria-label="Overview" className="flex min-w-0 overflow-x-auto">{tab(undefined, 'Overview')}{boards.map((b) => tab(b.id, b.title))}</div>
          <div className="flex items-center gap-4 pb-2">{open && actions(open)}{layout}</div>
        </div>
        {open ? <div data-testid="home-board"><BoardBody board={open} /></div> : <DashboardPage />}
      </div>
    )
  }
  // One after the other; the mode says what starts collapsed, a click on a header opens it.
  return (
    <div className="space-y-4" key={mode}>
      <div className="flex justify-end">{layout}</div>
      <Section title="Overview" open={mode !== 'overview-collapsed'}><DashboardPage /></Section>
      {boards.map((board) => (
        <Section key={board.id} title={board.title} open={mode !== 'board-collapsed'} testId="home-board" actions={actions(board)}>
          <BoardBody board={board} />
        </Section>
      ))}
    </div>
  )
}

function BoardBody({ board }: { board: Board }) {
  return board.blocks.length === 0
    ? <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">This board is empty. <Link to="/boards/$boardId" params={{ boardId: board.id }} className="underline">Open it</Link> and say what it should show.</p>
    : <Grid board={board} />
}

function Section({ title, open: initially, children, testId, actions }: { title: string; open: boolean; children: ReactNode; testId?: string; actions?: ReactNode }) {
  const [open, setOpen] = useState(initially)
  return (
    <section className="space-y-3" data-testid={testId} data-open={open}>
      <div className="flex items-center gap-3 border-b pb-2">
        <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
          className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left text-sm font-medium text-muted-foreground hover:text-foreground">
          <ChevronDown aria-hidden className={cn('size-4 shrink-0 transition-transform', !open && '-rotate-90')} />
          <span className="min-w-0 truncate" title={title}>{title}</span>
        </button>
        {actions}
      </div>
      {open && children}
    </section>
  )
}
