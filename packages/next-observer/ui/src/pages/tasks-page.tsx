import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useState, type FormEvent } from 'react'
import { CopyPrompt } from '@/components/copy-prompt'
import { PageHeader } from '@/components/page-header'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { semanticRequest } from '@/lib/semantic-api'
import type { DevelopmentTask } from '../../../src/collector/semantic-feedback-types'
import type { TaskAction, TaskWorkflow } from '../../../src/collector/semantic-task-workflow-types'
import { taskPrompt } from '../../../src/collector/semantic-task-format'

const PAGE_SIZE = 50

export function TasksPage({ taskId }: { taskId?: string }) {
  const [offset, setOffset] = useState(0)
  const tasks = useQuery({
    queryKey: ['semantic-tasks', offset],
    queryFn: () => semanticRequest<DevelopmentTask[]>(`tasks?offset=${offset}`),
    retry: false,
  })
  const selectedId = taskId ?? tasks.data?.[0]?.id
  const selected = useQuery({
    queryKey: ['semantic-task', selectedId],
    queryFn: () => semanticRequest<DevelopmentTask>(`tasks/${selectedId}`),
    enabled: Boolean(selectedId),
    retry: false,
  })

  return <div className="space-y-6">
    <PageHeader title="Tasks" subtitle="Review feedback resolutions and prepare a prompt for your coding agent.">
      <Button variant="outline" asChild><Link to="/semantic" search={{ view: 'feedback' }}>Open feedback</Link></Button>
    </PageHeader>
    {tasks.isError && <p role="alert" className="text-sm text-destructive">{tasks.error.message}</p>}
    {tasks.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading tasks…</p>}
    {tasks.data?.length === 0 && !offset && <Card className="gap-2 px-5 py-5">
      <h2 className="font-medium">No development tasks yet</h2>
      <p className="text-sm text-muted-foreground">Consolidate approved feedback in <Link to="/semantic" search={{ view: 'feedback' }} className="underline">Product feedback</Link> to create a task.</p>
    </Card>}
    {(tasks.data?.length || selectedId || offset > 0) ? (
      <div className="grid gap-5 lg:grid-cols-[minmax(12rem,16rem)_minmax(0,1fr)]">
        <aside aria-label="Task list" className="space-y-2">
          {tasks.data?.map((row) => (
            <Link key={row.id} to="/tasks" search={{ task: row.id }} aria-current={row.id === selectedId ? 'page' : undefined}
              className="grid gap-2 rounded-lg border px-3 py-3 text-sm transition hover:bg-accent aria-[current=page]:border-signal/40 aria-[current=page]:bg-accent">
              <strong className="break-words font-medium">{row.title}</strong>
              <span className="flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                <TaskStatus status={row.status} />
                {row.evidence.length} feedback {row.evidence.length === 1 ? 'record' : 'records'}
              </span>
            </Link>
          ))}
          <div className="flex flex-wrap gap-2">
            {offset > 0 && <Button variant="outline" size="sm" onClick={() => setOffset(offset - PAGE_SIZE)}>Newer</Button>}
            {tasks.data?.length === PAGE_SIZE && <Button variant="outline" size="sm" onClick={() => setOffset(offset + PAGE_SIZE)}>Older</Button>}
          </div>
        </aside>
        {selected.isError && <p role="alert" className="text-sm text-destructive">{selected.error.message}</p>}
        {selected.isLoading && <p role="status" className="text-sm text-muted-foreground">Loading task…</p>}
        {selected.data && <TaskDetails key={selected.data.id} task={selected.data} />}
      </div>
    ) : null}
  </div>
}

function TaskStatus({ status }: { status: DevelopmentTask['status'] }) {
  return <Badge variant={status === 'approved' ? 'secondary' : 'outline'}>{status === 'approved' ? 'Approved' : 'Draft'}</Badge>
}

function TaskDetails({ task }: { task: DevelopmentTask }) {
  return <article className="min-w-0 space-y-5">
    <Card className="gap-4 px-5 py-5">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h2 className="min-w-0 break-words text-lg font-semibold">{task.title}</h2>
        <TaskStatus status={task.status} />
      </div>
      <div className="flex flex-wrap gap-4 text-sm">
        <a className="underline underline-offset-4" href={`/api/semantic/tasks/${task.id}`} download={`task-${task.id}.json`}>Export task JSON</a>
        <a className="underline underline-offset-4" href={`/api/semantic/tasks/${task.id}/markdown`} download={`task-${task.id}.md`}>Export task Markdown</a>
      </div>
    </Card>

    {task.status === 'approved' ? <>
      <TaskWorkflowCard id={task.id} />
      <TaskPrompt task={task} />
    </> : <ReviewTask task={task} />}

    <section className="space-y-3">
      <h3 className="font-semibold">Feedback and checkpoints</h3>
      {task.evidence.map((entry) => (
        <Card key={entry.id} className="gap-2 px-4 py-4 text-sm">
          <p className="break-words"><span className="text-muted-foreground">Problem: </span>{entry.problem}</p>
          <p className="break-words"><span className="text-muted-foreground">Expected: </span>{entry.resolution.requirement}</p>
          {entry.resolution.acceptance.trim() !== entry.resolution.requirement.trim() &&
            <p className="break-words"><span className="text-muted-foreground">Acceptance: </span>{entry.resolution.acceptance}</p>}
          <a className="w-fit underline underline-offset-4" href={`/api/semantic/sessions/${entry.app}/${entry.sessionId}/checkpoints/${entry.checkpointId}`} download>Export checkpoint</a>
        </Card>
      ))}
    </section>
  </article>
}

function TaskWorkflowCard({ id }: { id: string }) {
  const key = ['semantic-task-workflow', id]
  const endpoint = `tasks/${id}/workflow`
  const workflow = useQuery({
    queryKey: key,
    queryFn: () => semanticRequest<TaskWorkflow>(endpoint),
    retry: false,
    refetchInterval: (query) => query.state.data?.jobs.some(({ status }) => status === 'queued' || status === 'running') ? 1500 : false,
  })
  const enqueue = useMutation({
    mutationFn: (action: TaskAction) => semanticRequest(endpoint, { action }),
    onSuccess: () => workflow.refetch(),
  })
  if (!workflow.data?.enabled) return null
  const actions: { action: TaskAction; title: string; label: string }[] = [
    ...(workflow.data.githubRepo ? [{ action: 'github' as const, title: 'GitHub issue', label: `Create issue in ${workflow.data.githubRepo}` }] : []),
    { action: 'implement', title: 'Local implementation', label: 'Run with Kitana' },
  ]

  return <Card className="gap-4 px-5 py-5">
    <h3 className="font-semibold">Development workflow</h3>
    {actions.map(({ action, title, label }) => {
      const job = workflow.data?.jobs.find((value) => value.action === action)
      const pending = job?.status === 'queued' || job?.status === 'running'
      return <section key={action} className="space-y-2 border-t pt-3">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h4 className="text-sm font-medium">{title}</h4>
          {job && <Badge variant={job.status === 'failed' ? 'destructive' : 'secondary'}>{job.status}</Badge>}
          {job?.status !== 'succeeded' && <Button variant="outline" type="button" size="sm"
            disabled={enqueue.isPending || pending} onClick={() => enqueue.mutate(action)}>
            {job?.status === 'failed' ? 'Retry' : label}
          </Button>}
        </div>
        {job?.result && <p className="break-words text-sm text-muted-foreground">{job.result.message}</p>}
        {job?.result?.issueUrl && <a className="text-sm underline underline-offset-4" href={job.result.issueUrl} target="_blank" rel="noreferrer">Open GitHub issue</a>}
        {job?.result?.commit && <p className="break-all font-mono text-xs">Commit {job.result.commit}</p>}
        {job?.result?.worktree && <p className="break-all font-mono text-xs">{job.result.worktree}</p>}
      </section>
    })}
    {enqueue.error && <p role="alert" className="text-sm text-destructive">{enqueue.error.message}</p>}
  </Card>
}

function TaskPrompt({ task }: { task: DevelopmentTask }) {
  const prompt = taskPrompt(task, window.location.origin)
  return <Card className="gap-3 px-5 py-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h3 className="font-semibold">Prompt for Codex</h3>
      <CopyPrompt key={task.id} build={() => prompt} />
    </div>
    <textarea aria-label="Prompt for Codex" value={prompt} readOnly rows={12}
      className="min-h-48 w-full resize-y rounded-md border bg-background p-3 font-mono text-xs leading-relaxed" />
  </Card>
}

function ReviewTask({ task }: { task: DevelopmentTask }) {
  const queryClient = useQueryClient()
  const [title, setTitle] = useState(task.title)
  const [notes, setNotes] = useState(task.resolutionNotes ?? '')
  const update = useMutation({
    mutationFn: (approve: boolean) => semanticRequest<DevelopmentTask>(`tasks/${task.id}`, {
      title, approve, resolutionNotes: notes.trim() || undefined,
    }),
    onSuccess: (saved) => {
      queryClient.setQueryData(['semantic-task', saved.id], saved)
      void queryClient.invalidateQueries({ queryKey: ['semantic-tasks'] })
    },
  })

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const submitter = (event.nativeEvent as SubmitEvent).submitter
    update.mutate(submitter?.getAttribute('value') === 'approve')
  }

  return <Card className="gap-4 px-5 py-5">
    <h3 className="font-semibold">Review draft</h3>
    {task.conflicts.map(({ topic, alternatives }) => (
      <div key={topic} className="space-y-1 rounded-md border border-warning/40 p-3 text-sm">
        <strong className="text-warning">Review alternatives for {topic}</strong>
        <ul className="list-disc space-y-1 pl-5">{alternatives.map((alternative) => <li key={alternative}>{alternative}</li>)}</ul>
      </div>
    ))}
    <form className="grid gap-3" onSubmit={submit}>
      <label className="grid gap-1 text-sm">Title<input className="rounded border bg-background p-2" value={title} onChange={(event) => setTitle(event.target.value)} maxLength={200} required /></label>
      <label className="grid gap-1 text-sm">Review notes<textarea className="rounded border bg-background p-2" value={notes} onChange={(event) => setNotes(event.target.value)} maxLength={4000} /></label>
      {update.isError && <p role="alert" className="text-sm text-destructive">{update.error.message}</p>}
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" value="save" disabled={update.isPending || !title.trim()}>Save draft</Button>
        <Button type="submit" value="approve" disabled={update.isPending || !title.trim()}>Approve task</Button>
      </div>
    </form>
  </Card>
}
