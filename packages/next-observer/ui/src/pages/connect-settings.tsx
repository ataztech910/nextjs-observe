import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type ConnectSettingsView } from '@/api'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'
import { copyText } from '@/components/copy-prompt'
import { appVariables } from '@/lib/connect'

const panel = 'space-y-4 rounded-xl border bg-card p-5'
const input = 'h-9 w-full rounded-md border bg-background px-3 text-sm'
/** A service whose last span is younger than this is still sending. */
const RECEIVING_MS = 5 * 60_000
const reasons = { missing: 'no key', wrong: 'wrong key' } satisfies Record<NonNullable<ConnectSettingsView['rejected']>['reason'], string>

export function ConnectSettingsPanel() {
  const view = useQuery({ queryKey: ['connect-settings'], queryFn: api.connectSettings, refetchInterval: 10_000, retry: false })
  if (!view.data) return <p role="status">{view.error ? 'Connection status requires owner access.' : 'Loading connection status…'}</p>
  return <ConnectView view={view.data} />
}

function ConnectView({ view }: { view: ConnectSettingsView }) {
  const [copied, setCopied] = useState<boolean>()
  const [newKey, setNewKey] = useState<string>()
  const variables = appVariables(view.endpoint, newKey)
  const time = (ms: number) => new Date(ms).toLocaleString()
  return <>
    <section className={panel}>
      <div>
        <h2 className="text-lg font-semibold">Address</h2>
        <p className="text-sm text-muted-foreground">Set these in your app’s environment and redeploy it. The key is one created below, or the value this observer was given in <code>OBSERVE_API_KEY</code>.</p>
      </div>
      <pre aria-label="App variables" className="overflow-auto rounded bg-background p-3 font-mono text-xs">{variables}</pre>
      <div className="flex items-center gap-3">
        <Button type="button" variant="outline" onClick={() => void copyText(variables).then(setCopied)}>Copy variables</Button>
        {copied === true && <p role="status" className="text-sm text-signal">Copied.</p>}
        {copied === false && <p role="alert" className="text-sm text-destructive">Clipboard unavailable. Select the text and copy it manually.</p>}
      </div>
    </section>
    <section className={panel}>
      <h2 className="text-lg font-semibold">Ingest key</h2>
      <p className="text-sm">{view.ingestKey ? 'Set: telemetry without a valid key is refused.' : 'Not set: anyone who reaches this observer can send telemetry.'}</p>
      <p className="text-sm">Last rejected request: {view.rejected ? `${time(view.rejected.at)}, ${reasons[view.rejected.reason]}` : 'none'}</p>
      <IngestKeys newKey={newKey} onCreated={setNewKey} />
    </section>
    <section className={panel}>
      <h2 className="text-lg font-semibold">Telemetry from your app</h2>
      {view.services.length === 0 ? <p className="text-sm text-muted-foreground">No telemetry yet.</p>
        : <ul aria-label="Services" className="divide-y border-y">{view.services.map(service => {
          const receiving = Date.now() - service.lastSeenMs < RECEIVING_MS
          return <li key={service.name} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{service.name}</p>
              <p className="text-xs text-muted-foreground">{service.spanCount.toLocaleString()} spans</p>
            </div>
            <p className={'text-sm ' + (receiving ? 'text-signal' : 'text-muted-foreground')}>{receiving ? 'Receiving' : `Quiet since ${time(service.lastSeenMs)}`}</p>
          </li>
        })}</ul>}
    </section>
  </>
}

/** Keys created here: the new one is shown once, in this page's state only; the list never has a token. */
function IngestKeys({ newKey, onCreated }: { newKey?: string; onCreated: (token?: string) => void }) {
  const [copied, setCopied] = useState<boolean>()
  /** The id of the key shown once: revoking another key keeps it on screen, revoking this one takes it away. */
  const [newId, setNewId] = useState<string>()
  const [dialog, confirm] = useConfirm()
  const cache = useQueryClient()
  const keys = useQuery({ queryKey: ['ingest-keys'], queryFn: api.ingestKeys, retry: false })
  const mutation = useMutation({
    mutationFn: api.changeIngestKey,
    onSuccess: ({ token, ...result }) => {
      const before = new Set(keys.data?.keys.map(key => key.id))
      cache.setQueryData(['ingest-keys'], result)
      void cache.invalidateQueries({ queryKey: ['connect-settings'] })
      if (token) {
        onCreated(token)
        setNewId(result.keys.find(key => !before.has(key.id))?.id)
        setCopied(undefined)
      }
    },
  })
  if (keys.isError) return null
  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    mutation.mutate({ action: 'create', label: String(new FormData(form).get('label')) }, { onSuccess: () => form.reset() })
  }
  return <div className="space-y-3 border-t pt-4">
    <form onSubmit={create} className="flex flex-wrap items-end gap-2">
      <label className="grid min-w-0 flex-1 gap-1 text-sm">Key label
        <input className={input} name="label" required maxLength={80} placeholder="Shop on Vercel" disabled={mutation.isPending} />
      </label>
      <Button type="submit" disabled={mutation.isPending}>Create key</Button>
    </form>
    {newKey && <div className="space-y-2 rounded-lg border border-signal/40 bg-signal/5 p-4">
      <label htmlFor="ingest-key-token" className="block text-sm font-medium">New ingest key</label>
      <p className="text-xs text-muted-foreground">Copy it now: Observer shows this key once. It is in the variables above until you leave this page.</p>
      <div className="flex gap-2">
        <input id="ingest-key-token" type="password" autoComplete="off" readOnly className={input + ' font-mono'} value={newKey} onFocus={event => event.currentTarget.select()} />
        <Button type="button" variant="outline" onClick={() => void copyText(newKey).then(setCopied)}>Copy key</Button>
      </div>
      {copied === true && <p role="status" className="text-sm text-signal">Copied.</p>}
      {copied === false && <p role="alert" className="text-sm text-destructive">Clipboard unavailable. Select the field and copy it manually.</p>}
    </div>}
    {mutation.error && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}
    {keys.data && keys.data.keys.length > 0 && <ul aria-label="Ingest keys" className="divide-y border-y">{keys.data.keys.map(key => (
      <li key={key.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
        <div className="min-w-0">
          <p className="break-words text-sm font-medium">{key.label}</p>
          <p className="text-xs text-muted-foreground">Created {new Date(key.createdAt).toLocaleDateString()}</p>
        </div>
        <Button type="button" size="sm" variant="outline" disabled={mutation.isPending} onClick={async () => {
          if (await confirm({
            title: `Revoke “${key.label}”?`, action: 'Revoke key',
            body: 'Apps that send this key are refused. With no key left, and no OBSERVE_API_KEY, telemetry is accepted without a key again.',
          })) mutation.mutate({ action: 'revoke', id: key.id }, { onSuccess: () => { if (key.id === newId) onCreated(undefined) } })
        }}>Revoke</Button>
      </li>
    ))}</ul>}
    {dialog}
  </div>
}
