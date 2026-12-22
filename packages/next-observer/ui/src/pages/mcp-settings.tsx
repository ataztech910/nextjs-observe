import { useState, type FormEvent } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { useConfirm } from '@/components/ui/confirm'

const key = ['mcp-settings'] as const
const input = 'h-9 w-full rounded-md border bg-background px-3 text-sm'

export function McpSettingsPanel() {
  const [open, setOpen] = useState(false)
  const [token, setToken] = useState<string>()
  const [copied, setCopied] = useState<string>()
  const [copyError, setCopyError] = useState(false)
  const [dialog, confirm] = useConfirm()
  const cache = useQueryClient()
  const settings = useQuery({ queryKey: key, queryFn: api.mcpSettings, enabled: open, retry: false })
  const sources = useQuery({ queryKey: ['flow-sources'], queryFn: api.flowSources, enabled: open, retry: false })
  const projects = [...new Set((sources.data ?? []).map(source => source.project))]
  const mutation = useMutation({
    mutationFn: api.changeMcpKey,
    onSuccess: ({ token, ...result }) => {
      cache.setQueryData(key, result)
      setToken(token)
      setCopied(undefined)
      setCopyError(false)
    },
  })

  function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const form = new FormData(event.currentTarget)
    mutation.mutate({ action: 'create', label: String(form.get('label')), project: String(form.get('project')) })
  }

  async function copy(value: string, label: string) {
    try {
      await navigator.clipboard.writeText(value)
      setCopied(label)
      setCopyError(false)
    } catch { setCopyError(true) }
  }

  return <section className="space-y-4 rounded-xl border bg-card p-5">
    <div className="flex flex-wrap items-start justify-between gap-3">
      <div>
        <h2 className="text-lg font-semibold">Observer MCP</h2>
        <p className="text-sm text-muted-foreground">Let an assistant read workflow data in one project.</p>
      </div>
      <Button type="button" aria-expanded={open} aria-controls="observer-mcp-settings" onClick={() => {
        setOpen(!open)
        setToken(undefined)
        setCopied(undefined)
        setCopyError(false)
        mutation.reset()
      }}>{open ? 'Close assistant setup' : 'Connect an assistant'}</Button>
    </div>

    {open && <div id="observer-mcp-settings" className="space-y-4">
      {(settings.isPending || sources.isPending) && <p role="status" className="text-sm">Loading assistant setup…</p>}
      {(settings.isError || sources.isError) && <p role="alert" className="text-sm text-destructive">Could not load assistant setup.</p>}
      {settings.data && <>
        <div className="space-y-2 rounded-lg border p-4">
          <label htmlFor="observer-mcp-endpoint" className="block text-sm font-medium">MCP endpoint</label>
          <div className="flex gap-2">
            <input id="observer-mcp-endpoint" readOnly className={input + ' font-mono'} value={settings.data.endpoint} onFocus={event => event.currentTarget.select()} />
            <Button type="button" variant="outline" onClick={() => void copy(settings.data.endpoint, 'Endpoint')}>Copy endpoint</Button>
          </div>
          <p className="text-xs text-muted-foreground">Streamable HTTP with a project-scoped bearer token.</p>
          <details className="text-sm">
            <summary className="cursor-pointer">Codex setup</summary>
            <p className="mt-2 text-xs text-muted-foreground">Set <code>OBSERVER_MCP_TOKEN</code> in the environment where Codex runs, then register the endpoint.</p>
            <pre className="mt-2 overflow-auto rounded bg-background p-2 text-xs">codex mcp add observer --url {settings.data.endpoint} --bearer-token-env-var OBSERVER_MCP_TOKEN</pre>
          </details>
        </div>

        {projects.length > 0 ? <form onSubmit={create} className="space-y-3 rounded-lg border p-4">
          <fieldset disabled={mutation.isPending} className="grid gap-3 sm:grid-cols-2">
            <label className="grid gap-1 text-sm">Project
              <select aria-label="Project" className={input} name="project" required defaultValue={projects.length === 1 ? projects[0] : ''}>
                <option value="">Choose a project</option>
                {projects.map(project => <option key={project} value={project}>{project}</option>)}
              </select>
            </label>
            <label className="grid gap-1 text-sm">Key label
              <input className={input} name="label" required maxLength={80} placeholder="Laptop assistant" />
            </label>
          </fieldset>
          <Button type="submit" disabled={mutation.isPending}>Create read-only key</Button>
        </form> : !sources.isPending && !sources.isError && <p className="text-sm text-muted-foreground">Connect n8n and select a workflow to create a key for its project.</p>}

        {token && <div className="space-y-2 rounded-lg border border-signal/40 bg-signal/5 p-4">
          <label htmlFor="observer-mcp-token" className="block text-sm font-medium">Assistant key</label>
          <p className="text-xs text-muted-foreground">Copy it now. Observer displays this key once, and it expires in 30 days.</p>
          <div className="flex gap-2">
            <input id="observer-mcp-token" type="password" autoComplete="off" readOnly className={input + ' font-mono'} value={token} onFocus={event => event.currentTarget.select()} />
            <Button type="button" variant="outline" onClick={() => void copy(token, 'Key')}>Copy key</Button>
          </div>
        </div>}
        {copied && <p role="status" className="text-sm text-signal">{copied} copied.</p>}
        {copyError && <p role="alert" className="text-sm text-destructive">Clipboard unavailable. Select the field and copy it manually.</p>}
        {mutation.error && <p role="alert" className="text-sm text-destructive">{mutation.error.message}</p>}

        {settings.data.keys.length > 0 && <ul aria-label="Assistant keys" className="divide-y border-y">{settings.data.keys.map(assistant => (
          <li key={assistant.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div className="min-w-0">
              <p className="break-words text-sm font-medium">{assistant.label}</p>
              <p className="text-xs text-muted-foreground">{assistant.project} · {assistant.expiresAt <= Date.now() ? 'Expired' : 'Expires ' + new Date(assistant.expiresAt).toLocaleDateString()}</p>
            </div>
            <Button type="button" size="sm" variant="outline" disabled={mutation.isPending} onClick={async () => {
              if (await confirm({ title: `Revoke “${assistant.label}”?`, action: 'Revoke key' })) {
                mutation.mutate({ action: 'revoke', id: assistant.id })
              }
            }}>Revoke</Button>
          </li>
        ))}</ul>}
      </>}
    </div>}
    {dialog}
  </section>
}
