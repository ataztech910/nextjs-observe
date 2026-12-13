import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { ChevronDown } from 'lucide-react'
import { useState, type ReactNode } from 'react'
import { api, type Board, type HomeMode } from '@/api'
import { DashboardPage } from '@/pages/dashboard-page'
import { Grid } from '@/pages/board-page'
import { cn } from '@/lib/utils'

const homeRoute = getRouteApi('/')

export const HOME_LAYOUTS: { mode: HomeMode; label: string }[] = [
  { mode: 'tabs', label: 'As tabs' },
  { mode: 'stack', label: 'One after the other' },
  { mode: 'overview-collapsed', label: 'Overview collapsed' },
  { mode: 'board-collapsed', label: 'Board collapsed' },
]

/**
 * The Overview tab: the standard overview, and the board someone added to it ("Add to Overview") — as two tabs, or one
 * after the other with either of them collapsed. Without a board, the standard overview alone.
 */
export function HomePage() {
  const home = useQuery({ queryKey: ['board-home'], queryFn: api.homeBoard })
  if (home.isLoading) return null
  const board = home.data?.board
  if (!board) return <DashboardPage />
  return <OverviewWithBoard board={board} mode={home.data?.mode ?? 'stack'} />
}

function OverviewWithBoard({ board, mode }: { board: Board; mode: HomeMode }) {
  const { view = 'overview' } = homeRoute.useSearch()
  const navigate = useNavigate({ from: '/' })
  const queryClient = useQueryClient()
  const save = useMutation({
    mutationFn: (next: { mode?: HomeMode; off?: true }) => api.setHomeBoard(next.off ? null : board.id, next.mode),
    onSuccess: (answer) => queryClient.setQueryData(['board-home'], answer),
  })
  const settings = (
    <div className="flex flex-wrap items-center gap-x-4 gap-y-2 text-xs text-muted-foreground" data-testid="overview-layout">
      <label className="flex items-center gap-1.5">
        Layout
        <select aria-label="How the board sits on Overview" value={mode} disabled={save.isPending}
          onChange={(event) => save.mutate({ mode: event.target.value as HomeMode })}
          className="h-7 rounded-md border bg-card px-1.5 text-xs text-card-foreground">
          {HOME_LAYOUTS.map((l) => <option key={l.mode} value={l.mode}>{l.label}</option>)}
        </select>
      </label>
      <Link to="/boards/$boardId" params={{ boardId: board.id }} className="hover:text-foreground">Edit board</Link>
      <button type="button" className="hover:text-foreground" disabled={save.isPending} onClick={() => save.mutate({ off: true })}>Remove from Overview</button>
    </div>
  )
  const boardBody = board.blocks.length === 0
    ? <p className="rounded-xl border border-dashed px-4 py-10 text-center text-sm text-muted-foreground">This board is empty. <Link to="/boards/$boardId" params={{ boardId: board.id }} className="underline">Open it</Link> and say what it should show.</p>
    : <Grid board={board} />

  if (mode === 'tabs') {
    const tab = (key: 'overview' | 'board', label: string) => (
      <button type="button" role="tab" aria-selected={view === key} onClick={() => void navigate({ search: (prev) => ({ ...prev, view: key === 'overview' ? undefined : key }) })}
        className={cn('-mb-px max-w-64 truncate border-b-2 px-3 py-2 text-sm', view === key ? 'border-signal text-foreground' : 'border-transparent text-muted-foreground hover:text-foreground')}
        title={label}>
        {label}
      </button>
    )
    return (
      <div className="space-y-4">
        <div className="flex flex-wrap items-end justify-between gap-3 border-b">
          <div role="tablist" aria-label="Overview" className="flex">{tab('overview', 'Overview')}{tab('board', board.title)}</div>
          <div className="pb-2">{settings}</div>
        </div>
        {view === 'board' ? <div data-testid="home-board">{boardBody}</div> : <DashboardPage />}
      </div>
    )
  }
  // One after the other; the mode says which part starts collapsed, a click on its header opens it.
  return (
    <div className="space-y-4" key={mode}>
      <div className="flex justify-end">{settings}</div>
      <Section title="Overview" open={mode !== 'overview-collapsed'}><DashboardPage /></Section>
      <Section title={board.title} open={mode !== 'board-collapsed'} testId="home-board">{boardBody}</Section>
    </div>
  )
}

function Section({ title, open: initially, children, testId }: { title: string; open: boolean; children: ReactNode; testId?: string }) {
  const [open, setOpen] = useState(initially)
  return (
    <section className="space-y-3" data-testid={testId} data-open={open}>
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)}
        className="flex w-full items-center gap-2 border-b pb-2 text-left text-sm font-medium text-muted-foreground hover:text-foreground">
        <ChevronDown aria-hidden className={cn('size-4 transition-transform', !open && '-rotate-90')} />
        <span className="min-w-0 truncate" title={title}>{title}</span>
      </button>
      {open && children}
    </section>
  )
}
