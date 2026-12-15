import { useQuery } from '@tanstack/react-query'
import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { api, type TraceSearch } from '@/api'
import { PageHeader } from '@/components/page-header'
import { TracesTable } from '@/components/traces-table'
import { Input } from '@/components/ui/input'
import { Switch } from '@/components/ui/switch'

const LIVE_REFRESH_MS = 15_000
const tracesRoute = getRouteApi('/traces')

export function TracesPage() {
  const search = tracesRoute.useSearch()
  const navigate = useNavigate({ from: '/traces' })
  const [pages, setPages] = useState<{ search: string; cursors: string[] }>()
  const filterKey = JSON.stringify(search)
  const cursors = pages?.search === filterKey ? pages.cursors : []
  const cursor = cursors.at(-1)
  const setSearch = (patch: Partial<TraceSearch>) => {
    setPages(undefined)
    return navigate({ search: (prev) => ({ ...prev, ...patch }), replace: true })
  }

  const traces = useQuery({ queryKey: ['traces-page', search, cursor], queryFn: () => api.tracePage(search, cursor), refetchInterval: cursor ? false : LIVE_REFRESH_MS })
  const services = useQuery({ queryKey: ['services'], queryFn: api.services, refetchInterval: LIVE_REFRESH_MS })

  return (
    <div className="space-y-6">
      <PageHeader title="Traces" count={traces.data?.traces.length} subtitle="Every request your app made — server and browser, live." />

      <div className="flex flex-wrap items-center gap-3">
        <select
          aria-label="Service"
          className="h-9 rounded-md border bg-card px-2 text-sm"
          value={search.service ?? ''}
          onChange={(e) => setSearch({ service: e.target.value || undefined })}
        >
          <option value="">All services</option>
          {services.data?.map((s) => (
            <option key={s.name} value={s.name}>
              {s.name}
              {s.versions.length ? ` (${s.versions.join(', ')})` : ''}
            </option>
          ))}
        </select>
        <select
          aria-label="Traffic"
          className="h-9 rounded-md border bg-card px-2 text-sm"
          value={search.traffic ?? ''}
          onChange={(e) => setSearch({ traffic: (e.target.value || undefined) as TraceSearch['traffic'] })}
        >
          <option value="">All traffic</option>
          <option value="real">Real traffic</option>
          <option value="checks">Checks (synthetic)</option>
        </select>
        <Input
          aria-label="Operation"
          className="w-64"
          placeholder="Operation contains…"
          defaultValue={search.operation ?? ''}
          onChange={(e) => setSearch({ operation: e.target.value || undefined })}
        />
        <Input
          aria-label="Min duration (ms)"
          className="w-40"
          type="number"
          min={0}
          placeholder="Min ms"
          defaultValue={search.minDurationMs ?? ''}
          onChange={(e) => setSearch({ minDurationMs: Number(e.target.value) || undefined })}
        />
        <label className="flex items-center gap-2 text-sm">
          <Switch checked={search.hasError ?? false} onCheckedChange={(checked) => setSearch({ hasError: checked || undefined })} />
          Errors only
        </label>
        {traces.isError && <span className="ml-auto font-mono text-xs text-destructive">collector unreachable</span>}
      </div>

      <TracesTable traces={traces.data?.traces} empty={<>No traces yet — open your app while <code>next-observer dev</code> is running.</>} />
      {(cursor || traces.data?.nextCursor) && (
        <nav className="flex items-center justify-between gap-2" aria-label="Trace pages">
          <Button variant="outline" disabled={!cursor} onClick={() => setPages({ search: filterKey, cursors: cursors.slice(0, -1) })}>Newer</Button>
          <span className="text-sm text-muted-foreground">Page {cursors.length + 1}</span>
          <Button variant="outline" disabled={!traces.data?.nextCursor} onClick={() => {
            if (traces.data?.nextCursor) setPages({ search: filterKey, cursors: [...cursors, traces.data.nextCursor] })
          }}>Older</Button>
        </nav>
      )}
    </div>
  )
}
