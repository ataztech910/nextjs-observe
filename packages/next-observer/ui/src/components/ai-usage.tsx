import { useEffect, useRef, useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { api, type UsageRow, type UsageScope } from '@/api'

const money = new Intl.NumberFormat(undefined, { style: 'currency', currency: 'USD', maximumFractionDigits: 6 })
const number = new Intl.NumberFormat()

function totalLabel(usage: Pick<UsageRow, 'tokens' | 'usd' | 'calls' | 'measured' | 'priced'>) {
  const tokens = usage.measured ? `${number.format(usage.tokens)} tokens${usage.measured < usage.calls ? ' (partial)' : ''}` : 'Tokens unavailable'
  const cost = usage.priced ? `${money.format(usage.usd)} estimated${usage.priced < usage.calls ? ' (partial)' : ''}` : 'Cost unavailable'
  return `${tokens} · ${cost}`
}

export function AiUsageSummary({ scope, reference, live }: { scope: UsageScope; reference: string; live?: boolean }) {
  const owner = useQuery({ queryKey: ['owner-session'], queryFn: api.ownerStatus })
  const query = useQuery({
    queryKey: ['ai-usage', 90, scope, reference],
    queryFn: () => api.aiUsage(90, scope, reference),
    enabled: Boolean(owner.data?.enabled && owner.data.email),
    refetchInterval: live ? 2500 : false,
    retry: false,
  })
  const wasLive = useRef(false)
  const { refetch } = query
  useEffect(() => {
    if (wasLive.current && !live && owner.data?.enabled && owner.data.email) void refetch()
    wasLive.current = Boolean(live)
  }, [live, owner.data, refetch])
  const totals = query.data?.totals
  if (!totals?.calls) return null
  return <p className="text-xs text-muted-foreground tabular-nums">{scope === 'boards' && 'Past 90 days · '}{totalLabel(totals)}</p>
}

export function AiUsageReport() {
  const [days, setDays] = useState(7)
  const [scope, setScope] = useState<UsageScope>()
  const [app, setApp] = useState<string>()
  const query = useQuery({
    queryKey: ['ai-usage', days, scope, app], queryFn: () => api.aiUsage(days, scope, undefined, app),
    placeholderData: previous => previous, refetchInterval: 30_000, retry: false,
  })
  const { data } = query
  const totals = data?.totals
  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-end justify-between gap-4">
      <div>
        <p className="text-sm text-muted-foreground">Model usage and estimated costs from Observer and connected applications.</p>
      </div>
      <div className="flex flex-wrap gap-3 text-sm">
        <label>Area <select className="rounded-md border bg-background p-2" value={scope ?? ''} onChange={e => { setScope(e.target.value as UsageScope || undefined); setApp(undefined) }}>
          <option value="">All</option><option value="investigations">Investigations</option><option value="boards">Boards</option><option value="applications">Applications</option>
        </select></label>
        {(!scope || scope === 'applications') && (Boolean(data?.apps.length) || app) && <label>Application <select className="rounded-md border bg-background p-2" value={app ?? ''} onChange={event => setApp(event.target.value || undefined)}>
          <option value="">All applications</option>
          {[...new Set([...(data?.apps ?? []), ...(app ? [app] : [])])].map(name => <option key={name} value={name}>{name}</option>)}
        </select></label>}
        <label>Period <select className="rounded-md border bg-background p-2" value={days} onChange={e => setDays(Number(e.target.value))}>
          {[1, 7, 30, 90].map(days => <option key={days} value={days}>Past {days} {days === 1 ? 'day' : 'days'}</option>)}
        </select></label>
      </div>
    </div>
    {query.isLoading && <p role="status" className="text-sm">Loading usage…</p>}
    {query.error && <p role="alert" className="text-sm text-destructive">Could not load AI usage.</p>}
    {data && totals && (totals.questions ? <>
      <dl className="grid gap-3 sm:grid-cols-3">
        <div className="rounded-lg border bg-background p-3">
          <dt className="text-sm text-muted-foreground">Estimated cost</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{totals.priced ? money.format(totals.usd) : 'Unavailable'}</dd>
          {totals.priced > 0 && totals.priced < totals.calls && <p className="text-xs text-muted-foreground">{number.format(totals.priced)} of {number.format(totals.calls)} calls priced</p>}
        </div>
        <div className="rounded-lg border bg-background p-3">
          <dt className="text-sm text-muted-foreground">Tokens</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{totals.measured ? number.format(totals.tokens) : 'Unavailable'}</dd>
          {totals.measured > 0 && totals.measured < totals.calls && <p className="text-xs text-muted-foreground">{number.format(totals.measured)} of {number.format(totals.calls)} calls reported tokens</p>}
        </div>
        <div className="rounded-lg border bg-background p-3">
          <dt className="text-sm text-muted-foreground">Questions</dt>
          <dd className="mt-1 text-xl font-semibold tabular-nums">{number.format(totals.questions)}</dd>
          <p className="text-xs text-muted-foreground">{number.format(totals.calls)} model {totals.calls === 1 ? 'call' : 'calls'}</p>
        </div>
      </dl>
      {totals.questions > 100 && <p className="text-xs text-muted-foreground">Showing the latest 100 questions.</p>}
      <div className="overflow-x-auto">
        <table className="w-full text-left text-sm">
          <thead className="text-muted-foreground"><tr>{['Time', 'Area', 'Request', 'Tokens', 'Estimated USD'].map(text => <th key={text} scope="col" className="p-2 font-medium whitespace-nowrap">{text}</th>)}</tr></thead>
          <tbody>{data.rows.map(row => <tr key={row.id} className="border-t">
            <td className="p-2 whitespace-nowrap">{new Date(row.started).toLocaleString()}</td>
            <td className="p-2">{row.app ?? (row.scope === 'boards' ? 'Boards' : 'Investigations')}</td>
            <td className="max-w-96 p-2 break-words"><span className="line-clamp-2" title={row.question}>{row.question}</span>
              {row.traceId && <Link className="text-xs text-signal underline" to="/traces/$traceId" params={{ traceId: row.traceId }}>Trace</Link>}
            </td>
            <td className="p-2 whitespace-nowrap tabular-nums">{row.measured ? number.format(row.tokens) : 'Unavailable'}{row.measured > 0 && row.measured < row.calls ? ' (partial)' : ''}{row.estimated === 1 ? ' (estimated)' : ''}</td>
            <td className="p-2 whitespace-nowrap tabular-nums">{row.priced ? money.format(row.usd) : 'Unavailable'}{row.priced > 0 && row.priced < row.calls ? ' (partial)' : ''}</td>
          </tr>)}</tbody>
        </table>
      </div>
    </> : <p className="text-sm text-muted-foreground">No model calls recorded for this period.</p>)}
  </section>
}
