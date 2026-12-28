import { randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import type { TaskAction, TaskJob, TaskJobResult } from './semantic-task-workflow-types.js'
import { CaptureError } from './run-manifest.js'
import type { DevelopmentTask } from './semantic-feedback-types.js'

const LEASE_MS = 15 * 60_000
const readJob = (row: Record<string, unknown> | undefined): TaskJob | undefined => row ? ({
  id: row.id as string, taskId: row.task as string, action: row.action as TaskAction,
  status: row.status as TaskJob['status'], ...(row.result ? { result: JSON.parse(row.result as string) as TaskJobResult } : {}),
}) : undefined

export class SemanticTaskJobs {
  constructor(private readonly db: DatabaseSync) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS semantic_task_jobs (
        id TEXT PRIMARY KEY, task TEXT NOT NULL, app TEXT NOT NULL, action TEXT NOT NULL, target TEXT NOT NULL,
        status TEXT NOT NULL, created INTEGER NOT NULL, lease_until INTEGER, token TEXT, result TEXT,
        UNIQUE (task, action, target)
      );
    `)
  }

  private expire() {
    this.db.prepare(`UPDATE semantic_task_jobs SET status = 'failed', token = NULL, result = ?
      WHERE status = 'running' AND lease_until < ?`).run(JSON.stringify({
      message: 'The worker stopped before reporting a result. Review its output before retrying.',
    }), Date.now())
  }

  // Each method is one statement after the lease expiry, so two workers cannot claim the same job.
  async list(taskId: string, app: string, githubRepo?: string): Promise<TaskJob[]> {
    this.expire()
    return this.db.prepare(`SELECT * FROM semantic_task_jobs WHERE task = ? AND app = ?
      AND ((action = 'implement' AND target = '') OR (action = 'github' AND target = ?)) ORDER BY action`)
      .all(taskId, app, githubRepo ?? '').map((row) => readJob(row)!)
  }

  async enqueue(task: DevelopmentTask, app: string, action: TaskAction, githubRepo?: string): Promise<TaskJob> {
    if (task.status !== 'approved') throw new CaptureError(409, 'approve the task before starting a job')
    if (!task.evidence.length || task.evidence.some((entry) => entry.app !== app)) throw new CaptureError(403, 'task belongs to another application')
    if (action === 'github' && !githubRepo) throw new CaptureError(409, 'GitHub publishing is not configured')
    this.expire()
    const target = action === 'github' ? githubRepo! : ''
    return readJob(this.db.prepare(`
      INSERT INTO semantic_task_jobs (id, task, app, action, target, status, created)
      VALUES (?, ?, ?, ?, ?, 'queued', ?)
      ON CONFLICT (task, action, target) DO UPDATE SET
        status = CASE WHEN status = 'failed' THEN 'queued' ELSE status END,
        result = CASE WHEN status = 'failed' THEN NULL ELSE result END
      RETURNING *
    `).get(randomUUID(), task.id, app, action, target, Date.now()))!
  }

  async claim(app: string, githubRepo?: string): Promise<{ id: string; taskId: string; action: TaskAction; token: string } | undefined> {
    this.expire()
    const token = randomUUID()
    const row = this.db.prepare(`
      UPDATE semantic_task_jobs SET status = 'running', token = ?, lease_until = ?
      WHERE id = (SELECT id FROM semantic_task_jobs WHERE status = 'queued' AND app = ?
        AND (action = 'implement' OR (action = 'github' AND target = ?)) ORDER BY created, id LIMIT 1)
      RETURNING id, task, action
    `).get(token, Date.now() + LEASE_MS, app, githubRepo ?? '')
    return row && { id: row.id as string, taskId: row.task as string, action: row.action as TaskAction, token }
  }

  async finish(app: string, id: string, token: string, ok: boolean, result: TaskJobResult): Promise<TaskJob> {
    this.expire()
    const row = this.db.prepare(`
      UPDATE semantic_task_jobs SET status = ?, result = ?, token = NULL, lease_until = NULL
      WHERE id = ? AND app = ? AND status = 'running' AND token = ? RETURNING *
    `).get(ok ? 'succeeded' : 'failed', JSON.stringify(result), id, app, token)
    if (!row) throw new CaptureError(409, 'the job claim is no longer active')
    return readJob(row)!
  }
}
