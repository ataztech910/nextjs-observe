import { useState, type FormEvent } from 'react'
import { getRouteApi, useNavigate } from '@tanstack/react-router'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { McpSettingsPanel } from './mcp-settings'
import { N8nSettingsPanel } from './n8n-settings'
import { MqttSettingsPanel } from './mqtt-settings'
import { ConnectSettingsPanel } from './connect-settings'
import { Button } from '@/components/ui/button'
import { PageHeader } from '@/components/page-header'
import { api, type AiSettingsView, type CatalogProvider, type TelemetrySettingsView } from '@/api'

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

const settingsRoute = getRouteApi('/settings')

export function SettingsPage() {
  const sections = { ai: 'AI models', database: 'Database', integrations: 'Integrations', connect: 'Connect your app' }
  const tab = settingsRoute.useSearch().section ?? 'ai'
  const navigate = useNavigate({ from: '/settings' })
  const ai = useQuery({ queryKey: ['ai-settings'], queryFn: api.aiSettings, enabled: tab === 'ai', retry: false })
  const database = useQuery({ queryKey: ['telemetry-settings'], queryFn: api.telemetrySettings, enabled: tab === 'database', retry: false })
  return <div className="space-y-5">
    <PageHeader title="Settings" />
    <nav aria-label="Settings sections" className="flex flex-wrap gap-2">
      {(Object.keys(sections) as (keyof typeof sections)[]).map(value => <Button key={value} type="button" variant={value === tab ? 'secondary' : 'ghost'} aria-pressed={value === tab} onClick={() => void navigate({ search: { section: value === 'ai' ? undefined : value }, replace: true })}>
        {sections[value]}
      </Button>)}
    </nav>
    {tab === 'ai' && (ai.data ? <AiForm initial={ai.data} /> : <p role="status">{ai.error ? 'AI settings require owner access.' : 'Loading AI settings…'}</p>)}
    {tab === 'integrations' && <><N8nSettingsPanel /><MqttSettingsPanel /><McpSettingsPanel /></>}
    {tab === 'connect' && <ConnectSettingsPanel />}
    {tab === 'database' && (database.data ? <DatabaseForm initial={database.data} /> : <p role="status">{database.error ? 'Telemetry database settings are unavailable for this installation.' : 'Loading database settings…'}</p>)}
  </div>
}

function DatabaseForm({ initial }: { initial: TelemetrySettingsView }) {
  if (initial.fixedBy) return <section className={panel}>
    <h2 className="text-lg font-semibold">Telemetry database</h2>
    <p className="text-sm text-muted-foreground">Active database is {databases[initial.active]}. Set by <code>{initial.fixedBy}</code> in the server environment: change it there and restart Observer.</p>
  </section>
  return <DatabaseSwitch initial={initial} />
}

function DatabaseSwitch({ initial }: { initial: TelemetrySettingsView }) {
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

const pricingPages: Record<CatalogProvider, string> = {
  gemini: 'https://ai.google.dev/gemini-api/docs/pricing',
  anthropic: 'https://platform.claude.com/docs/en/about-claude/pricing',
  openai: 'https://developers.openai.com/api/docs/pricing',
}

const priceFields = ['input', 'output', 'cached'] as const
const priceInputs = (rates?: AiSettingsView['rates']) => ({
  input: rates ? String(rates.input) : '', output: rates ? String(rates.output) : '',
  cached: rates?.cached === undefined ? '' : String(rates.cached),
})
const CUSTOM = '__custom__'

function AiForm({ initial }: { initial: AiSettingsView }) {
  const cache = useQueryClient()
  const [provider, setProvider] = useState(initial.provider)
  const [model, setModel] = useState(initial.model)
  const [manual, setManual] = useState(false)
  const [secret, setSecret] = useState('')
  const [rates, setRates] = useState(priceInputs(initial.rates))
  const [referenceApplied, setReferenceApplied] = useState(false)
  const direct = provider === 'gemini' || provider === 'anthropic' || provider === 'openai' ? provider : undefined
  const catalog = useQuery({
    queryKey: ['model-catalog', direct],
    queryFn: () => api.aiModels(direct!),
    enabled: Boolean(direct),
    staleTime: 5 * 60_000,
    retry: false,
  })
  const loadModels = useMutation({
    mutationFn: ({ provider, token }: { provider: CatalogProvider; token: string }) => api.aiModels(provider, token || undefined),
    gcTime: 0,
  })
  const list = loadModels.variables?.provider === direct && loadModels.data ? loadModels.data : catalog.data
  const options = list?.models ?? []
  const selected = options.find(option => option.id === model)
  const loading = catalog.isFetching || loadModels.isPending
  const save = useMutation({
    mutationFn: api.saveAiSettings,
    onSuccess: data => {
      cache.setQueryData(['ai-settings'], data)
      void cache.invalidateQueries({ queryKey: ['chat-info'] })
      void cache.invalidateQueries({ queryKey: ['board-builder'] })
      void cache.invalidateQueries({ queryKey: ['model-catalog', direct] })
      loadModels.reset()
      setSecret('')
    },
  })

  function selectProvider(next: AiSettingsView['provider']) {
    setProvider(next)
    setModel(next === initial.provider ? initial.model : next === 'kitana' ? 'auto' : '')
    setRates(priceInputs(next === initial.provider ? initial.rates : undefined))
    setReferenceApplied(false)
    setManual(false)
    setSecret('')
    loadModels.reset()
    save.reset()
  }

  function selectModel(next: string) {
    setModel(next)
    const sameAsSaved = provider === initial.provider && next === initial.model
    const suggested = options.find(option => option.id === next)?.rates
    setRates(priceInputs(sameAsSaved && initial.rates ? initial.rates : suggested))
    setReferenceApplied(Boolean(suggested && !(sameAsSaved && initial.rates)))
    save.reset()
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const key = secret.trim()
    save.mutate({
      provider, model: model.trim(), ...(key ? { key } : {}),
      rates: provider !== 'mock' && rates.input !== '' && rates.output !== '' ? {
        input: Number(rates.input), output: Number(rates.output), ...(rates.cached !== '' ? { cached: Number(rates.cached) } : {}),
      } : undefined,
    })
  }
  const hasRates = priceFields.some(field => rates[field] !== '')
  return <form onSubmit={submit} className={panel}>
    <h2 className="text-lg font-semibold">Model for Investigations and Boards</h2>
    <fieldset disabled={save.isPending} className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Provider
        <select className={control} value={provider} onChange={event => selectProvider(event.target.value as typeof provider)}>
          {Object.entries(providers).map(([value, name]) => <option key={value} value={value}>{name}</option>)}
        </select>
      </label>
      {direct && <label className="grid gap-1 text-sm">API key
        <input className={control} value={secret} onChange={event => { setSecret(event.target.value); loadModels.reset() }}
          type="password" autoComplete="new-password" placeholder={provider === initial.provider && initial.hasKey ? 'Key configured · enter a replacement' : 'Enter a key or use the server key'} />
      </label>}
      {direct && <label className="grid gap-1 text-sm">Model
        <select className={control} value={manual ? CUSTOM : model} required
          onChange={event => {
            const value = event.target.value
            setManual(value === CUSTOM)
            selectModel(value === CUSTOM ? '' : value)
          }}>
          <option value="">{loading && !options.length ? 'Loading models…' : 'Choose a model'}</option>
          {!manual && model && !selected && <option value={model}>{model}</option>}
          {options.map(option => <option key={option.id} value={option.id}>
            {option.name}{option.name !== option.id ? ` (${option.id})` : ''}{option.rates ? ` · $${option.rates.input} / $${option.rates.output}` : ''}
          </option>)}
          <option value={CUSTOM}>Enter a model ID manually</option>
        </select>
      </label>}
      {(manual || provider === 'kitana') && <label className="grid gap-1 text-sm">Model ID
        <input className={control} value={model} maxLength={120} required onChange={event => {
          if (manual) selectModel(event.target.value)
          else setModel(event.target.value)
        }} />
      </label>}
      {direct && <div className="space-y-2 sm:col-span-2">
        <Button type="button" size="sm" variant="outline" disabled={loading}
          onClick={() => loadModels.mutate({ provider: direct, token: secret.trim() })}>
          {loadModels.isPending ? 'Loading…' : 'Load models with API key'}
        </Button>
        {list && <p className="text-xs text-muted-foreground">
          {options.length ? (list.source === 'provider' ? 'Models from the provider.' : 'Models from the public reference catalog.')
            : 'No models to display. You can enter the model ID manually.'}
          {list.problem === 'key-rejected' ? ' The provider rejected the key for model listing.' : list.problem ? ' The provider model list is unavailable.' : ''}
        </p>}
        {(catalog.error || loadModels.error) && <p role="alert" className="text-sm text-destructive">Could not load models. You can enter the model ID manually.</p>}
      </div>}
    </fieldset>
    {provider !== 'mock' && <fieldset disabled={save.isPending} className="rounded-lg border p-3">
      <legend className="px-1 text-sm font-medium">Estimated USD per million tokens</legend>
      <div className="grid gap-3 sm:grid-cols-3">
        {priceFields.map(field => <label key={field} className="grid gap-1 text-sm">
          {{ input: 'Input', output: 'Output', cached: 'Cached input' }[field]}
          <input className={control} type="number" min="0" max="1000000" step="any"
            required={field !== 'cached' && hasRates} value={rates[field]}
            onChange={event => { setRates({ ...rates, [field]: event.target.value }); setReferenceApplied(false) }} />
        </label>)}
      </div>
      {direct && <div className="mt-3 flex flex-wrap items-center gap-x-3 gap-y-2 text-xs text-muted-foreground">
        {referenceApplied ? <span>Reference rates from LiteLLM. Verify your provider's actual rates.</span>
          : model && !selected?.rates ? <span>No reference rates found for this model.</span> : null}
        <a className="underline" href={pricingPages[direct]} target="_blank" rel="noreferrer">Provider pricing</a>
        {selected?.rates && !referenceApplied && <Button type="button" size="sm" variant="ghost" onClick={() => {
          setRates(priceInputs(selected.rates))
          setReferenceApplied(true)
        }}>Use reference rates</Button>}
      </div>}
    </fieldset>}
    <p className="text-sm text-muted-foreground">Saving starts new investigation conversations. Board chat history stays available.</p>
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    {save.isSuccess && <p role="status" className="text-sm text-signal">AI settings saved.</p>}
    <Button disabled={save.isPending} type="submit">{save.isPending ? 'Saving…' : 'Save AI settings'}</Button>
  </form>
}
