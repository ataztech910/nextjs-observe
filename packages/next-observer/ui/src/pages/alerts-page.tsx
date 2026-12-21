import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type AlertDelivery, type AlertSettingsView } from '@/api'
import { PageHeader } from '@/components/page-header'
import { Button } from '@/components/ui/button'

const key = ['alerts'] as const
const control = 'h-9 w-full rounded-md border bg-background px-3 text-sm'
const statusLabel = {
  sending: 'Sending', sent: 'Sent', failed: 'Failed', unconfirmed: 'Unconfirmed', skipped: 'Skipped',
} satisfies Record<AlertDelivery['status'], string>
const sourceLabel = {
  incident: 'Incident', external: 'External', test: 'Test',
} satisfies Record<AlertDelivery['source'], string>

export function AlertsPage() {
  const owner = useQuery({ queryKey: ['owner-session'], queryFn: api.ownerStatus, retry: false })
  const access = Boolean(owner.data?.enabled && owner.data.email)
  const alert = useQuery({ queryKey: key, queryFn: api.alerts, enabled: access, retry: false, refetchInterval: 3000 })

  return <div className="space-y-5">
    <PageHeader title="Alerts" />
    {alert.data ? <>
      <TelegramForm initial={alert.data.settings} />
      <section className="space-y-4 rounded-xl border bg-card p-5">
        <h2 className="text-lg font-semibold">Delivery history</h2>
        {alert.data.deliveries.length === 0 ? <p className="text-sm text-muted-foreground">No deliveries recorded.</p> :
          <div className="overflow-x-auto">
            <table className="w-full text-left text-sm">
              <thead className="text-muted-foreground"><tr>{['Time', 'Source', 'Alert', 'Status', 'Details'].map(text =>
                <th scope="col" key={text} className="p-2 font-medium whitespace-nowrap">{text}</th>,
              )}</tr></thead>
              <tbody>{alert.data.deliveries.map(delivery => <tr key={delivery.id} className="border-t">
                <td className="p-2 whitespace-nowrap">{new Date(delivery.startedAt).toLocaleString()}</td>
                <td className="p-2">{sourceLabel[delivery.source]}</td>
                <td className="p-2 break-words">{delivery.title}</td>
                <td className={`p-2 font-medium ${delivery.status === 'sent' ? 'text-signal' : delivery.status === 'failed' ? 'text-destructive' : ''}`}>{statusLabel[delivery.status]}</td>
                <td className="p-2 text-muted-foreground">{delivery.detail ?? (delivery.messageId !== null ? `Telegram message ${delivery.messageId}` : '—')}</td>
              </tr>)}</tbody>
            </table>
          </div>}
      </section>
    </> : <p role={alert.error ? 'alert' : 'status'} className="text-sm text-muted-foreground">
      {alert.error ? 'Could not load alert settings.' : access || owner.isPending ? 'Loading alert settings…' : 'Alerts requires owner access.'}
    </p>}
  </div>
}

function TelegramForm({ initial }: { initial: AlertSettingsView }) {
  const cache = useQueryClient()
  const [enabled, setEnabled] = useState(initial.enabled)
  const [removeToken, setRemoveToken] = useState(false)
  const save = useMutation({
    mutationFn: api.saveAlertSettings,
    onSuccess: () => { void cache.invalidateQueries({ queryKey: key }) },
  })
  const test = useMutation({
    mutationFn: api.testAlert,
    onSettled: () => { void cache.invalidateQueries({ queryKey: key }) },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = event.currentTarget
    const values = new FormData(form)
    const token = String(values.get('botToken') ?? '').trim()
    const chatId = String(values.get('chatId') ?? '').trim()
    test.reset()
    save.mutate({
      enabled, incidents: values.has('incidents'), external: values.has('external'), chatId,
      ...(removeToken ? { botToken: null } : token ? { botToken: token } : {}),
    }, {
      onSuccess: data => {
        cache.setQueryData<Awaited<ReturnType<typeof api.alerts>>>(key, previous => previous && { ...previous, settings: data })
        setRemoveToken(false)
        const field = form.elements.namedItem('botToken')
        if (field instanceof HTMLInputElement) field.value = ''
      },
    })
  }

  return <form className="space-y-4 rounded-xl border bg-card p-5" onSubmit={submit}>
    <h2 className="text-lg font-semibold">Telegram</h2>
    <fieldset disabled={save.isPending || test.isPending} className="grid gap-3 sm:grid-cols-2">
      <label className="grid gap-1 text-sm">Bot token
        <input name="botToken" type="password" autoComplete="new-password" className={control} disabled={removeToken}
          placeholder={initial.hasBotToken ? 'Token saved · enter a replacement' : 'Enter bot token'} />
      </label>
      <label className="grid gap-1 text-sm">Chat ID
        <input name="chatId" autoComplete="off" className={control} defaultValue={initial.chatId} placeholder="-1001234567890 or @channel" />
      </label>
      {initial.hasBotToken && !enabled && <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={removeToken} onChange={event => setRemoveToken(event.target.checked)} /> Remove saved bot token
      </label>}
      <label className="flex items-center gap-2 text-sm sm:col-span-2">
        <input type="checkbox" checked={enabled} onChange={event => { setEnabled(event.target.checked); if (event.target.checked) setRemoveToken(false) }} />
        Enable Telegram notifications
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input name="incidents" type="checkbox" defaultChecked={initial.incidents} /> Observer incidents
      </label>
      <label className="flex items-center gap-2 text-sm">
        <input name="external" type="checkbox" defaultChecked={initial.external} disabled={!initial.externalAvailable} />
        External alerts from apps with an ingest key
      </label>
    </fieldset>
    {!initial.externalAvailable && <p className="text-sm text-muted-foreground">Set an Observer ingest key to receive external alerts.</p>}
    {save.error && <p role="alert" className="text-sm text-destructive">{save.error.message}</p>}
    {save.isSuccess && <p role="status" className="text-sm text-signal">Alert settings saved.</p>}
    {test.error && <p role="alert" className="text-sm text-destructive">{test.error.message}</p>}
    {test.data && <p role="status" className="text-sm">{statusLabel[test.data.status]}{test.data.detail ? ` · ${test.data.detail}` : ''}</p>}
    <div className="flex flex-wrap gap-2">
      <Button type="submit" disabled={save.isPending || test.isPending}>{save.isPending ? 'Saving…' : 'Save settings'}</Button>
      <Button type="button" variant="outline" disabled={!initial.hasBotToken || !initial.chatId || save.isPending || test.isPending} onClick={() => test.mutate()}>
        {test.isPending ? 'Sending…' : 'Send test notification'}
      </Button>
    </div>
  </form>
}
