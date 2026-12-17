import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { GripVertical, MoveDiagonal2, X } from 'lucide-react'
import type { ButtonHTMLAttributes } from 'react'
import { api, type Block, type BlockData, type Board } from '@/api'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { renderInline } from '@/lib/inline-markdown'
import { FunnelView } from '@/components/goals/funnel-view'
import { ChartView } from '@/components/boards/chart'
import { ACCENT, delta, effectiveSize, formatMs, formatValue, goalDelta, gridPlace, noteParts, statSize, textSize } from '@/lib/boards'
import { COHORT_LABEL } from '@/lib/goals'
import { cn } from '@/lib/utils'

const pct = (n: number | null) => (n === null ? '—' : `${Math.round(n * 1000) / 10}%`)
const time = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })

export type LayoutControls = Pick<ButtonHTMLAttributes<HTMLButtonElement>,
  'disabled' | 'onClick' | 'onFocus' | 'onPointerDown' | 'onPointerMove' | 'onPointerUp' |
  'onPointerCancel' | 'onLostPointerCapture' | 'onKeyDown'>

type BlockEditor = { selected: boolean; select: () => void; move: LayoutControls; resize: LayoutControls }

/** One block: asks the observer for its data on the block's own interval and draws it as its view says. */
export function BlockView({ board, block, onRemove, editor }: { board: Board; block: Block; onRemove?: () => void; editor?: BlockEditor }) {
  const answer = useQuery({
    queryKey: ['board-block', board.id, block.id, JSON.stringify(block.source)],
    queryFn: () => api.blockData(board.id, block.id),
    refetchInterval: (query) => query.state.data?.refreshMs ?? 15_000,
  })
  const size = effectiveSize(block, board.theme.scale)
  const accent = block.style?.accent ? ACCENT[block.style.accent] : undefined
  const highlight = block.style?.emphasis === 'highlight'
  return (
    <section
      aria-label={block.title}
      data-testid="board-block"
      data-kind={block.source.kind}
      style={gridPlace(block.layout)}
      onClick={editor?.select}
      className={cn(
        'group flex min-h-0 min-w-0 flex-col overflow-hidden rounded-xl border bg-card p-3 md:[grid-column:var(--col)] md:[grid-row:var(--row)]',
        accent?.border,
        highlight && 'bg-muted/60 ring-1 ring-inset ring-current/10',
        editor && 'relative',
        editor?.selected && 'outline-2 outline-offset-1 outline-signal',
      )}
    >
      <header className="mb-2 flex items-start gap-2">
        {editor && (
          <Button type="button" variant="ghost" size="icon-xs" {...editor.move}
            className="hidden shrink-0 touch-none cursor-grab active:cursor-grabbing md:inline-flex"
            aria-label={`Move ${block.title}`} title="Drag or use arrow keys to move" aria-pressed={editor.selected}>
            <GripVertical aria-hidden />
          </Button>
        )}
        {/* The title grows one step at most: a big number is the point of a big block, not a big caption. */}
        <h2 className={cn('min-w-0 flex-1 truncate font-medium', textSize(size === 'XL' ? 'L' : size))} title={block.title}>{block.title}</h2>
        {answer.data && <span className="font-mono text-[0.7rem] text-muted-foreground" title="last updated">{time(answer.data.fetchedAtMs)}</span>}
        {onRemove && (
          <Button variant="ghost" size="icon-xs" aria-label={`Remove ${block.title}`} className="opacity-60 hover:opacity-100" onClick={onRemove}>
            <X aria-hidden />
          </Button>
        )}
      </header>
      <div className="min-h-0 flex-1 overflow-auto">
        {answer.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading…</p>}
        {answer.error && <p role="alert" className="text-sm text-destructive">{answer.error.message}</p>}
        {answer.data && <BlockBody block={block} data={answer.data.data} size={size} accentText={accent?.text} />}
      </div>
      {editor?.selected && (
        <Button type="button" variant="outline" size="icon-xs" {...editor.resize}
          className="absolute right-0 bottom-0 z-10 hidden touch-none cursor-nwse-resize md:inline-flex"
          aria-label={`Resize ${block.title}`} title="Drag or use arrow keys to resize">
          <MoveDiagonal2 aria-hidden />
        </Button>
      )}
    </section>
  )
}

function BlockBody({ block, data, size, accentText }: { block: Block; data: BlockData; size: ReturnType<typeof effectiveSize>; accentText?: string }) {
  const small = textSize(size)
  switch (data.kind) {
    case 'operation': {
      const change = delta(data)
      const window = 'window' in block.source ? block.source.window : ''
      return (
        <div className="flex h-full flex-col justify-center">
          <p className={cn('font-semibold tabular-nums tracking-tight', statSize(size), accentText)} data-testid="block-stat">{formatValue(data.unit, data.value)}</p>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {change && <span className={cn('font-mono', change.worse === true && 'text-destructive', change.worse === false && 'text-emerald-500')}>{change.text}</span>}
            <span>last {window} · {data.count.toLocaleString('en-US')} calls</span>
          </p>
        </div>
      )
    }
    case 'goal': {
      // For a goal, more is better — the opposite of latency and errors.
      const change = goalDelta(data, data.previousVisits)
      const window = 'window' in block.source ? block.source.window : ''
      return (
        <div className="flex h-full flex-col justify-center">
          <Link to="/goals/$goalId" params={{ goalId: data.goalId }} className={cn('font-semibold tabular-nums tracking-tight hover:underline', statSize(size), accentText)} data-testid="block-stat" title={`Open the goal “${data.name}”`}>
            {formatValue(data.unit, data.value)}
          </Link>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
            {change && <span className={cn('font-mono', change.worse === true && 'text-destructive', change.worse === false && 'text-emerald-500')}>{change.text}</span>}
            <span>last {window} · {data.visits.toLocaleString('en-US')} visits</span>
          </p>
        </div>
      )
    }
    case 'funnel':
      return <FunnelView steps={data.steps} visits={data.visits} compact />
    case 'series':
    case 'trend':
      return <ChartView data={data} bars={block.view === 'bar'} />
    case 'cohorts': {
      if (data.visits > 0 && data.cohorts.every((c) => c.cohort === 'unknown' || c.sessions === 0)) return <p className="text-sm text-muted-foreground">These visits have no trace data: their checkpoints carry no trace ids.</p>
      return (
        <div className="space-y-3">
          <Table head={['Visits', 'Count', 'Conversion']} small={small}>
            {data.cohorts.map((c) => (
              <tr key={c.cohort} className="border-t">
                <td className="truncate py-1 pr-2">{COHORT_LABEL[c.cohort]}</td>
                <Num className="text-muted-foreground">{c.sessions}</Num>
                <Num className={cn(c.cohort === 'errors' && 'text-destructive')}>{formatValue('ratio', c.conversion)}</Num>
              </tr>
            ))}
          </Table>
          <Table head={['Version', 'Conversion', 'p95', 'Failed']} small={small}>
            {data.byVersion.map((v) => (
              <tr key={v.version} className="border-t">
                <td className="truncate py-1 pr-2 font-mono text-xs">{v.version}</td>
                <Num>{formatValue('ratio', v.conversion)}</Num>
                <Num>{v.p95Ms === null ? '—' : formatMs(v.p95Ms)}</Num>
                <Num className={cn(v.errorRate && 'text-destructive')}>{formatValue('ratio', v.errorRate)}</Num>
              </tr>
            ))}
          </Table>
          <p className="text-xs text-muted-foreground">Failures met before reaching the goal; a link, not proof of a cause.</p>
        </div>
      )
    }
    case 'goals':
      return empty(data.rows, 'No goals for this application yet.') ?? (
        <Table head={['Goal', 'Conversion', 'Change', 'Visits']} small={small}>
          {data.rows.map((r) => {
            const change = goalDelta({ unit: 'ratio', value: r.conversion, previous: r.previous }, r.previousSessions)
            return (
              <tr key={r.goalId} className="border-t">
                <td className="max-w-0 truncate py-1 pr-2" title={r.name}><Link to="/goals/$goalId" params={{ goalId: r.goalId }} className="hover:underline">{r.name}</Link></td>
                <Num>{formatValue('ratio', r.conversion)}</Num>
                <Num className={cn(change?.worse === true && 'text-destructive', change?.worse === false && 'text-emerald-500')}>{change?.text ?? '—'}</Num>
                <Num>{r.convertedSessions} / {r.sessions}</Num>
              </tr>
            )
          })}
        </Table>
      )
    case 'operations':
      return empty(data.rows, 'No traffic in this window.') ?? (
        <Table head={['Operation', 'Calls', 'Errors', 'p50', 'p95']} small={small}>
          {data.rows.map((r) => (
            <tr key={`${r.service}/${r.operation}`} className="border-t">
              <td className="max-w-0 truncate py-1 pr-2" title={r.operation}><Link to="/operation" search={{ name: r.operation, service: r.service }} className="hover:underline">{r.operation}</Link></td>
              <Num>{r.count.toLocaleString('en-US')}</Num><Num>{pct(r.errorRate)}</Num><Num>{formatMs(r.p50Ms)}</Num><Num>{formatMs(r.p95Ms)}</Num>
            </tr>
          ))}
        </Table>
      )
    case 'errors':
      return empty(data.rows, 'No errors in this window.') ?? (block.view === 'table' ? (
        <Table head={['Operation', 'Message', 'Errors', 'Rate']} small={small}>
          {data.rows.map((r) => (
            <tr key={`${r.service}/${r.operation}`} className="border-t">
              <td className="max-w-0 truncate py-1 pr-2" title={r.operation}>{r.operation}</td><td className="max-w-0 truncate py-1 pr-2 text-muted-foreground" title={r.message}>{r.message}</td>
              <Num>{r.errors}</Num><Num>{pct(r.errorRate)}</Num>
            </tr>
          ))}
        </Table>
      ) : (
        <ul className={cn('space-y-2', small)}>
          {data.rows.map((r) => (
            <li key={`${r.service}/${r.operation}`} className="min-w-0">
              <p className="flex items-baseline gap-2"><span className="min-w-0 flex-1 truncate font-medium" title={r.operation}>{r.operation}</span><Badge variant="destructive">{r.errors} · {pct(r.errorRate)}</Badge></p>
              <p className="truncate text-muted-foreground" title={r.message}>
                {r.message}
                {r.traceIds[0] && <> · <Link to="/traces/$traceId" params={{ traceId: r.traceIds[0] }} className="font-mono text-signal hover:underline">trace</Link></>}
              </p>
            </li>
          ))}
        </ul>
      ))
    case 'versions':
      // Two lines per operation: readable at any width, from a third of the board to all of it.
      return empty(data.rows, 'Only one version seen per operation — nothing to compare yet.') ?? (
        <ul className={cn('space-y-2', small)}>
          {data.rows.map((r) => (
            <li key={`${r.service}/${r.operation}`} className="min-w-0">
              <p className="flex items-baseline gap-2">
                <span className="min-w-0 flex-1 truncate font-medium" title={r.operation}>{r.operation}</span>
                {r.p95Ratio !== null && <Badge variant={r.p95Ratio >= 1.5 ? 'destructive' : 'secondary'}>p95 ×{r.p95Ratio}</Badge>}
              </p>
              <p className="flex flex-wrap gap-x-3 font-mono text-xs text-muted-foreground tabular-nums">
                <span>{r.from.version} → {r.to.version}</span>
                <span>p95 {formatMs(r.from.p95Ms)} → {formatMs(r.to.p95Ms)}</span>
                <span className={r.errorRateDelta > 0 ? 'text-destructive' : undefined}>errors {pct(r.from.errorRate)} → {pct(r.to.errorRate)}</span>
              </p>
            </li>
          ))}
        </ul>
      )
    case 'traces':
      return empty(data.rows, 'No traces in this window.') ?? (block.view === 'list' ? (
        <ul className={cn('space-y-1', small)}>
          {data.rows.map((t) => (
            <li key={t.traceId} className="flex items-baseline gap-2">
              <Link to="/traces/$traceId" params={{ traceId: t.traceId }} className="min-w-0 flex-1 truncate hover:underline" title={t.rootName}>{t.rootName}</Link>
              <span className="font-mono text-xs tabular-nums">{formatMs(t.durationMs)}</span>
              {t.errorCount > 0 && <Badge variant="destructive">{t.errorCount}</Badge>}
            </li>
          ))}
        </ul>
      ) : (
        <Table head={['Request', 'Duration', 'Errors', 'Started']} small={small}>
          {data.rows.map((t) => (
            <tr key={t.traceId} className="border-t">
              <td className="max-w-0 truncate py-1 pr-2" title={t.rootName}><Link to="/traces/$traceId" params={{ traceId: t.traceId }} className="hover:underline">{t.rootName}</Link>{t.check && <span className="ml-1 text-xs text-muted-foreground">· check</span>}</td>
              <Num>{formatMs(t.durationMs)}</Num><Num className={t.errorCount ? 'text-destructive' : undefined}>{t.errorCount}</Num><Num>{time(t.startTimeMs)}</Num>
            </tr>
          ))}
        </Table>
      ))
    case 'checks':
      return empty(data.rows, 'No checks configured (observe.checks.*).') ?? (block.view === 'table' ? (
        <Table head={['Check', 'Last run', 'Failures in a row']} small={small}>
          {data.rows.map((c) => (
            <tr key={c.name} className="border-t">
              <td className="max-w-0 truncate py-1 pr-2" title={c.name}><Dot ok={c.ok} running={c.running} /> {c.name}</td>
              <Num>{c.lastAtMs ? time(c.lastAtMs) : '—'}</Num><Num className={c.failures ? 'text-destructive' : undefined}>{c.failures}</Num>
            </tr>
          ))}
        </Table>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
          {data.rows.map((c) => (
            <li key={c.name} data-testid="status-tile" data-state={c.ok === null ? 'waiting' : c.ok ? 'ok' : 'failing'}
              className={cn('flex items-center gap-2 rounded-md border px-2 py-1.5', small, c.ok === false && 'border-destructive/50 bg-destructive/10')}>
              <Dot ok={c.ok} running={c.running} /><span className="min-w-0 truncate" title={c.name}>{c.name}</span>
            </li>
          ))}
        </ul>
      ))
    case 'services':
      return empty(data.rows, 'No service has sent spans yet.') ?? (block.view === 'table' ? (
        <Table head={['Service', 'Version', 'Spans', 'Last span']} small={small}>
          {data.rows.map((s) => (
            <tr key={s.name} className="border-t">
              <td className="max-w-0 truncate py-1 pr-2" title={s.name}><Dot ok={!s.silent} /> {s.name}</td>
              <td className="py-1 pr-2 font-mono text-xs">{s.versions.at(-1) ?? '—'}</td><Num>{s.spanCount.toLocaleString('en-US')}</Num><Num>{time(s.lastSeenMs)}</Num>
            </tr>
          ))}
        </Table>
      ) : (
        <ul className="grid grid-cols-[repeat(auto-fill,minmax(9rem,1fr))] gap-2">
          {data.rows.map((s) => (
            <li key={s.name} data-testid="status-tile" data-state={s.silent ? 'silent' : 'ok'}
              className={cn('flex items-center gap-2 rounded-md border px-2 py-1.5', small, s.silent && 'border-warning/50 bg-warning/10')}>
              <Dot ok={!s.silent} /><span className="min-w-0 flex-1 truncate" title={s.silent ? `${s.name} — no spans for more than 2 minutes` : s.name}>{s.name}</span>
              <span className="font-mono text-[0.7rem] text-muted-foreground">{s.silent ? 'silent' : s.versions.at(-1) ?? ''}</span>
            </li>
          ))}
        </ul>
      ))
    case 'note':
      return <p className={cn('whitespace-pre-wrap leading-relaxed [overflow-wrap:anywhere]', small)}><NoteText text={data.text} /></p>
  }
}

/** A note's text: **bold** and `code`, and a trace path as a link inside the observer. */
function NoteText({ text }: { text: string }) {
  return noteParts(text).map((part, i) => ('traceId' in part
    ? <Link key={i} to="/traces/$traceId" params={{ traceId: part.traceId }} className="font-mono text-signal hover:underline">open trace</Link>
    : <span key={i}>{renderInline(part.text)}</span>))
}

function empty(rows: unknown[], text: string) {
  return rows.length === 0 ? <p className="text-sm text-muted-foreground">{text}</p> : null
}

function Table({ head, small, children, first = 'w-[45%]' }: { head: string[]; small: string; children: React.ReactNode; first?: string }) {
  return (
    <table className={cn('w-full table-fixed', small)}>
      <thead>
        <tr className="text-left text-xs text-muted-foreground">
          {head.map((h, i) => <th key={h} className={cn('pb-1 pr-2 font-normal', i > 0 && 'text-right', i === 0 && first)}>{h}</th>)}
        </tr>
      </thead>
      <tbody>{children}</tbody>
    </table>
  )
}

function Num({ children, className }: { children: React.ReactNode; className?: string }) {
  return <td className={cn('whitespace-nowrap py-1 pr-2 text-right font-mono tabular-nums', className)}>{children}</td>
}

function Dot({ ok, running }: { ok: boolean | null; running?: boolean }) {
  return <span aria-hidden className={cn('inline-block size-2 shrink-0 rounded-full', ok === null ? 'bg-muted-foreground/40' : ok ? 'bg-emerald-500' : 'bg-destructive', running && 'animate-pulse')} />
}
