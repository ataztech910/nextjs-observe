import type { BlockData } from '@/api'
import { chartScale, formatValue } from '@/lib/boards'
import { cn } from '@/lib/utils'

type Chart = Extract<BlockData, { kind: 'series' | 'trend' | 'flow-trend' }>

// One colour per line, in order; written out so Tailwind keeps the classes.
const LINE_COLOURS = ['text-signal', 'text-sky-500', 'text-violet-500', 'text-warning', 'text-emerald-500', 'text-destructive']
const W = 600
const H = 200
const PAD = { left: 6, right: 6, top: 8, bottom: 4 }

/**
 * Lines (or bars) over the window: one per version, or one. Plain SVG that scales with the block; every point says its
 * time and value on hover. A bucket without data has no point — a gap, not a fall to zero.
 */
export function ChartView({ data, bars }: { data: Chart; bars?: boolean }) {
  const { x, y, max } = chartScale(data, { width: W - PAD.left - PAD.right, height: H - PAD.top - PAD.bottom })
  // A day or longer: the same clock time comes back, so the date goes with it.
  const label = (t: number) => (data.toMs - data.fromMs < 86_400_000
    ? new Date(t).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
    : new Date(t).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }))
  const tip = (name: string, t: number, v: number) => `${data.lines.length > 1 ? `${name} · ` : ''}${label(t)}: ${formatValue(data.unit, v)}`
  if (data.lines.every((l) => l.points.length === 0)) return <p className="text-sm text-muted-foreground">No data in this window.</p>
  const slot = (x(data.fromMs + data.bucketMs) - x(data.fromMs)) * 0.8
  const barWidth = Math.max(1, slot / data.lines.length)
  return (
    <div className="flex h-full min-h-0 flex-col gap-1" data-testid="chart">
      <div className="flex justify-between font-mono text-[0.65rem] text-muted-foreground"><span>{formatValue(data.unit, max)}</span>{data.lines.length > 1 && <Legend names={data.lines.map((l) => l.name)} />}</div>
      <svg viewBox={`0 0 ${W} ${H}`} preserveAspectRatio="none" className="min-h-0 w-full flex-1" role="img" aria-label="chart">
        <line x1={PAD.left} x2={W - PAD.right} y1={H - PAD.bottom} y2={H - PAD.bottom} className="stroke-border" strokeWidth={1} vectorEffect="non-scaling-stroke" />
        {data.lines.map((line, i) => (
          <g key={line.name} className={LINE_COLOURS[i % LINE_COLOURS.length]}>
            {bars
              ? line.points.map((p) => {
                // A zero still gets a sliver, so "0" and "no data" look different.
                const top = Math.min(PAD.top + y(p.v), H - PAD.bottom - 2)
                return <rect key={p.t} x={PAD.left + x(p.t) + i * barWidth} y={top} width={barWidth} height={H - PAD.bottom - top} fill="currentColor" opacity={0.85}><title>{tip(line.name, p.t, p.v)}</title></rect>
              })
              : <>
                {segments(line.points, data.bucketMs).map((segment, k) => (
                  <polyline key={k} fill="none" stroke="currentColor" strokeWidth={2} vectorEffect="non-scaling-stroke" strokeLinejoin="round"
                    points={segment.map((p) => `${PAD.left + x(p.t) + slot / 2},${PAD.top + y(p.v)}`).join(' ')} />
                ))}
                {line.points.map((p) => (
                  <circle key={p.t} cx={PAD.left + x(p.t) + slot / 2} cy={PAD.top + y(p.v)} r={line.points.length > 40 ? 1.5 : 3} fill="currentColor" vectorEffect="non-scaling-stroke"><title>{tip(line.name, p.t, p.v)}</title></circle>
                ))}
              </>}
          </g>
        ))}
      </svg>
      <div className="flex justify-between font-mono text-[0.65rem] text-muted-foreground"><span>{label(data.fromMs)}</span><span>{label(data.toMs)}</span></div>
    </div>
  )
}

/** Consecutive points form a line; a missing bucket breaks it. */
function segments(points: { t: number; v: number }[], bucketMs: number) {
  const out: { t: number; v: number }[][] = []
  for (const p of points) {
    const last = out.at(-1)
    if (last && p.t - last.at(-1)!.t <= bucketMs) last.push(p)
    else out.push([p])
  }
  return out
}

function Legend({ names }: { names: string[] }) {
  return (
    <span className="flex flex-wrap justify-end gap-x-2">
      {names.map((name, i) => <span key={name} className={cn('inline-flex items-center gap-1', LINE_COLOURS[i % LINE_COLOURS.length])}><span className="inline-block size-2 rounded-full bg-current" /><span className="text-muted-foreground">{name}</span></span>)}
    </span>
  )
}
