import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type N8nConnection, type N8nProbe } from '@/api'
import { Button } from '@/components/ui/button'

const key = ['n8n-settings'] as const
const input = 'h-9 w-full rounded-md border bg-background px-3 text-sm'

export function N8nSettingsPanel() {
  const cache = useQueryClient()
  const connections = useQuery({ queryKey: key, queryFn: api.n8nConnections, retry: false, refetchInterval: 5_000 })
  const [editing, setEditing] = useState<N8nConnection | 'new' | null>(null)
  const [saved, setSaved] = useState(false)

  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="text-lg font-semibold">n8n</h2>
        <p className="text-sm text-muted-foreground">Connect an n8n instance and choose the workflows to monitor.</p>
      </div>
      {connections.data && editing === null && <Button onClick={() => { setSaved(false); setEditing('new') }}>Connect n8n</Button>}
    </div>
    {connections.isPending && <p role="status" className="text-sm">Loading n8n connections…</p>}
    {connections.error && <p role="alert" className="text-sm text-destructive">Could not load n8n connections.</p>}
    {saved && <p role="status" className="text-sm text-signal">n8n connection saved.</p>}
    {editing !== null && <ConnectionForm key={editing === 'new' ? 'new' : editing.id}
      initial={editing === 'new' ? undefined : editing} cancel={() => setEditing(null)}
      saved={() => {
        setEditing(null)
        setSaved(true)
        void cache.invalidateQueries({ queryKey: key })
        void cache.invalidateQueries({ predicate: query => String(query.queryKey[0]).startsWith('flow-') })
      }} />}
    {connections.data?.length === 0 && editing === null && <p className="text-sm text-muted-foreground">No n8n instances connected.</p>}
    {connections.data?.map(connection => <article key={connection.id} className="grid gap-3 rounded-lg border p-4 sm:grid-cols-[1fr_auto]">
      <div className="min-w-0 space-y-1">
        <h3 className="truncate text-sm font-medium">{connection.project}</h3>
        <p className="break-all text-sm text-muted-foreground">{connection.url}</p>
        <p className="text-sm">{connection.workflows.map(workflow => workflow.name).join(', ')}</p>
        <p className="text-sm text-muted-foreground">
          {connection.sync.executions} runs imported · {connection.sync.ready}/{connection.sync.workflows} workflows synced
        </p>
        {connection.sync.error && <p className="text-sm text-destructive">{connection.sync.error}</p>}
        {connection.sync.lastSyncedAt && <p className="text-xs text-muted-foreground">Last sync {new Date(connection.sync.lastSyncedAt).toLocaleString()}</p>}
        {!connection.sync.lastSyncedAt && !connection.sync.error && <p className="text-xs text-muted-foreground">Initial import in progress</p>}
        <p className="text-xs text-muted-foreground">Last successful check {new Date(connection.checkedAt).toLocaleString()}</p>
      </div>
      <Button variant="outline" type="button" disabled={editing !== null} onClick={() => { setSaved(false); setEditing(connection) }}>Edit connection</Button>
    </article>)}
  </section>
}

function ConnectionForm({ initial, cancel, saved }: { initial?: N8nConnection; cancel: () => void; saved: () => void }) {
  const [historyDays, setHistoryDays] = useState(initial?.historyDays ?? 7)
  const [project, setProject] = useState(initial?.project ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [apiKey, setApiKey] = useState('')
  const [probe, setProbe] = useState<N8nProbe>()
  const [selected, setSelected] = useState(new Set(initial?.workflows.map(item => item.id)))
  const target = { id: initial?.id, url: url.trim(), ...(apiKey.trim() ? { key: apiKey.trim() } : {}) }
  const test = useMutation({
    mutationFn: api.testN8nConnection,
    onSuccess: data => {
      setProbe(data)
      setSelected(previous => new Set(data.workflows.filter(item => previous.has(item.id)).map(item => item.id)))
    },
  })
  const save = useMutation({ mutationFn: api.saveN8nConnection, onSuccess: saved })
  const busy = test.isPending || save.isPending
  const canTest = Boolean(target.url && (target.key || initial?.url === target.url))
  const clearTest = () => { setProbe(undefined); test.reset(); save.reset() }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (probe && selected.size && project.trim() && !busy) {
      save.mutate({ ...target, project, historyDays, workflowIds: [...selected] })
    }
  }

  return <form className="space-y-4 rounded-lg border p-4" onSubmit={submit}>
    <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Project ID
        <input className={input} value={project} onChange={event => setProject(event.target.value)} required autoComplete="off" placeholder="predictboard" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,99}" />
        <span className="text-xs text-muted-foreground">Use the same ID as your application in Observer.</span>
      </label>
      <label className="grid gap-1 text-sm">n8n instance URL
        <input className={input} type="url" required value={url} onChange={event => { setUrl(event.target.value); clearTest() }} placeholder="http://localhost:5678" />
      </label>
      <label className="grid gap-1 text-sm">Import history
        <select className={input} value={historyDays} onChange={event => {
          const selected = Number(event.target.value)
          if (selected === 1 || selected === 7 || selected === 30) setHistoryDays(selected)
        }}>
          <option value="1">Last day</option>
          <option value="7">Last 7 days</option>
          <option value="30">Last 30 days</option>
        </select>
      </label>
      <label className="grid gap-1 text-sm">n8n API key
        <input className={input} type="password" autoComplete="new-password" value={apiKey} onChange={event => { setApiKey(event.target.value); clearTest() }}
          placeholder={initial?.url === target.url ? 'Key saved · enter a replacement' : 'Enter a key from n8n API settings'} />
        <span className="text-xs text-muted-foreground">Use workflow:list, workflow:read, execution:list and execution:read.</span>
      </label>
    </fieldset>
    <Button type="button" variant="outline" disabled={!canTest || busy} onClick={() => { clearTest(); test.mutate(target) }}>
      {test.isPending ? 'Checking n8n…' : 'Test connection'}
    </Button>
    {test.error && <p role="alert" className="text-sm text-destructive">{test.error.message}</p>}
    {probe && <>
      <p role="status" className="text-sm text-signal">n8n reachable · checked {new Date(probe.checkedAt).toLocaleTimeString()}</p>
      <fieldset disabled={busy} className="space-y-2">
        <legend className="mb-2 text-sm font-medium">Workflows to monitor</legend>
        {probe.catalogPartial && <p className="text-sm text-muted-foreground">Showing the first 1,000 workflows available to this key.</p>}
        {probe.workflows.length === 0 && <p className="text-sm text-muted-foreground">This key can’t see any workflows.</p>}
        <div className="max-h-64 space-y-2 overflow-auto">
          {probe.workflows.map(item => <label key={item.id} className="flex items-center gap-2 text-sm">
            <input type="checkbox" checked={selected.has(item.id)} onChange={event => {
              const checked = event.target.checked
              setSelected(previous => {
                const next = new Set(previous)
                if (checked) next.add(item.id)
                else next.delete(item.id)
                return next
              })
            }} />
            {item.name} <span className="text-xs text-muted-foreground">{item.active ? 'Active' : 'Inactive'}</span>
          </label>)}
        </div>
      </fieldset>
    </>}
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={!probe || !selected.size || !project.trim() || busy}>{save.isPending ? 'Saving…' : 'Save connection'}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
    </div>
  </form>
}
