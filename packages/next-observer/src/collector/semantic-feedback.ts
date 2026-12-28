import { createHash, randomUUID } from 'node:crypto'
import type { DatabaseSync } from 'node:sqlite'
import { z } from 'zod'
import { CaptureError } from './run-manifest.js'
import type { SemanticCheckpoint } from './semantic-types.js'
import type { DevelopmentTask, Feedback, Resolution } from './semantic-feedback-types.js'

const text = z.string().trim().min(1).max(4000)
const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)
const creation = z.strictObject({
  app: id, sessionId: id, checkpointId: id, componentId: id.optional(), author: z.string().trim().min(1).max(100),
  problem: text, desired: text, clarify: z.boolean(),
})
const update = z.discriminatedUnion('action', [
  z.strictObject({ action: z.literal('answer'), answer: text }),
  z.strictObject({ action: z.literal('approve') }),
])
const batch = z.strictObject({ ids: z.array(id).min(1).max(20) })
const taskUpdate = z.strictObject({ title: z.string().trim().min(1).max(200), approve: z.boolean(), resolutionNotes: text.optional() })

function validate<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input)
  if (!result.success) throw new CaptureError(400, 'invalid feedback or task input')
  return result.data
}

interface Clarifier {
  question(feedback: Feedback): string
  propose(feedback: Feedback): Resolution
}

const chartTopic = /(?:time.range|\bchart\b|historical probability)/i
const mockClarifier: Clarifier = {
  question: ({ desired }) => chartTopic.test(desired)
    ? 'Which time ranges should the historical chart support?'
    : 'What observable outcome would confirm this change is complete?',
  propose: ({ desired, answer }) => {
    const topic = chartTopic.test(desired) ? 'historical-chart' : desired.toLowerCase().replace(/\s+/g, ' ')
    return {
      requirement: desired,
      acceptance: answer ?? (topic === 'historical-chart' ? 'Verify the historical market data and time-range controls using the attached checkpoint.' : desired),
      topic,
    }
  },
}

export class SemanticFeedbackStore {
  constructor(
    private readonly db: DatabaseSync,
    private readonly readCheckpoint: (app: string, session: string, id: string) => Promise<SemanticCheckpoint>,
    private readonly clarifier: Clarifier = mockClarifier,
  ) {
    db.exec(`
      CREATE TABLE IF NOT EXISTS semantic_feedback (id TEXT PRIMARY KEY, created INTEGER NOT NULL, body TEXT NOT NULL);
      CREATE TABLE IF NOT EXISTS semantic_tasks (id TEXT PRIMARY KEY, created INTEGER NOT NULL, body TEXT NOT NULL);
    `)
  }

  private read<T>(table: 'semantic_feedback' | 'semantic_tasks', id: string): T {
    const row = this.db.prepare(`SELECT body FROM ${table} WHERE id = ?`).get(id)
    if (!row) throw new CaptureError(404, 'record not found')
    return JSON.parse(row.body as string) as T
  }

  private list<T>(table: 'semantic_feedback' | 'semantic_tasks', offset: number): T[] {
    return this.db.prepare(`SELECT body FROM ${table} ORDER BY created DESC, id LIMIT 50 OFFSET ?`).all(offset)
      .map((row) => JSON.parse(row.body as string) as T)
  }

  // Read and write stay synchronous inside one call, so a check and the write it guards cannot interleave with another.
  async feedback(offset: number) { return this.list<Feedback>('semantic_feedback', offset) }
  async feedbackItem(id: string) { return this.read<Feedback>('semantic_feedback', id) }
  async task(id: string) { return this.read<DevelopmentTask>('semantic_tasks', id) }
  async tasks(offset: number) { return this.list<DevelopmentTask>('semantic_tasks', offset) }

  async create(input: unknown): Promise<Feedback> {
    const { clarify, ...fields } = validate(creation, input)
    const capture = await this.readCheckpoint(fields.app, fields.sessionId, fields.checkpointId)
    if (capture.reason !== 'feedback' || capture.incomplete) throw new CaptureError(409, 'feedback requires a complete feedback checkpoint')
    if (fields.componentId && !capture.state.components.some((entry) => entry.id === fields.componentId)) {
      throw new CaptureError(400, 'component does not exist in this checkpoint')
    }
    const now = Date.now()
    const result: Feedback = { ...fields, id: randomUUID(), status: clarify ? 'clarification' : 'open', createdAt: now, updatedAt: now }
    if (clarify) result.question = this.clarifier.question(result)
    // Each feedback capture records one submission. A retry returns its original record.
    const existing = this.db.prepare(`SELECT body FROM semantic_feedback
      WHERE json_extract(body, '$.app') = ? AND json_extract(body, '$.sessionId') = ?
      AND json_extract(body, '$.checkpointId') = ?`).get(fields.app, fields.sessionId, fields.checkpointId)
    if (existing) return JSON.parse(existing.body as string) as Feedback
    this.db.prepare('INSERT INTO semantic_feedback VALUES (?, ?, ?)').run(result.id, now, JSON.stringify(result))
    return result
  }

  async change(id: string, input: unknown): Promise<Feedback> {
    const updateInput = validate(update, input)
    const current = this.read<Feedback>('semantic_feedback', id)
    if (updateInput.action === 'answer') {
      if (current.status !== 'clarification') throw new CaptureError(409, 'feedback is not awaiting clarification')
      current.answer = updateInput.answer
      current.resolution = this.clarifier.propose(current)
      current.status = 'proposed'
    } else {
      if (current.status === 'approved') return current
      if (current.status === 'clarification') throw new CaptureError(409, 'clarification must be answered first')
      current.resolution ??= { requirement: current.desired, acceptance: current.desired, topic: current.desired.toLowerCase().replace(/\s+/g, ' ') }
      current.status = 'approved'
    }
    current.updatedAt = Date.now()
    this.db.prepare('UPDATE semantic_feedback SET body = ? WHERE id = ?').run(JSON.stringify(current), id)
    return current
  }

  async consolidate(input: unknown): Promise<DevelopmentTask> {
    const ids = [...new Set(validate(batch, input).ids)].sort()
    const feedback = ids.map((key) => this.read<Feedback>('semantic_feedback', key))
    if (feedback.some((value) => value.status !== 'approved' || !value.resolution)) throw new CaptureError(409, 'approve all feedback before consolidation')
    if (new Set(feedback.map((row) => row.app)).size !== 1) throw new CaptureError(400, 'select feedback from the same application')
    const id = createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 32)
    const existing = this.db.prepare('SELECT body FROM semantic_tasks WHERE id = ?').get(id)
    if (existing) return JSON.parse(existing.body as string) as DevelopmentTask
    const evidence = feedback.map(({ id, app, sessionId, checkpointId, componentId, problem, resolution }) => ({
      id, app, sessionId, checkpointId, componentId, problem, resolution: resolution!,
    }))
    const groups = new Map<string, Set<string>>()
    for (const { resolution } of evidence) {
      const alternatives = groups.get(resolution.topic) ?? new Set<string>()
      alternatives.add(resolution.requirement + ' / ' + resolution.acceptance)
      groups.set(resolution.topic, alternatives)
    }
    const conflicts = [...groups].flatMap(([topic, alternatives]) => alternatives.size > 1 ? [{ topic, alternatives: [...alternatives] }] : [])
    const task: DevelopmentTask = {
      schema: 'next-observer/development-task@1', id, evidence, conflicts, status: 'draft',
      title: groups.size === 1 && groups.has('historical-chart') ? 'Historical market probability' : 'Implement approved product feedback',
    }
    this.db.prepare('INSERT INTO semantic_tasks VALUES (?, ?, ?)').run(id, Date.now(), JSON.stringify(task))
    return task
  }

  async editTask(id: string, input: unknown): Promise<DevelopmentTask> {
    const update = validate(taskUpdate, input)
    const task = this.read<DevelopmentTask>('semantic_tasks', id)
    if (task.status === 'approved') throw new CaptureError(409, 'task is already approved')
    if (update.approve && task.conflicts.length && !update.resolutionNotes) throw new CaptureError(409, 'address the flagged alternatives before approval')
    const updated: DevelopmentTask = {
      ...task, title: update.title, resolutionNotes: update.resolutionNotes, status: update.approve ? 'approved' : 'draft',
    }
    this.db.prepare('UPDATE semantic_tasks SET body = ? WHERE id = ?').run(JSON.stringify(updated), id)
    return updated
  }
}
