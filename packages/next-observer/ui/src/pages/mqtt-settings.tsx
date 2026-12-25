import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { useNavigate } from '@tanstack/react-router'
import { api, type MqttConnection, type MqttTopic } from '@/api'
import { Button } from '@/components/ui/button'

const key = ['mqtt-settings'] as const
const input = 'h-9 w-full rounded-md border bg-background px-3 text-sm'
const retainedNote = 'kept by the broker and sent on subscribe, so it doesn’t prove the device is alive.'
type Interval = MqttConnection['heartbeats'][string]
type Heartbeat = NonNullable<MqttTopic['heartbeat']>
const intervals: [Interval, string][] = [[60, '1 min'], [300, '5 min'], [900, '15 min'], [3600, '1 hour'], [86400, '24 hours']]
const every = (seconds: number) => intervals.find(([value]) => value === seconds)?.[1] ?? `${seconds} s`

function Beat({ heartbeat }: { heartbeat?: Heartbeat }) {
  if (!heartbeat) return null
  if (heartbeat.status === 'missed') return <span title={`No live message for longer than ${every(heartbeat.expectedSeconds)}`} className="ml-2 inline-block whitespace-nowrap rounded border border-destructive px-1.5 text-xs text-destructive">Missed heartbeat</span>
  return <span className="ml-2 inline-block whitespace-nowrap text-xs text-muted-foreground">every {every(heartbeat.expectedSeconds)}</span>
}

export function MqttSettingsPanel() {
  const cache = useQueryClient()
  const connections = useQuery({ queryKey: key, queryFn: api.mqttConnections, retry: false, refetchInterval: 5_000 })
  const [editing, setEditing] = useState<MqttConnection | 'new' | null>(null)
  const [saved, setSaved] = useState(false)

  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <div className="flex items-start justify-between gap-4">
      <div>
        <h2 className="text-lg font-semibold">MQTT</h2>
        <p className="text-sm text-muted-foreground">Connect a broker and see when each device topic last sent a message.</p>
      </div>
      {connections.data && editing === null && <Button onClick={() => { setSaved(false); setEditing('new') }}>Connect MQTT</Button>}
    </div>
    {connections.isPending && <p role="status" className="text-sm">Loading MQTT connections…</p>}
    {connections.error && <p role="alert" className="text-sm text-destructive">Could not load MQTT connections.</p>}
    {saved && <p role="status" className="text-sm text-signal">MQTT connection saved.</p>}
    {editing !== null && <ConnectionForm key={editing === 'new' ? 'new' : editing.id}
      initial={editing === 'new' ? undefined : editing} cancel={() => setEditing(null)}
      saved={() => { setEditing(null); setSaved(true); void cache.invalidateQueries({ queryKey: key }) }} />}
    {connections.data?.length === 0 && editing === null && <p className="text-sm text-muted-foreground">No MQTT brokers connected.</p>}
    {connections.data?.map(connection => <article key={connection.id} className="space-y-3 rounded-lg border p-4">
      <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
        <div className="min-w-0 space-y-1">
          <h3 className="truncate text-sm font-medium">{connection.project}</h3>
          <p className="break-all text-sm text-muted-foreground">{connection.url}{connection.username && ` · ${connection.username}`}</p>
          <p className="break-all text-sm">{connection.topics.join(', ')}</p>
          <ConnectionState connection={connection} />
          <Missed connection={connection} />
          <p className="text-xs text-muted-foreground">Last successful check {new Date(connection.checkedAt).toLocaleString()}</p>
        </div>
        <Button variant="outline" type="button" disabled={editing !== null} onClick={() => { setSaved(false); setEditing(connection) }}>Edit connection</Button>
      </div>
      <Topics project={connection.project} messages={connection.messages} waiting={connection.waiting} />
    </article>)}
  </section>
}

function ConnectionState({ connection: { state } }: { connection: MqttConnection }) {
  if (!state) return <p className="text-sm text-muted-foreground">Not subscribed</p>
  return <>
    <p className={'text-sm ' + (state.state === 'connected' ? 'text-signal' : 'text-muted-foreground')}>{state.state === 'connected' ? 'Connected' : 'Reconnecting…'}</p>
    {state.error && <p className="text-sm text-destructive">{state.error}</p>}
  </>
}

function Missed({ connection }: { connection: MqttConnection }) {
  const missed = [...connection.messages, ...connection.waiting].filter(topic => topic.heartbeat?.status === 'missed').length
  return missed ? <p className="text-sm text-destructive">{missed} {missed === 1 ? 'topic' : 'topics'} missed the heartbeat</p> : null
}

/** Finds the n8n run whose custom data carries the message's event_id and opens it. */
function OpenRun({ project, message }: { project: string; message: MqttTopic }) {
  const navigate = useNavigate()
  const find = useMutation({
    mutationFn: () => api.flowRunByEvent(project, message.eventId!, message.at),
    onSuccess: ({ sourceId, runId }) => void navigate({ to: '/flows/$sourceId/runs/$runId', params: { sourceId, runId } }),
  })
  if (!message.eventId) return null
  return <span className="block">
    <Button type="button" size="sm" variant="outline" className="mt-1 font-sans" disabled={find.isPending} onClick={() => find.mutate()}>
      {find.isPending ? 'Looking for the run…' : 'Open run'}
    </Button>
    {find.error && <span role="alert" className="mt-1 block font-sans text-destructive">{find.error.message}</span>}
  </span>
}

function Topics({ project, messages, waiting }: { project: string; messages: MqttTopic[]; waiting: MqttConnection['waiting'] }) {
  if (!messages.length && !waiting.length) return <p className="text-sm text-muted-foreground">No messages yet.</p>
  const retained = <span title={`Retained — ${retainedNote}`} className="ml-2 inline-block whitespace-nowrap rounded border px-1.5 text-xs text-muted-foreground">Retained</span>
  return <div className="space-y-2">
    <ul className="divide-y text-sm sm:hidden">
      {messages.map(message => <li key={message.topic} className="space-y-0.5 py-2">
        <p className="break-all font-medium">{message.topic}{message.retained && retained}<Beat heartbeat={message.heartbeat} /></p>
        <p className="text-muted-foreground">{new Date(message.at).toLocaleString()} · {message.size} B</p>
        <p className="break-all font-mono text-xs">event_id {message.eventId ?? '—'} · trace_id {message.traceId ?? '—'}</p>
        <OpenRun key={message.eventId} project={project} message={message} />
      </li>)}
      {waiting.map(item => <li key={item.topic} className="space-y-0.5 py-2">
        <p className="break-all font-medium">{item.topic}<Beat heartbeat={item.heartbeat} /></p>
        <p className="text-muted-foreground">No message since subscribed</p>
      </li>)}
    </ul>
    <div className="hidden sm:block">
      <table className="w-full text-left text-sm">
        <thead className="text-xs text-muted-foreground">
          <tr><th className="py-1 pr-3 font-medium">Topic</th><th className="py-1 pr-3 font-medium">Last message</th><th className="py-1 pr-3 font-medium">event_id</th><th className="py-1 pr-3 font-medium">trace_id</th><th className="py-1 font-medium">Size</th></tr>
        </thead>
        <tbody>
          {messages.map(message => <tr key={message.topic} className="border-t align-top">
            <td className="break-all py-1.5 pr-3">{message.topic}{message.retained && retained}<Beat heartbeat={message.heartbeat} /></td>
            <td className="whitespace-nowrap py-1.5 pr-3">{new Date(message.at).toLocaleString()}</td>
            <td className="break-all py-1.5 pr-3 font-mono text-xs">{message.eventId ?? '—'}<OpenRun key={message.eventId} project={project} message={message} /></td>
            <td className="break-all py-1.5 pr-3 font-mono text-xs">{message.traceId ?? '—'}</td>
            <td className="whitespace-nowrap py-1.5">{message.size} B</td>
          </tr>)}
          {waiting.map(item => <tr key={item.topic} className="border-t align-top">
            <td className="break-all py-1.5 pr-3">{item.topic}<Beat heartbeat={item.heartbeat} /></td>
            <td className="py-1.5 pr-3 text-muted-foreground" colSpan={4}>No message since subscribed</td>
          </tr>)}
        </tbody>
      </table>
    </div>
    {messages.some(message => message.retained) && <p className="text-xs text-muted-foreground">Retained — {retainedNote}</p>}
  </div>
}

function ConnectionForm({ initial, cancel, saved }: { initial?: MqttConnection; cancel: () => void; saved: () => void }) {
  const [project, setProject] = useState(initial?.project ?? '')
  const [url, setUrl] = useState(initial?.url ?? '')
  const [username, setUsername] = useState(initial?.username ?? '')
  const [password, setPassword] = useState('')
  const [topics, setTopics] = useState(initial?.topics.join('\n') ?? '')
  const [heartbeats, setHeartbeats] = useState<MqttConnection['heartbeats']>(initial?.heartbeats ?? {})
  const [checkedAt, setCheckedAt] = useState<number>()
  const filters = [...new Set(topics.split('\n').map(line => line.trim()).filter(Boolean))]
  const watched = Object.fromEntries(Object.entries(heartbeats).filter(([filter]) => filters.includes(filter)))
  const target = { id: initial?.id, url: url.trim(), username: username.trim(), ...(password ? { password } : {}), topics: filters, heartbeats: watched }
  const passwordSaved = Boolean(initial && initial.url === target.url && initial.username === target.username)
  const test = useMutation({ mutationFn: api.testMqttConnection, onSuccess: data => setCheckedAt(data.checkedAt) })
  const save = useMutation({ mutationFn: api.saveMqttConnection, onSuccess: saved })
  const busy = test.isPending || save.isPending
  const canTest = Boolean(target.url && filters.length && (!target.username || password || passwordSaved))
  const changed = (set: (value: string) => void) => (value: string) => { set(value); setCheckedAt(undefined); test.reset(); save.reset() }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (checkedAt && project.trim() && !busy) save.mutate({ ...target, project })
  }

  return <form className="space-y-4 rounded-lg border p-4" onSubmit={submit}>
    <fieldset disabled={busy} className="grid gap-4 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Project ID
        <input className={input} value={project} onChange={event => setProject(event.target.value)} required autoComplete="off" placeholder="predictboard" pattern="[A-Za-z0-9][A-Za-z0-9._\-]{0,99}" />
        <span className="text-xs text-muted-foreground">Use the same ID as your application in Observer.</span>
      </label>
      <label className="grid gap-1 text-sm">Broker URL
        <input className={input} required value={url} onChange={event => changed(setUrl)(event.target.value)} placeholder="mqtt://broker.example:1883" autoComplete="off" />
        <span className="text-xs text-muted-foreground">mqtt:// or mqtts://, without a username or path.</span>
      </label>
      <label className="grid gap-1 text-sm">Username
        <input className={input} value={username} onChange={event => changed(setUsername)(event.target.value)} autoComplete="off" placeholder="Leave empty for an open broker" />
      </label>
      <label className="grid gap-1 text-sm">Password
        <input className={input} type="password" autoComplete="new-password" value={password} onChange={event => changed(setPassword)(event.target.value)}
          placeholder={passwordSaved ? 'Password saved · enter a replacement' : 'Password of this broker user'} />
      </label>
      <label className="grid gap-1 text-sm sm:col-span-2">Topic filters
        <textarea className="min-h-20 w-full rounded-md border bg-background px-3 py-2 font-mono text-sm" required value={topics} onChange={event => changed(setTopics)(event.target.value)} placeholder="devices/+/events" />
        <span className="text-xs text-muted-foreground">One per line. + matches one level, # the rest. The user needs read access to each filter.</span>
      </label>
      {filters.length > 0 && <div className="space-y-2 sm:col-span-2">
        <p className="text-sm">Heartbeat <span className="text-xs text-muted-foreground">· flag a topic that sends no live message for longer than this</span></p>
        {filters.map(filter => <label key={filter} className="flex flex-wrap items-center justify-between gap-2 text-sm">
          <code className="break-all text-xs">{filter}</code>
          <select className={input + ' w-auto'} aria-label={`Expected every, ${filter}`} value={watched[filter] ?? ''} onChange={event => {
            const seconds = intervals.find(([value]) => String(value) === event.target.value)?.[0]
            setHeartbeats(previous => {
              const { [filter]: _removed, ...rest } = previous
              return seconds ? { ...rest, [filter]: seconds } : rest
            })
          }}>
            <option value="">Off</option>
            {intervals.map(([value, label]) => <option key={value} value={value}>Expected every {label}</option>)}
          </select>
        </label>)}
      </div>}
    </fieldset>
    <Button type="button" variant="outline" disabled={!canTest || busy} onClick={() => { setCheckedAt(undefined); save.reset(); test.mutate(target) }}>
      {test.isPending ? 'Checking the broker…' : 'Test connection'}
    </Button>
    {test.error && <p role="alert" className="text-sm text-destructive">{test.error.message}</p>}
    {checkedAt && <p role="status" className="text-sm text-signal">Connected and subscribed to {filters.length} {filters.length === 1 ? 'filter' : 'filters'} · checked {new Date(checkedAt).toLocaleTimeString()}</p>}
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={!checkedAt || !project.trim() || busy}>{save.isPending ? 'Saving…' : 'Save connection'}</Button>
      <Button type="button" variant="ghost" disabled={busy} onClick={cancel}>Cancel</Button>
    </div>
  </form>
}
