import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { api, type AiSettingsView, type TelemetrySettingsView } from '@/api'
import { AiUsageTable } from '@/components/ai-usage'

const control = 'h-9 w-full rounded-md border bg-background px-3 text-sm'
const panel = 'space-y-4 rounded-xl border bg-card p-5'
const providers = {
  environment: 'Server configuration',
  mock: 'Mock',
  gemini: 'Google Gemini',
  anthropic: 'Anthropic API',
  openai: 'OpenAI API',
  kitana: 'Kitana',
} satisfies Record<AiSettingsView['provider'], string>
const databases = { sqlite: 'SQLite', postgres: 'PostgreSQL / Supabase', clickhouse: 'ClickHouse' }

export function SettingsPage() {
  const [tab, setTab] = useState<'ai' | 'database' | 'usage'>('ai')
  const ai = useQuery({ queryKey: ['ai-settings'], queryFn: api.aiSettings, enabled: tab === 'ai', retry: false })
  const database = useQuery({ queryKey: ['telemetry-settings'], queryFn: api.telemetrySettings, enabled: tab === 'database', retry: false })
  return <div className="space-y-5">
    <PageHeader title="Settings" />
    <nav aria-label="Settings sections" className="flex flex-wrap gap-2">
      {(['ai', 'database', 'usage'] as const).map(value => <Button key={value} type="button" variant={value === tab ? 'secondary' : 'ghost'} aria-pressed={value === tab} onClick={() => setTab(value)}>
        {{ ai: 'AI models', database: 'Database', usage: 'AI usage' }[value]}
      </Button>)}
    </nav>
    {tab === 'ai' && (ai.data ? <AiForm initial={ai.data} /> : <p role="status">{ai.error ? 'AI settings require owner access.' : 'Loading AI settings…'}</p>)}
    {tab === 'database' && (database.data ? <DatabaseForm initial={database.data} /> : <p role="status">{database.error ? 'Telemetry database settings are unavailable for this installation.' : 'Loading database settings…'}</p>)}
    {tab === 'usage' && <AiUsageTable />}
  </div>
}

function DatabaseForm({ initial }: { initial: TelemetrySettingsView }) {
  const cache = useQueryClient()
  const [backend, setBackend] = useState<TelemetrySettingsView['active']>(initial.active)
  const [migrate, setMigrate] = useState(false)
  const canMigrate = backend !== 'sqlite' && initial.canMigrate
  const save = useMutation({
    mutationFn: api.saveTelemetrySettings,
    onSuccess: data => {
      cache.setQueryData(['telemetry-settings'], data)
      setMigrate(false)
      void cache.invalidateQueries({ predicate: query => ['overview', 'traces', 'metrics', 'board-block', 'operations', 'services'].includes(String(query.queryKey[0])) })
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const endpoint = String(values.get('url') ?? '').trim()
    const database = String(values.get('database') ?? '').trim() || undefined
    const username = String(values.get('username') ?? '').trim() || undefined
    const password = String(values.get('password') ?? '') || undefined
    const target = backend === 'sqlite' ? { backend } : backend === 'postgres' ? { backend, url: endpoint } : { backend, url: endpoint, database, username, password }
    save.mutate({ target, migrate: canMigrate && migrate }, { onSuccess: () => form.reset() })
  }

  return <form className={panel} onSubmit={submit}>
    <h2 className="text-lg font-semibold">Telemetry database</h2>
    <p className="text-sm text-muted-foreground">Active database is {databases[initial.active]}. This setting controls traces and OTLP metrics. Sessions, goals, boards and owner access use the installation’s SQLite files.</p>
    <fieldset disabled={save.isPending} className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Destination
        <select className={control} value={backend} onChange={event => { setBackend(event.target.value as typeof backend); setMigrate(false); save.reset() }}>
          {Object.entries(databases).map(([value, name]) => <option key={value} value={value} disabled={value === 'sqlite' && !initial.sqliteAvailable}>{name}</option>)}
        </select>
      </label>
      {backend !== 'sqlite' && <label className="grid gap-1 text-sm">Connection URL
        <input key={backend} className={control} name="url" type="password" autoComplete="off" required placeholder={backend === 'postgres' ? 'postgresql://…' : 'https://…'} />
      </label>}
      {backend === 'clickhouse' && <>
        <label className="grid gap-1 text-sm">Database<input className={control} name="database" placeholder="default" /></label>
        <label className="grid gap-1 text-sm">User<input className={control} name="username" autoComplete="off" /></label>
        <label className="grid gap-1 text-sm">Password<input className={control} name="password" type="password" autoComplete="new-password" /></label>
      </>}
      <label className="grid gap-1 text-sm">Existing data
        <select className={control} value={migrate ? 'copy' : 'connect'} onChange={event => setMigrate(event.target.value === 'copy')}>
          <option value="connect">Connect and use the destination as is</option>
          <option value="copy" disabled={!canMigrate}>Copy existing traces and metrics, then switch</option>
        </select>
      </label>
    </fieldset>
    <p className="text-sm text-muted-foreground">{migrate ? 'Trace and metric ingest pauses during the copy. Observer copies retained SQLite traces and metrics held in memory.' : 'Observer initializes its tables on the destination if needed. Data already on the destination is reused.'}</p>
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    {save.isSuccess && <p role="status" className="text-sm text-signal">Telemetry database switched.</p>}
    <Button type="submit" disabled={save.isPending}>{save.isPending ? 'Switching…' : 'Switch database'}</Button>
  </form>
}

function AiForm({ initial }: { initial: AiSettingsView }) {
  const cache = useQueryClient()
  const [provider, setProvider] = useState(initial.provider)
  const hasModel = provider !== 'environment' && provider !== 'mock'
  const needsKey = hasModel && provider !== 'kitana'
  const save = useMutation({
    mutationFn: api.saveAiSettings,
    onSuccess: data => {
      cache.setQueryData(['ai-settings'], data)
      void cache.invalidateQueries({ queryKey: ['chat-info'] })
      void cache.invalidateQueries({ queryKey: ['board-builder'] })
    },
  })
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const key = String(values.get('key') ?? '').trim()
    const input = values.get('input')
    const output = values.get('output')
    const cached = values.get('cached')
    const rates = input && output ? { input: Number(input), output: Number(output), ...(cached ? { cached: Number(cached) } : {}) } : undefined
    save.mutate({ provider, model: String(values.get('model') ?? ''), ...(key ? { key } : {}), rates }, {
      onSuccess: () => { const field = form.elements.namedItem('key'); if (field instanceof HTMLInputElement) field.value = '' },
    })
  }
  return <form onSubmit={submit} className={panel}>
    <h2 className="text-lg font-semibold">Model for Investigations and Boards</h2>
    <fieldset disabled={save.isPending} className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Provider
        <select className={control} value={provider} onChange={event => { setProvider(event.target.value as typeof provider); save.reset() }}>
          {Object.entries(providers).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>
      {hasModel && <label className="grid gap-1 text-sm">Model ID
        <input key={provider} className={control} name="model" defaultValue={provider === initial.provider ? initial.model : ''} required />
      </label>}
      {needsKey && <label className="grid gap-1 text-sm">API key
        <input key={provider} className={control} name="key" type="password" autoComplete="new-password" placeholder={provider === initial.provider && initial.hasKey ? 'Key configured · enter a replacement' : 'Enter a key or use the server key'} />
      </label>}
    </fieldset>
    {provider !== 'mock' && <fieldset disabled={save.isPending} className="rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Estimated USD per million tokens</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {(['input', 'output', 'cached'] as const).map(field => <label key={field} className="grid gap-1 text-sm">
          {{ input: 'Input', output: 'Output', cached: 'Cached input' }[field]}
          <input key={provider} className={control} name={field} type="number" min="0" max="1000000" step="any" defaultValue={provider === initial.provider ? initial.rates?.[field] : undefined}
            onChange={event => {
              const form = event.currentTarget.form
              if (!form) return
              const fields = ['input', 'output', 'cached'].map(name => form.elements.namedItem(name) as HTMLInputElement)
              const any = fields.some(input => input.value !== '')
              for (const field of fields.slice(0, 2)) field.required = any
            }} />
        </label>)}
      </div>
    </fieldset>}
    <p className="text-sm text-muted-foreground">Saving starts new investigation conversations. Board chat history stays available.</p>
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    {save.isSuccess && <p role="status" className="text-sm text-signal">AI settings saved.</p>}
    <Button disabled={save.isPending} type="submit">{save.isPending ? 'Saving…' : 'Save AI settings'}</Button>
  </form>
}
