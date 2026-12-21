import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Pencil, Plus, Trash2 } from 'lucide-react'
import { getRouteApi, Link, useNavigate } from '@tanstack/react-router'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { api, type Goal, type GoalCatalog, type GoalInput, type GoalResult } from '@/api'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { useConfirm } from '@/components/ui/confirm'
import { Input } from '@/components/ui/input'
import { blankCondition, conversionChange, goalWords, KIND_LABEL, percent, PERIODS, type PeriodKey } from '@/lib/goals'
import { rememberApplication, usePreferredApplication } from '@/lib/application-preference'
import { cn } from '@/lib/utils'

const goalsRoute = getRouteApi('/goals')

type Condition = Extract<GoalInput, { conditions: unknown }>['conditions'][number]
type Step = Extract<GoalInput, { kind: 'steps' }>['steps'][number]

/** Goals and conversions, the way Yandex Metrica reports them — over the sessions Semantic records. */
export function GoalsPage() {
  const apps = useQuery({ queryKey: ['analytics-apps'], queryFn: api.analyticsApps })
  const preferred = usePreferredApplication()
  const { app: linkedApp, period = '7d' } = goalsRoute.useSearch()
  const choices = apps.data ?? []
  const app = linkedApp ?? (preferred && choices.includes(preferred) ? preferred : choices[0])
  const navigate = useNavigate({ from: '/goals' })
  const setPeriod = (next: PeriodKey) => void navigate({
    search: (previous) => ({ ...previous, period: next === '7d' ? undefined : next }),
    replace: true,
  })
  const [editor, setEditor] = useState<{ app: string; goal: Goal | 'new' }>()
  const editing = editor?.app === app ? editor?.goal : undefined

  function selectApplication(next: string) {
    setEditor(undefined)
    rememberApplication(next)
    void navigate({ search: (previous) => ({ ...previous, app: next }), replace: true })
  }
  const range = useMemo(() => {
    const toMs = Date.now()
    return { fromMs: toMs - PERIODS.find((p) => p.key === period)!.ms, toMs }
  }, [period])
  const report = useQuery({
    queryKey: ['conversions', app, period],
    queryFn: () => api.conversions(app!, range.fromMs, range.toMs),
    enabled: Boolean(app),
    refetchInterval: 60_000,
  })
  const goals = useQuery({ queryKey: ['goals', app], queryFn: () => api.goals(app!), enabled: Boolean(app) })
  const queryClient = useQueryClient()
  const [confirmDialog, confirm] = useConfirm()
  const change = useMutation({
    mutationFn: ({ id, action }: { id: string; action: 'archive' | 'delete' }) => api.changeGoal(id, action),
    onSuccess: () => invalidate(),
  })
  const invalidate = () => Promise.all([queryClient.invalidateQueries({ queryKey: ['conversions', app] }), queryClient.invalidateQueries({ queryKey: ['goals', app] })])

  if (apps.isLoading) return <p role="status" className="text-sm text-muted-foreground">Loading…</p>
  if (apps.error) return <p role="alert" className="text-sm text-destructive">{apps.error.message.includes('404') ? 'Goals count recorded sessions: start the observer with --semantic-db.' : apps.error.message}</p>

  return (
    <div className="space-y-5">
      <PageHeader title="Goals" count={report.data?.goals.length} subtitle="Conversions of recorded visits — which goals people reach, and how often.">
        {(choices.length > 1 || (linkedApp && !choices.includes(linkedApp))) && (
          <select aria-label="Application" value={app} onChange={(event) => selectApplication(event.target.value)} className="h-8 rounded-md border bg-card px-2 text-sm">
            {linkedApp && !choices.includes(linkedApp) && <option>{linkedApp}</option>}
            {choices.map((name) => <option key={name}>{name}</option>)}
          </select>
        )}
        <div className="flex rounded-md border p-0.5" role="group" aria-label="Period">
          {PERIODS.map((p) => (
            <button key={p.key} type="button" aria-pressed={period === p.key} onClick={() => setPeriod(p.key)}
              className={cn('rounded px-2.5 py-1 text-xs', period === p.key ? 'bg-secondary text-secondary-foreground' : 'text-muted-foreground hover:text-foreground')}>
              {p.label}
            </button>
          ))}
        </div>
        <Button onClick={() => app && setEditor({ app, goal: 'new' })} disabled={!app}><Plus aria-hidden /> New goal</Button>
      </PageHeader>

      {!app && <Card className="max-w-xl gap-1 px-4 py-4"><h2 className="font-medium">No recorded visits yet</h2><p className="text-sm text-muted-foreground">Goals are counted over the sessions Semantic records. Once the application sends some, create goals here.</p></Card>}
      {/* Keyed by what is edited: the form keeps its fields in state, and another goal must not inherit them. */}
      {editing && app && <GoalForm key={editing === 'new' ? 'new' : editing.id} app={app} goal={editing === 'new' ? undefined : editing} range={range} onDone={() => { setEditor(undefined); void invalidate() }} />}
      {report.error && <p role="alert" className="text-sm text-destructive">{report.error.message}</p>}
      {report.data && report.data.goals.length === 0 && !editing && (
        <Card className="max-w-xl gap-1 px-4 py-4">
          <h2 className="font-medium">No goals yet</h2>
          <p className="text-sm text-muted-foreground">A goal is what a visit should achieve: open a page, do something (an event the app records), view several pages. It counts the visits already recorded too.</p>
        </Card>
      )}
      {report.data && report.data.goals.length > 0 && (
        <div className="overflow-x-auto rounded-xl border bg-card">
          <table className="w-full min-w-[46rem] text-sm" data-testid="conversions">
            <thead>
              <tr className="border-b text-left text-xs text-muted-foreground">
                <th className="w-[32%] px-4 py-2 font-normal">Goal</th>
                <th className="px-3 py-2 text-right font-normal" title="Converted visits ÷ visits">Conversion</th>
                <th className="px-3 py-2 text-right font-normal" title="Visits with the goal reached ÷ all visits in the period">Visits</th>
                <th className="px-3 py-2 text-right font-normal" title="Every time the goal was reached">Reaches</th>
                <th className="px-3 py-2 text-right font-normal" title="Browsers that reached the goal ÷ browsers">Visitors</th>
                <th className="px-3 py-2 text-right font-normal" title="Reaches ÷ visitors who reached it">Per visitor</th>
                <th className="px-3 py-2 font-normal">By {report.data.bucketMs < 86_400_000 ? 'hour' : 'day'}</th>
                <th className="w-16" />
              </tr>
            </thead>
            <tbody>
              {report.data.goals.map((row) => {
                const goal = goals.data?.find((g) => g.id === row.goalId)
                return <GoalRow key={row.goalId} row={row} goal={goal} period={period} onEdit={() => goal && setEditor({ app: goal.app, goal })} onRemove={async () => {
                  const choice = await confirm({ title: `Archive the goal “${row.name}”?`, body: 'It stops being counted and shown here; its definition is kept. Recorded visits are not touched.', action: 'Archive goal' })
                  if (choice) change.mutate({ id: row.goalId, action: 'archive' })
                }} />
              })}
            </tbody>
          </table>
        </div>
      )}
      {confirmDialog}
    </div>
  )
}

function GoalRow({ row, goal, period, onEdit, onRemove }: { row: GoalResult; goal?: Goal; period: PeriodKey; onEdit: () => void; onRemove: () => void }) {
  const change = conversionChange(row.conversion, row.previous.conversion, row.previous.sessions)
  const peak = Math.max(1, ...row.series.map((b) => b.sessions))
  return (
    <tr className="border-b last:border-0" data-testid="goal-row">
      <td className="max-w-0 px-4 py-2.5">
        <Link to="/goals/$goalId" params={{ goalId: row.goalId }} search={{ period }} className="block max-w-full truncate font-medium hover:underline" title={`Open “${row.name}”: its trend, breakdowns and visits`}>{row.name}</Link>
        <span className="block truncate text-xs text-muted-foreground" title={goal ? goalWords(goal) : undefined}>
          {KIND_LABEL[row.kind]}{goal ? ` · ${goalWords(goal)}` : ''}{row.version > 1 ? ` · v${row.version}` : ''}
        </span>
      </td>
      <td className="px-3 py-2.5 text-right">
        <span className="font-mono text-base font-semibold tabular-nums">{percent(row.conversion)}</span>
        {change && <span className={cn('block font-mono text-xs', change.better === true && 'text-emerald-500', change.better === false && 'text-destructive', change.better === null && 'text-muted-foreground')} title="Against the period before">{change.text}</span>}
      </td>
      <td className="px-3 py-2.5 text-right font-mono tabular-nums" title={`${row.convertedSessions} of ${row.sessions} visits reached it`}>{row.convertedSessions} / {row.sessions}</td>
      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.reaches}</td>
      <td className="px-3 py-2.5 text-right font-mono tabular-nums" title={row.sessionsWithoutBrowser ? `${row.sessionsWithoutBrowser} visits had no browser id: counted in visits, not here` : undefined}>
        {row.convertedBrowsers} / {row.browsers}{row.sessionsWithoutBrowser ? '*' : ''}
      </td>
      <td className="px-3 py-2.5 text-right font-mono tabular-nums">{row.reachesPerUser ?? '—'}</td>
      <td className="px-3 py-2.5">
        <div className="flex h-8 items-end gap-px" title="Visits (grey) and converted visits (colour) per bucket">
          {row.series.map((b) => (
            <span key={b.startMs} className="relative w-1.5 rounded-sm bg-muted" style={{ height: `${Math.max(4, (b.sessions / peak) * 100)}%` }}>
              {b.convertedSessions > 0 && <span className="absolute inset-x-0 bottom-0 rounded-sm bg-signal" style={{ height: `${(b.convertedSessions / Math.max(1, b.sessions)) * 100}%` }} />}
            </span>
          ))}
        </div>
      </td>
      <td className="whitespace-nowrap px-2 py-2.5">
        <Button variant="ghost" size="icon-xs" aria-label={`Edit ${row.name}`} title="Edit the goal" onClick={onEdit}><Pencil aria-hidden /></Button>
        <Button variant="ghost" size="icon-xs" aria-label={`Remove ${row.name}`} title="Archive the goal" onClick={onRemove}><Trash2 aria-hidden /></Button>
      </td>
    </tr>
  )
}

/** A goal's definition. The pickers offer what the application really records, so names are exact. */
export function GoalForm({ app, goal, range, onDone }: { app: string; goal?: Goal; range: { fromMs: number; toMs: number }; onDone: () => void }) {
  const catalog = useQuery({ queryKey: ['goal-catalog', app, range.fromMs], queryFn: () => api.goalCatalog(app, range.fromMs - 30 * 86_400_000, range.toMs) })
  const [name, setName] = useState(goal?.name ?? '')
  const [kind, setKind] = useState<GoalInput['kind']>(goal?.kind ?? 'event')
  const [depth, setDepth] = useState(goal?.kind === 'depth' ? goal.depth : 3)
  const [conditions, setConditions] = useState<Condition[]>(goal && goal.kind !== 'depth' && goal.kind !== 'steps' ? goal.conditions : [blankCondition('event')])
  // A funnel starts with two steps: usually a page, then an action on it.
  const [steps, setSteps] = useState<Step[]>(goal?.kind === 'steps' ? goal.steps : [{ name: 'Step 1', conditions: [blankCondition('page')] }, { name: 'Step 2', conditions: [blankCondition('event')] }])
  useEffect(() => {
    // A page goal has page conditions, an event goal event ones; "any of these" keeps what there is.
    if (kind === 'page' || kind === 'event') setConditions((list) => list.map((c) => ((kind === 'page') === (c.on === 'route') ? c : blankCondition(kind))))
  }, [kind])
  const save = useMutation({
    mutationFn: () => {
      const input = (kind === 'depth' ? { app, kind, name, depth } : kind === 'steps' ? { app, kind, name, steps } : { app, kind, name, conditions }) as GoalInput
      return goal ? api.changeGoal(goal.id, 'update', input) : api.createGoal(input)
    },
    onSuccess: onDone,
  })
  const setStep = (i: number, next: Partial<Step>) => setSteps((list) => list.map((s, j) => (j === i ? { ...s, ...next } : s)))

  return (
    <Card className="gap-4 px-4 py-4" data-testid="goal-form">
      <form className="space-y-4" onSubmit={(event: FormEvent) => { event.preventDefault(); save.mutate() }}>
        <div className="flex flex-wrap gap-3">
          <label className="grid min-w-56 flex-1 gap-1 text-xs text-muted-foreground">Name
            <Input value={name} maxLength={200} required placeholder="e.g. Opened a venue" onChange={(event) => setName(event.target.value)} />
          </label>
          <label className="grid gap-1 text-xs text-muted-foreground">Reached when
            <select value={kind} onChange={(event) => setKind(event.target.value as GoalInput['kind'])} className="h-8 rounded-md border bg-card px-2 text-sm text-card-foreground">
              {Object.entries(KIND_LABEL).map(([k, label]) => <option key={k} value={k}>{label}</option>)}
            </select>
          </label>
        </div>
        {kind === 'depth' ? (
          <label className="flex items-center gap-2 text-sm">A visit views <Input type="number" min={2} max={1000} value={depth} onChange={(event) => setDepth(Number(event.target.value))} className="w-24" /> pages or more</label>
        ) : kind === 'steps' ? (
          <div className="space-y-3" data-testid="funnel-steps">
            <p className="text-xs text-muted-foreground">The steps must happen in this order in one visit; other pages and actions in between are fine.</p>
            {steps.map((step, i) => (
              <div key={i} className="space-y-2 rounded-lg border p-3">
                <div className="flex items-center gap-2">
                  <span className="font-mono text-xs text-muted-foreground">{i + 1}.</span>
                  <Input aria-label={`Step ${i + 1} name`} value={step.name} maxLength={200} onChange={(event) => setStep(i, { name: event.target.value })} className="max-w-72" />
                  {steps.length > 2 && <Button type="button" variant="ghost" size="icon-xs" aria-label={`Remove step ${i + 1}`} onClick={() => setSteps(steps.filter((_, j) => j !== i))}><Trash2 aria-hidden /></Button>}
                </div>
                <ConditionList conditions={step.conditions} kind="any" catalog={catalog.data} onChange={(next) => setStep(i, { conditions: next })} />
              </div>
            ))}
            {steps.length < 5 && <Button type="button" variant="ghost" size="sm" onClick={() => setSteps([...steps, { name: `Step ${steps.length + 1}`, conditions: [blankCondition('event')] }])}><Plus aria-hidden /> Add a step</Button>}
          </div>
        ) : (
          <ConditionList conditions={conditions} kind={kind} catalog={catalog.data} onChange={setConditions} />
        )}
        {save.error && <p role="alert" className="whitespace-pre-wrap text-sm text-destructive">{save.error.message}</p>}
        <div className="flex gap-2">
          <Button type="submit" disabled={save.isPending || !name.trim()}>{goal ? 'Save goal' : 'Create goal'}</Button>
          <Button type="button" variant="ghost" onClick={onDone}>Cancel</Button>
          <span className="self-center text-xs text-muted-foreground">Counted over the visits already recorded, too.</span>
        </div>
      </form>
    </Card>
  )
}

/** Conditions combined with OR: a goal's, or one funnel step's. */
function ConditionList({ conditions, kind, catalog, onChange }: { conditions: Condition[]; kind: GoalInput['kind']; catalog?: GoalCatalog; onChange: (next: Condition[]) => void }) {
  const set = (i: number, next: Partial<Condition>) => onChange(conditions.map((c, j) => (j === i ? ({ ...c, ...next } as Condition) : c)))
  return (
    <div className="space-y-2">
      {conditions.map((c, i) => <ConditionRow key={i} condition={c} kind={kind} catalog={catalog} onChange={(next) => set(i, next)}
        onRemove={conditions.length > 1 ? () => onChange(conditions.filter((_, j) => j !== i)) : undefined} first={i === 0} />)}
      {conditions.length < 10 && <Button type="button" variant="ghost" size="sm" onClick={() => onChange([...conditions, blankCondition(kind === 'page' ? 'page' : 'event')])}><Plus aria-hidden /> or…</Button>}
    </div>
  )
}

function ConditionRow({ condition: c, kind, catalog, onChange, onRemove, first }: {
  condition: Condition; kind: GoalInput['kind']; catalog?: GoalCatalog; first: boolean
  onChange: (next: Partial<Condition>) => void; onRemove?: () => void
}) {
  const listId = `goal-options-${c.on}`
  const recorded = c.on === 'event' ? catalog?.events.find((e) => e.type === c.value) : undefined
  const fields = recorded?.fields ?? []
  const values = c.on === 'event' && c.payload ? recorded?.values[c.payload.field] ?? [] : []
  return (
    <div className="flex flex-wrap items-center gap-2 text-sm">
      <span className="w-6 text-xs text-muted-foreground">{first ? '' : 'or'}</span>
      {kind === 'any' && (
        <select aria-label="What" value={c.on} onChange={(event) => onChange(blankCondition(event.target.value === 'route' ? 'page' : 'event'))} className="h-8 rounded-md border bg-card px-2">
          <option value="event">event</option><option value="route">page</option>
        </select>
      )}
      {kind !== 'any' && <span className="text-muted-foreground">{c.on === 'route' ? 'page' : 'event'}</span>}
      <select aria-label="How it matches" value={c.op} onChange={(event) => onChange({ op: event.target.value as Condition['op'] })} className="h-8 rounded-md border bg-card px-2">
        <option value="equals">is</option><option value="contains">contains</option>
        {c.on === 'route' && <option value="starts">starts with</option>}
        <option value="regex">matches regex</option>
      </select>
      <Input aria-label={c.on === 'route' ? 'Page' : 'Event'} list={listId} value={c.value} placeholder={c.on === 'route' ? '/markets/[slug]' : 'market.open-venue'}
        onChange={(event) => onChange({ value: event.target.value })} className="min-w-56 flex-1 font-mono" />
      <datalist id={listId}>
        {c.on === 'route'
          ? catalog?.routes.map((r) => <option key={r.route} value={r.route}>{`${r.sessions} visits`}</option>)
          : catalog?.events.map((e) => <option key={e.type} value={e.type}>{`${e.sessions} visits · ${e.count} times`}</option>)}
      </datalist>
      {c.on === 'event' && fields.length > 0 && (
        <span className="flex items-center gap-1">
          <select aria-label="Only when field" value={c.payload?.field ?? ''} onChange={(event) => onChange({ payload: event.target.value ? { field: event.target.value, equals: c.payload?.equals ?? '' } : undefined } as Partial<Condition>)} className="h-8 rounded-md border bg-card px-2">
            <option value="">any value</option>
            {fields.map((f) => <option key={f} value={f}>{f} =</option>)}
          </select>
          {c.payload && <datalist id={`${listId}-values`}>{values.map((v) => <option key={String(v)} value={String(v)} />)}</datalist>}
          {c.payload && <Input aria-label="Field value" list={`${listId}-values`} value={String(c.payload.equals)} onChange={(event) => onChange({ payload: { field: c.payload!.field, equals: event.target.value } } as Partial<Condition>)} className="w-32 font-mono" />}
        </span>
      )}
      {onRemove && <Button type="button" variant="ghost" size="icon-xs" aria-label="Remove condition" onClick={onRemove}><Trash2 aria-hidden /></Button>}
      {c.on === 'event' && catalog && c.value && !catalog.events.some((e) => e.type === c.value) && c.op === 'equals' && <Badge variant="outline" title="Not seen in the recorded visits of the last weeks">not recorded yet</Badge>}
    </div>
  )
}
