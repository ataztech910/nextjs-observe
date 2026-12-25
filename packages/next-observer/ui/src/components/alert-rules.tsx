import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api, type AlertRule, type AlertRuleInput, type FlowSource, type MqttConnection } from '@/api'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'

const control = 'h-9 w-full rounded-md border bg-background px-3 text-sm'
const fields = 'grid gap-1 text-sm'
const incidentLabels = {
  high_error_rate: 'High error rate', high_latency: 'High latency', no_traffic: 'No traffic',
  data_integrity: 'Data integrity failure', check_failed: 'Synthetic check failed',
} as const
const sourceLabels = { incident: 'Observer incident', external: 'External event', goal: 'Goal below target', flow: 'n8n workflow failed', heartbeat: 'MQTT heartbeat missed' } as const

export function AlertRulesPanel({ rules, goalsAvailable, externalAvailable }: {
  rules: AlertRule[]; goalsAvailable: boolean; externalAvailable: boolean
}) {
  const cache = useQueryClient()
  const [editor, setEditor] = useState<AlertRule | 'new'>()
  const [dialog, confirm] = useConfirm()
  const goals = useQuery({ queryKey: ['alert-goals'], queryFn: () => api.goals(), enabled: goalsAvailable })
  const flows = useQuery({ queryKey: ['flow-sources'], queryFn: api.flowSources, retry: false })
  const brokers = useQuery({ queryKey: ['mqtt-connections'], queryFn: api.mqttConnections, retry: false })
  const mutate = useMutation({
    mutationFn: api.changeAlertRule,
    onSuccess: response => {
      cache.setQueryData<Awaited<ReturnType<typeof api.alerts>>>(['alerts'], previous => previous && { ...previous, rules: response })
      void cache.invalidateQueries({ queryKey: ['alerts'] })
    },
  })

  function description(rule: AlertRule) {
    const { condition } = rule
    if (condition.kind === 'incident') return [
      condition.event ? incidentLabels[condition.event] : 'All incidents',
      condition.severity === 'critical' ? 'Critical only' : undefined,
      condition.service,
    ].filter(Boolean).join(' · ')
    if (condition.kind === 'external') return condition.app ?? 'All external applications'
    if (condition.kind === 'flow') {
      const source = flows.data?.find(item => item.id === condition.sourceId)
      const workflow = source?.workflows.find(item => item.id === condition.workflowId)
      return [source ? `${source.project} · ${source.label}` : 'Unavailable n8n instance', workflow?.name ?? condition.workflowId ?? 'All monitored workflows'].join(' · ')
    }
    if (condition.kind === 'heartbeat') {
      const broker = brokers.data?.find(item => item.id === condition.connectionId)
      return [broker ? `${broker.project} · ${broker.url}` : 'Unavailable MQTT broker', condition.filter ?? 'All filters with a heartbeat'].join(' · ')
    }
    const goal = goals.data?.find(entry => entry.id === condition.goalId)
    return `${goal?.name ?? condition.goalId} · below ${condition.below}${condition.metric === 'conversion' ? '%' : ' conversions'} in ${condition.window}`
  }

  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <div className="flex items-center justify-between gap-3">
      <h2 className="text-lg font-semibold">Alert rules</h2>
      <Button type="button" onClick={() => { mutate.reset(); setEditor('new') }}>Add rule</Button>
    </div>
    {mutate.error && <p role="alert" className="text-sm text-destructive">{mutate.error.message}</p>}
    {editor && <RuleEditor key={editor === 'new' ? 'new' : editor.id} rule={editor === 'new' ? undefined : editor}
      goals={goals.data ?? []} goalsAvailable={goalsAvailable} externalAvailable={externalAvailable}
      flows={flows.data ?? []} brokers={brokers.data ?? []} saving={mutate.isPending} close={() => { mutate.reset(); setEditor(undefined) }}
      save={rule => mutate.mutate(editor === 'new' ? { action: 'create', rule } : { action: 'update', id: editor.id, rule },
        { onSuccess: () => setEditor(undefined) })} />}
    {rules.length ? <ul className="divide-y border-y">{rules.map(rule => <li key={rule.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
      <div className="min-w-0">
        <p className="break-words text-sm font-medium">{rule.name}</p>
        <p className="text-xs text-muted-foreground">
          {description(rule)} · {rule.enabled ? 'Active' : 'Paused'}{rule.cooldownMinutes ? ` · ${rule.cooldownMinutes} min between alerts` : ''}
        </p>
      </div>
      <div className="flex gap-2">
        <Button type="button" size="sm" variant="outline" disabled={mutate.isPending} onClick={() => { mutate.reset(); setEditor(rule) }}>Edit</Button>
        <Button type="button" size="sm" variant="outline" disabled={mutate.isPending}
          onClick={() => mutate.mutate({ action: 'setEnabled', id: rule.id, enabled: !rule.enabled })}>{rule.enabled ? 'Pause' : 'Resume'}</Button>
        <Button type="button" size="sm" variant="ghost" disabled={mutate.isPending} onClick={async () => {
          if (await confirm({ title: `Delete “${rule.name}”?`, action: 'Delete rule' })) {
            mutate.mutate({ action: 'delete', id: rule.id }, { onSuccess: () => {
              if (editor !== 'new' && editor?.id === rule.id) setEditor(undefined)
            } })
          }
        }}>Delete</Button>
      </div>
    </li>)}</ul> : <p className="text-sm text-muted-foreground">No alert rules. Add a rule to choose when Observer sends a notification.</p>}
    {dialog}
  </section>
}

function RuleEditor({ rule, goals, goalsAvailable, externalAvailable, flows, brokers, saving, save, close }: {
  rule?: AlertRule; goals: { id: string; name: string; app: string }[]; goalsAvailable: boolean; externalAvailable: boolean
  flows: FlowSource[]; brokers: MqttConnection[]; saving: boolean; save: (rule: AlertRuleInput) => void; close: () => void
}) {
  const condition = rule?.condition
  const [kind, setKind] = useState<AlertRuleInput['condition']['kind']>(condition?.kind ?? 'incident')
  const savedFlow = condition?.kind === 'flow' ? condition : undefined
  const [flowSource, setFlowSource] = useState(savedFlow?.sourceId ?? '')
  const workflows = flows.find(source => source.id === flowSource)?.workflows ?? []
  const savedBeat = condition?.kind === 'heartbeat' ? condition : undefined
  const [brokerId, setBrokerId] = useState(savedBeat?.connectionId ?? '')
  const watched = Object.keys(brokers.find(broker => broker.id === brokerId)?.heartbeats ?? {}).sort((a, b) => a.localeCompare(b))
  const [metric, setMetric] = useState<'converted' | 'conversion'>(condition?.kind === 'goal' ? condition.metric : 'converted')
  const savedService = condition?.kind === 'incident' ? condition.service : undefined
  const [serviceChoice, setServiceChoice] = useState(savedService ? `service:${savedService}` : 'all')
  const services = useQuery({ queryKey: ['services'], queryFn: api.services, enabled: kind === 'incident', retry: false })
  const names = [...new Set([...(services.data ?? []).map(service => service.name), ...(savedService ? [savedService] : [])])]
    .filter(name => name.length > 0 && name.length <= 120)
    .sort((a, b) => a.localeCompare(b))
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const values = new FormData(event.currentTarget)
    const value = (key: string) => String(values.get(key) ?? '').trim()
    const base = { name: value('name'), enabled: values.has('enabled'), cooldownMinutes: Number(value('cooldown')) }
    if (kind === 'incident') save({ ...base, condition: {
      kind, event: (value('event') || undefined) as keyof typeof incidentLabels | undefined,
      severity: value('severity') === 'critical' ? 'critical' : undefined,
      service: serviceChoice === 'manual' ? value('service') || undefined
        : serviceChoice.startsWith('service:') ? serviceChoice.slice('service:'.length) : undefined,
    } })
    if (kind === 'external') save({ ...base, condition: { kind, app: value('app') || undefined } })
    if (kind === 'flow') save({ ...base, condition: { kind, sourceId: flowSource, workflowId: value('workflow') || undefined } })
    if (kind === 'heartbeat') save({ ...base, condition: { kind, connectionId: brokerId, filter: value('filter') || undefined } })
    if (kind === 'goal') save({ ...base, condition: {
      kind, goalId: value('goal'), metric, below: Number(value('below')), minVisits: Number(value('minVisits')),
      window: value('window') as '1h' | '24h' | '7d',
    } })
  }

  return <form className="space-y-4 rounded-lg border bg-background p-4" onSubmit={submit}>
    <h3 className="text-sm font-semibold">{rule ? 'Edit rule' : 'New rule'}</h3>
    <fieldset disabled={saving} className="grid gap-3 sm:grid-cols-2">
      <label className={fields}>Rule name<input name="name" className={control} required maxLength={100} defaultValue={rule?.name} /></label>
      <label className={fields}>Trigger
        <select className={control} value={kind} onChange={event => setKind(event.target.value as typeof kind)}>
          {Object.entries(sourceLabels).map(([key, label]) => <option key={key} value={key}
            disabled={key === 'external' && !externalAvailable || key === 'goal' && !goalsAvailable || key === 'flow' && !flows.length && !savedFlow
              || key === 'heartbeat' && !brokers.length && !savedBeat}>{label}</option>)}
        </select>
      </label>
      {kind === 'incident' && <>
        <label className={fields}>Incident type<select className={control} name="event" defaultValue={condition?.kind === 'incident' ? condition.event : ''}>
          <option value="">All incidents</option>
          {Object.entries(incidentLabels).map(([key, label]) => <option key={key} value={key}>{label}</option>)}
        </select></label>
        <label className={fields}>Severity<select className={control} name="severity" defaultValue={condition?.kind === 'incident' ? condition.severity : ''}>
          <option value="">Warning and critical</option><option value="critical">Critical only</option>
        </select></label>
        <label className={fields}>Service
          <select className={control} value={serviceChoice} onChange={event => setServiceChoice(event.target.value)}>
            <option value="all">All services</option>
            {names.map(name => <option key={name} value={`service:${name}`}>{name}{name === savedService && services.data && !services.data.some(service => service.name === name) ? ' (saved)' : ''}</option>)}
            <option value="manual">Enter a service name</option>
          </select>
          {services.isPending ? <span className="text-xs text-muted-foreground">Loading services from traces…</span>
            : services.isError ? <span className="text-xs text-muted-foreground">Could not load services from traces.</span>
            : !names.length ? <span className="text-xs text-muted-foreground">No services have sent traces yet.</span> : null}
        </label>
        {serviceChoice === 'manual' && <label className={fields}>Service name
          <input className={control} name="service" maxLength={120} required placeholder="Exact service.name from the trace" />
        </label>}
      </>}
      {kind === 'external' && <label className={fields}>Application ID<input className={control} name="app" maxLength={100}
        pattern="[A-Za-z0-9][A-Za-z0-9._\-]*" placeholder="All external applications" defaultValue={condition?.kind === 'external' ? condition.app : ''} /></label>}
      {kind === 'flow' && <>
        <label className={fields}>n8n instance<select aria-label="n8n instance" className={control} value={flowSource} onChange={event => setFlowSource(event.target.value)} required>
          <option value="">Choose an instance</option>
          {savedFlow && !flows.some(source => source.id === savedFlow.sourceId) && <option value={savedFlow.sourceId}>Unavailable n8n instance</option>}
          {flows.map(source => <option key={source.id} value={source.id}>{source.project} · {source.label}</option>)}
        </select></label>
        <label className={fields}>Workflow<select aria-label="Workflow" key={flowSource} className={control} name="workflow" disabled={!flowSource}
          defaultValue={flowSource === savedFlow?.sourceId ? savedFlow?.workflowId ?? '' : ''}>
          <option value="">All monitored workflows</option>
          {savedFlow?.workflowId && flowSource === savedFlow.sourceId && !workflows.some(workflow => workflow.id === savedFlow.workflowId) &&
            <option value={savedFlow.workflowId}>Unavailable workflow</option>}
          {workflows.map(workflow => <option key={workflow.id} value={workflow.id}>{workflow.name}</option>)}
        </select></label>
      </>}
      {kind === 'heartbeat' && <>
        <label className={fields}>MQTT broker<select aria-label="MQTT broker" className={control} value={brokerId} onChange={event => setBrokerId(event.target.value)} required>
          <option value="">Choose a broker</option>
          {savedBeat && !brokers.some(broker => broker.id === savedBeat.connectionId) && <option value={savedBeat.connectionId}>Unavailable MQTT broker</option>}
          {brokers.map(broker => <option key={broker.id} value={broker.id}>{broker.project} · {broker.url}</option>)}
        </select></label>
        <label className={fields}>Topic filter<select aria-label="Topic filter" key={brokerId} className={control} name="filter" disabled={!brokerId}
          defaultValue={brokerId === savedBeat?.connectionId ? savedBeat?.filter ?? '' : ''}>
          <option value="">All filters with a heartbeat</option>
          {savedBeat?.filter && brokerId === savedBeat.connectionId && !watched.includes(savedBeat.filter) &&
            <option value={savedBeat.filter}>{savedBeat.filter} (no heartbeat)</option>}
          {watched.map(filter => <option key={filter} value={filter}>{filter}</option>)}
        </select></label>
      </>}
      {kind === 'goal' && <>
        <label className={fields}>Goal<select className={control} name="goal" required defaultValue={condition?.kind === 'goal' ? condition.goalId : ''}>
          <option value="">Choose a goal</option>
          {condition?.kind === 'goal' && !goals.some(goal => goal.id === condition.goalId) && <option value={condition.goalId}>{condition.goalId}</option>}
          {goals.map(goal => <option key={goal.id} value={goal.id}>{goal.app} · {goal.name}</option>)}
        </select></label>
        <label className={fields}>Metric<select className={control} value={metric} onChange={event => setMetric(event.target.value as typeof metric)}>
          <option value="converted">Converted visits</option><option value="conversion">Conversion rate (%)</option>
        </select></label>
        <label className={fields}>Alert when below<input key={metric} className={control} name="below" type="number" min="0"
          max={metric === 'conversion' ? 100 : 1000000} step={metric === 'conversion' ? 'any' : '1'} required
          defaultValue={condition?.kind === 'goal' && condition.metric === metric ? condition.below : undefined} /></label>
        <label className={fields}>Rolling window<select className={control} name="window" defaultValue={condition?.kind === 'goal' ? condition.window : '24h'}>
          <option value="1h">Last hour</option><option value="24h">Last 24 hours</option><option value="7d">Last 7 days</option>
        </select></label>
        <label className={fields}>Minimum visits<input className={control} name="minVisits" type="number" min="0" max="1000000"
          required defaultValue={condition?.kind === 'goal' ? condition.minVisits : 1} /></label>
      </>}
      <label className={fields}>Minimum time between alerts (minutes)<input className={control} name="cooldown" type="number" min="0" max="1440"
        required defaultValue={rule?.cooldownMinutes ?? 0} /></label>
      <label className="flex items-center gap-2 text-sm"><input name="enabled" type="checkbox" defaultChecked={rule?.enabled ?? true} /> Active</label>
    </fieldset>
    {kind === 'goal' && <p className="text-xs text-muted-foreground">Observer checks once a minute and alerts again after the goal recovers and falls below the threshold.</p>}
    {kind === 'heartbeat' && <p className="text-xs text-muted-foreground">Observer checks every 15 seconds and sends one message for each silence: a topic alerts again only after a new live message and a new miss. Set the intervals in Settings → Integrations.</p>}
    <div className="flex gap-2">
      <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save rule'}</Button>
      <Button type="button" variant="outline" onClick={close}>Cancel</Button>
    </div>
  </form>
}
