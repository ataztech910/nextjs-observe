import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link, useNavigate } from '@tanstack/react-router'
import { useState } from 'react'
import { Badge } from '@/components/ui/badge'
import { Card } from '@/components/ui/card'
import { feedbackContext, feedbackFields, feedbackStatus } from '@/lib/semantic-feedback'
import { semanticRequest as request } from '@/lib/semantic-api'
import type { DevelopmentTask, Feedback } from '../../../src/collector/semantic-feedback-types'

const button = 'rounded border px-3 py-1 text-sm disabled:opacity-40'

export function SemanticFeedback() {
  const [offset, setOffset] = useState(0)
  const navigate = useNavigate()
  const queryClient = useQueryClient()
  const feedback = useQuery({ queryKey: ['semantic-feedback', offset], queryFn: () => request<Feedback[]>(`feedback?offset=${offset}`), retry: false })
  const [selected, setSelected] = useState<string[]>([])
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')

  async function perform(action: () => Promise<void>) {
    setBusy(true); setError('')
    try { await action() }
    catch (failure) { setError((failure as Error).message) }
    finally { setBusy(false) }
  }

  return <section className="space-y-4">
    <div className="flex items-center justify-between">
      <h2 className="text-xl font-semibold">Product feedback</h2>
      <div className="flex flex-wrap gap-2">
        <Link to="/tasks" className={button}>View tasks</Link>
        <button className={button} onClick={() => void feedback.refetch()}>Refresh feedback</button>
      </div>
    </div>
    {(error || feedback.error) && <p role="alert">{error || feedback.error?.message}</p>}
    {feedback.data?.length === 0 && <p>No feedback on this page.</p>}
    {feedback.data?.map((row) => <Card key={row.id} className="gap-3 px-4 py-4" data-testid="feedback">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-xs text-muted-foreground">{feedbackContext(row)} · {new Date(row.createdAt).toLocaleString()}</span>
        <Badge variant={row.status === 'approved' ? 'secondary' : 'outline'}>{feedbackStatus(row.status)}</Badge>
      </div>
      <dl className="grid gap-x-4 gap-y-2 sm:grid-cols-[8rem_minmax(0,1fr)]">
        {feedbackFields(row).map(({ label, value }) => <div key={label} className="contents">
          <dt className="text-xs font-medium uppercase tracking-wide text-muted-foreground sm:pt-0.5">{label}</dt>
          <dd className="whitespace-pre-wrap break-words">{value}</dd>
        </div>)}
      </dl>
      <div className="flex flex-wrap items-center gap-3 text-sm">
        <Link className="underline underline-offset-4" to="/semantic" search={(previous) => ({ ...previous, view: undefined, app: row.app, session: row.sessionId })}>Open session</Link>
        <a className="underline underline-offset-4" href={`/api/semantic/sessions/${row.app}/${row.sessionId}/checkpoints/${row.checkpointId}`} download>Export feedback fixture</a>
        {row.status === 'open' && <button className={button} disabled={busy} onClick={() => void perform(async () => {
          await request(`feedback/${row.id}`, { action: 'approve' }); await feedback.refetch()
        })}>Approve submitted resolution</button>}
        {row.status === 'approved' && <label className="flex gap-2"><input type="checkbox" checked={selected.includes(row.id)}
          disabled={selected.length >= 20 && !selected.includes(row.id)}
          onChange={(event) => setSelected(event.target.checked ? [...selected, row.id] : selected.filter((id) => id !== row.id))} /> Include in batch</label>}
      </div>
    </Card>)}
    <div className="flex gap-2">
      {offset > 0 && <button className={button} onClick={() => setOffset(offset - 50)}>Newer feedback</button>}
      {feedback.data?.length === 50 && <button className={button} onClick={() => setOffset(offset + 50)}>Older feedback</button>}
      <button className={button} disabled={busy || !selected.length} onClick={() => void perform(async () => {
        const task = await request<DevelopmentTask>('tasks', { ids: selected })
        setSelected([])
        queryClient.setQueryData(['semantic-task', task.id], task)
        await queryClient.invalidateQueries({ queryKey: ['semantic-tasks'] })
        await navigate({ to: '/tasks', search: { task: task.id } })
      })}>Consolidate {selected.length} selected</button>
    </div>
  </section>
}
