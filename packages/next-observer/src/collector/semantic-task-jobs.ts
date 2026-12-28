import { randomUUID } from 'node:crypto'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'
import type { TaskAction, TaskJob, TaskJobResult } from './semantic-task-workflow-types.js'
import { CaptureError } from './run-manifest.js'
import type { DevelopmentTask } from './semantic-feedback-types.js'

const LEASE_MS = 15 * 60_000

interface JobRecord {
  id: string
  task: string
  app: string
  action: TaskAction
  /** The GitHub repository of a `github` job, '' for `implement`. */
  target: string
  status: TaskJob['status']
  created: number
  leaseUntil: number | null
  token: string | null
  result: TaskJobResult | null
}

const JOBS: CollectionSchema = {
  key: ['id'],
  fields: {
    id: 'text', task: 'text', app: 'text', action: 'text', target: 'text', status: 'text', created: 'integer',
    leaseUntil: 'integer', token: 'text', result: 'json',
  },
  unique: [['task', 'action', 'target']],
  indexes: [['status', 'app', 'created']],
}

const readJob = (job: JobRecord): TaskJob => ({
  id: job.id, taskId: job.task, action: job.action, status: job.status, ...(job.result ? { result: job.result } : {}),
})

/**
 * The worker queue of the development tasks. A Context of the `RecordStore` Strategy. Every change is one conditional
 * write, never a transaction, so two workers cannot claim the same job.
 */
export class SemanticTaskJobs {
  private opened?: Promise<Collection<JobRecord>>
  private store: RecordStore

  constructor(store: RecordStore) {
    this.store = store
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collection<JobRecord>> {
    const store = this.store
    this.opened ??= store.collection<JobRecord>('semantic_jobs', JOBS).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  private async expire(jobs: Collection<JobRecord>) {
    await jobs.update({ status: 'running', leaseUntil: { lt: Date.now() } }, {
      status: 'failed', token: null, result: { message: 'The worker stopped before reporting a result. Review its output before retrying.' },
    })
  }

  async list(taskId: string, app: string, githubRepo?: string): Promise<TaskJob[]> {
    const jobs = await this.open()
    await this.expire(jobs)
    const found = await jobs.find({ where: { task: taskId, app }, orderBy: [['action', 'asc']] })
    return found.filter((job) => job.action === 'implement' ? job.target === '' : job.target === (githubRepo ?? '')).map(readJob)
  }

  async enqueue(task: DevelopmentTask, app: string, action: TaskAction, githubRepo?: string): Promise<TaskJob> {
    if (task.status !== 'approved') throw new CaptureError(409, 'approve the task before starting a job')
    if (!task.evidence.length || task.evidence.some((entry) => entry.app !== app)) throw new CaptureError(403, 'task belongs to another application')
    if (action === 'github' && !githubRepo) throw new CaptureError(409, 'GitHub publishing is not configured')
    const jobs = await this.open()
    await this.expire(jobs)
    const target = action === 'github' ? githubRepo! : ''
    const same = { task: task.id, action, target }
    // One job per task, action and target: starting it again re-queues it only after it failed.
    const inserted = await jobs.insert({
      id: randomUUID(), ...same, app, status: 'queued', created: Date.now(), leaseUntil: null, token: null, result: null,
    })
    if (!inserted) await jobs.update({ ...same, status: 'failed' }, { status: 'queued', result: null })
    const [job] = await jobs.find({ where: same })
    return readJob(job)
  }

  async claim(app: string, githubRepo?: string): Promise<{ id: string; taskId: string; action: TaskAction; token: string } | undefined> {
    const jobs = await this.open()
    await this.expire(jobs)
    const oldest = [['created', 'asc'], ['id', 'asc']] as [string, 'asc'][]
    const queued = { status: 'queued', app }
    for (;;) {
      const candidates = [
        ...await jobs.find({ where: { ...queued, action: 'implement' }, orderBy: oldest, limit: 1 }),
        ...githubRepo ? await jobs.find({ where: { ...queued, action: 'github', target: githubRepo }, orderBy: oldest, limit: 1 }) : [],
      ].sort((a, b) => a.created - b.created || (a.id < b.id ? -1 : 1))
      const next = candidates[0]
      if (!next) return undefined
      const token = randomUUID()
      // Taken only while still queued: another worker that found the same job first gets nothing and looks again.
      if (await jobs.update({ id: next.id, status: 'queued' }, { status: 'running', token, leaseUntil: Date.now() + LEASE_MS })) {
        return { id: next.id, taskId: next.task, action: next.action, token }
      }
    }
  }

  async finish(app: string, id: string, token: string, ok: boolean, result: TaskJobResult): Promise<TaskJob> {
    const jobs = await this.open()
    await this.expire(jobs)
    const finished = await jobs.update({ id, app, status: 'running', token }, { status: ok ? 'succeeded' : 'failed', result, token: null, leaseUntil: null })
    if (!finished) throw new CaptureError(409, 'the job claim is no longer active')
    return readJob((await jobs.get({ id }))!)
  }
}
