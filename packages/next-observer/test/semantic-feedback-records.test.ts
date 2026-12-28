import { describe, expect, it } from 'vitest'
import { SemanticFeedbackStore } from '../src/collector/semantic-feedback.js'
import type { SemanticCheckpoint } from '../src/collector/semantic-types.js'
import { SqliteRecordStore } from '../src/storage/sqlite-record-store.js'
import { MemoryRecordStore } from './contract/memory-record-store.js'

// Feedback and tasks on each Concrete Strategy: what two requests at the same time leave behind.
const checkpoint = async (app: string, sessionId: string, id: string) => ({
  schema: 'next-observer/semantic-checkpoint@1', app, sessionId, id, previousId: null, sequence: 1, timestamp: 1,
  reason: 'feedback', state: { route: '/', components: [] },
}) as unknown as SemanticCheckpoint
const input = (checkpointId: string, clarify: boolean) => ({
  app: 'shop', sessionId: 's1', checkpointId, author: 'Owner', problem: 'No chart', desired: 'Show a chart', clarify,
})

describe.each([
  ['in memory', () => MemoryRecordStore.open()],
  ['in SQLite', () => SqliteRecordStore.open(':memory:')],
])('feedback and tasks %s', (_, open) => {
  it('keeps one submission per checkpoint, and one answer when two arrive at the same time', async () => {
    const product = new SemanticFeedbackStore(open(), checkpoint)
    const [first, again] = await Promise.all([product.create(input('c1', true)), product.create(input('c1', true))])
    expect(again.id).toBe(first.id)
    expect(await product.feedback(0)).toHaveLength(1)
    const answers = await Promise.allSettled([
      product.change(first.id, { action: 'answer', answer: '7 days' }),
      product.change(first.id, { action: 'answer', answer: '24 hours' }),
    ])
    expect(answers.map((answer) => answer.status).sort()).toEqual(['fulfilled', 'rejected'])
    expect(answers.find((answer) => answer.status === 'rejected')).toMatchObject({ reason: { status: 409 } })
    const answered = answers.find((answer) => answer.status === 'fulfilled')!.value
    expect(await product.feedbackItem(first.id)).toEqual(answered)
    const [a, b] = await Promise.all([product.change(first.id, { action: 'approve' }), product.change(first.id, { action: 'approve' })])
    expect([a.status, b.status]).toEqual(['approved', 'approved'])
    expect(await product.feedbackItem(first.id)).toMatchObject({ status: 'approved', answer: answered.answer })
  })

  it('makes one task of the same feedback, and refuses to edit it once approved', async () => {
    const product = new SemanticFeedbackStore(open(), checkpoint)
    const ids: string[] = []
    for (const id of ['c1', 'c2']) {
      const feedback = await product.create(input(id, false))
      await product.change(feedback.id, { action: 'approve' })
      ids.push(feedback.id)
    }
    const [task, same] = await Promise.all([product.consolidate({ ids }), product.consolidate({ ids: [...ids].reverse() })])
    expect(same).toEqual(task)
    expect(await product.tasks(0)).toEqual([task])
    const edits = await Promise.allSettled([
      product.editTask(task.id, { title: 'First', approve: true }),
      product.editTask(task.id, { title: 'Second', approve: true }),
    ])
    expect(edits.map((edit) => edit.status).sort()).toEqual(['fulfilled', 'rejected'])
    const approved = edits.find((edit) => edit.status === 'fulfilled')!.value
    expect(await product.task(task.id)).toEqual(approved)
    await expect(product.editTask(task.id, { title: 'Later', approve: false })).rejects.toThrow('already approved')
    await expect(product.task('0'.repeat(32))).rejects.toMatchObject({ status: 404 })
  })
})
