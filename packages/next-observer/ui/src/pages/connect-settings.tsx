import { useState } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api, type ConnectSettingsView } from '@/api'
import { Button } from '@/components/ui/button'
import { copyText } from '@/components/copy-prompt'

const panel = 'space-y-4 rounded-xl border bg-card p-5'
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
  const variables = `OBSERVE_ENDPOINT=${view.endpoint}\nOBSERVE_API_KEY=<the value of OBSERVE_API_KEY>`
  const time = (ms: number) => new Date(ms).toLocaleString()
  return <>
    <section className={panel}>
      <div>
        <h2 className="text-lg font-semibold">Address</h2>
        <p className="text-sm text-muted-foreground">Set these in your app’s environment and redeploy it. The key is the value this observer was given in <code>OBSERVE_API_KEY</code>.</p>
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
      <p className="text-sm">{view.ingestKey ? 'Set: telemetry without this key is refused.' : 'Not set: anyone who reaches this observer can send telemetry.'}</p>
      <p className="text-sm">Last rejected request: {view.rejected ? `${time(view.rejected.at)}, ${reasons[view.rejected.reason]}` : 'none'}</p>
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
