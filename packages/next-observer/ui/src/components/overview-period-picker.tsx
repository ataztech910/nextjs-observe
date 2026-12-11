import { CalendarDays } from 'lucide-react'
import { useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { calendarPeriod, dateInputValue, OVERVIEW_WINDOWS, type FixedPeriod, type OverviewWindow } from '@/lib/overview-period'

export function OverviewPeriodPicker({ window, period, onWindow, onPeriod }: {
  window: OverviewWindow
  period?: FixedPeriod
  onWindow: (window: OverviewWindow) => void
  onPeriod: (period: FixedPeriod) => void
}) {
  const [open, setOpen] = useState(false)
  const [start, setStart] = useState('')
  const [end, setEnd] = useState('')
  const [error, setError] = useState('')
  const first = period ? dateInputValue(period.fromMs) : undefined
  const last = period ? dateInputValue(period.toMs - 1) : undefined
  const label = first && last && first !== last ? `${first} – ${last}` : first

  function toggle() {
    setOpen(!open)
    setStart(first ?? dateInputValue(Date.now()))
    setEnd(first !== last ? last ?? '' : '')
    setError('')
  }

  function apply(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = calendarPeriod(start, end || start)
    if (!next) {
      setError('Choose a start date and an end date on or after it, up to five years.')
      return
    }
    onPeriod(next)
    setOpen(false)
  }

  return <div className="space-y-3">
    <div role="group" aria-label="Time window" className="flex flex-wrap gap-1">
      {(Object.keys(OVERVIEW_WINDOWS) as OverviewWindow[]).map((key) => (
        <Button key={key} type="button" size="sm" variant={!period && key === window ? 'secondary' : 'outline'}
          aria-pressed={!period && key === window}
          onClick={() => { setOpen(false); onWindow(key) }}>{key}</Button>
      ))}
      <Button type="button" size="sm" variant={period ? 'secondary' : 'outline'} aria-expanded={open} aria-controls="overview-date-range" onClick={toggle}>
        <CalendarDays aria-hidden /> Dates
      </Button>
      {!open && label && <span className="self-center px-2 text-sm text-muted-foreground" aria-label="Selected dates">{label}</span>}
    </div>

    {open && <form id="overview-date-range" aria-label="Date range" className="flex flex-wrap items-end gap-3" onSubmit={apply}>
      <label className="grid gap-1 text-xs text-muted-foreground">Start date
        <input className="h-8 rounded-md border bg-card px-2 text-sm text-foreground" type="date" min="1970-01-01"
          value={start} onChange={(event) => setStart(event.target.value)} required />
      </label>
      <label className="grid gap-1 text-xs text-muted-foreground">End date (optional)
        <input className="h-8 rounded-md border bg-card px-2 text-sm text-foreground" type="date" min={start || '1970-01-01'}
          value={end} onChange={(event) => setEnd(event.target.value)} />
      </label>
      <Button type="submit" size="sm">Apply dates</Button>
      {error && <p role="alert" className="w-full text-sm text-destructive">{error}</p>}
    </form>}
  </div>
}
