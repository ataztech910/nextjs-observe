import { createHash, randomUUID } from 'node:crypto'
import { z } from 'zod'
import type { Collection, CollectionSchema, RecordStore } from '../storage/record-store.js'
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

interface FeedbackRecord { id: string; app: string; session: string; checkpoint: string; created: number; version: number; feedback: Feedback }
interface TaskRecord { id: string; created: number; version: number; task: DevelopmentTask }
interface Collections { feedback: Collection<FeedbackRecord>; tasks: Collection<TaskRecord> }

const FEEDBACK: CollectionSchema = {
  key: ['id'],
  fields: { id: 'text', app: 'text', session: 'text', checkpoint: 'text', created: 'integer', version: 'integer', feedback: 'json' },
  // Each feedback capture records one submission.
  unique: [['app', 'session', 'checkpoint']],
  indexes: [['created']],
}
const TASKS: CollectionSchema = { key: ['id'], fields: { id: 'text', created: 'integer', version: 'integer', task: 'json' }, indexes: [['created']] }

async function collections(store: RecordStore): Promise<Collections> {
  return { feedback: await store.collection('product_feedback', FEEDBACK), tasks: await store.collection('product_tasks', TASKS) }
}

async function stored<R extends object>(collection: Collection<R>, id: string): Promise<R> {
  const record = await collection.get({ id } as unknown as Partial<R>)
  if (!record) throw new CaptureError(404, 'record not found')
  return record
}

const newestFirst = (offset: number) => ({ orderBy: [['created', 'desc'], ['id', 'asc']] as [string, 'asc' | 'desc'][], limit: 50, offset })

/**
 * Feedback on checkpoints and the development tasks made from it. A Context of the `RecordStore` Strategy. Every change
 * is one conditional write, never a transaction: a change is saved only over the version it read.
 */
export class SemanticFeedbackStore {
  private opened?: Promise<Collections>
  private store: RecordStore
  private readonly readCheckpoint: (app: string, session: string, id: string) => Promise<SemanticCheckpoint>
  private readonly clarifier: Clarifier

  constructor(store: RecordStore, readCheckpoint: (app: string, session: string, id: string) => Promise<SemanticCheckpoint>, clarifier: Clarifier = mockClarifier) {
    this.store = store
    this.readCheckpoint = readCheckpoint
    this.clarifier = clarifier
  }

  setStrategy(store: RecordStore): void {
    this.store = store
    this.opened = undefined
  }

  private open(): Promise<Collections> {
    const store = this.store
    this.opened ??= collections(store).catch((error) => {
      if (this.store === store) this.opened = undefined
      throw error
    })
    return this.opened
  }

  async feedback(offset: number) { return (await (await this.open()).feedback.find(newestFirst(offset))).map((record) => record.feedback) }
  async feedbackItem(id: string) { return (await stored((await this.open()).feedback, id)).feedback }
  async task(id: string) { return (await stored((await this.open()).tasks, id)).task }
  async tasks(offset: number) { return (await (await this.open()).tasks.find(newestFirst(offset))).map((record) => record.task) }

  /** How many feedback items each of the sessions has; a session without any is left out. */
  async counts(sessions: { app: string; session: string }[]): Promise<{ app: string; session: string; count: number }[]> {
    if (!sessions.length) return []
    const rows = await (await this.open()).feedback.aggregate({
      or: sessions.map(({ app, session }) => ({ app, session })), groupBy: ['app', 'session'], aggregate: { count: { count: true } },
    })
    return rows.map((row) => ({ app: row.app as string, session: row.session as string, count: Number(row.count) }))
  }

  /** The feedback on each of these checkpoints of a session, by checkpoint id. */
  async onCheckpoints(app: string, session: string, checkpoints: string[]): Promise<Map<string, Feedback>> {
    if (!checkpoints.length) return new Map()
    const records = await (await this.open()).feedback.find({ where: { app, session, checkpoint: { in: checkpoints } } })
    return new Map(records.map((record) => [record.checkpoint, record.feedback]))
  }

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
    const { feedback } = await this.open()
    const place = { app: fields.app, session: fields.sessionId, checkpoint: fields.checkpointId }
    if (await feedback.insert({ id: result.id, ...place, created: now, version: 1, feedback: result })) return result
    const [existing] = await feedback.find({ where: place })
    return existing.feedback
  }

  async change(id: string, input: unknown): Promise<Feedback> {
    const updateInput = validate(update, input)
    const { feedback } = await this.open()
    for (;;) {
      const { version, feedback: current } = await stored(feedback, id)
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
      // Saved only over the version read: when another change came first, it is read and checked again.
      if (await feedback.update({ id, version }, { version: version + 1, feedback: current })) return current
    }
  }

  async consolidate(input: unknown): Promise<DevelopmentTask> {
    const ids = [...new Set(validate(batch, input).ids)].sort()
    const { feedback: items, tasks } = await this.open()
    const feedback = await Promise.all(ids.map(async (key) => (await stored(items, key)).feedback))
    if (feedback.some((value) => value.status !== 'approved' || !value.resolution)) throw new CaptureError(409, 'approve all feedback before consolidation')
    if (new Set(feedback.map((row) => row.app)).size !== 1) throw new CaptureError(400, 'select feedback from the same application')
    const id = createHash('sha256').update(ids.join(',')).digest('hex').slice(0, 32)
    const existing = await tasks.get({ id })
    if (existing) return existing.task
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
    // The same feedback gives the same task id: a consolidation that came first is returned.
    if (await tasks.insert({ id, created: Date.now(), version: 1, task })) return task
    return (await stored(tasks, id)).task
  }

  async editTask(id: string, input: unknown): Promise<DevelopmentTask> {
    const update = validate(taskUpdate, input)
    const { tasks } = await this.open()
    for (;;) {
      const { version, task } = await stored(tasks, id)
      if (task.status === 'approved') throw new CaptureError(409, 'task is already approved')
      if (update.approve && task.conflicts.length && !update.resolutionNotes) throw new CaptureError(409, 'address the flagged alternatives before approval')
      const updated: DevelopmentTask = {
        ...task, title: update.title, resolutionNotes: update.resolutionNotes, status: update.approve ? 'approved' : 'draft',
      }
      // Saved only over the version read: when another edit came first, it is read and checked again.
      if (await tasks.update({ id, version }, { version: version + 1, task: updated })) return updated
    }
  }
}
