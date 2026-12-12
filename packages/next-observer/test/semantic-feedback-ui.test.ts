import { describe, expect, it } from 'vitest'
import type { Feedback } from '../src/collector/semantic-feedback-types.js'
import { feedbackContext, feedbackFields, feedbackStatus } from '../ui/src/lib/semantic-feedback.js'

const row = (extra: Partial<Feedback> = {}): Feedback => ({
  id: 'f1', app: 'shop', sessionId: 's1', checkpointId: 'c1', author: 'Product owner',
  problem: 'The chart is empty', desired: 'Show the price chart', status: 'open', createdAt: 1, updatedAt: 1, ...extra,
})

describe('product feedback, as the observer shows it', () => {
  it('names the problem and the expected behaviour, each on its own', () => {
    expect(feedbackFields(row())).toEqual([
      { label: 'Problem', value: 'The chart is empty' },
      { label: 'Expected', value: 'Show the price chart' },
    ])
  })

  it("adds the assistant's question and the answer when there was a conversation", () => {
    const labels = feedbackFields(row({ question: 'Which chart?', answer: 'The 7-day one' })).map((field) => field.label)
    expect(labels).toEqual(['Problem', 'Expected', 'Assistant asked', 'Answer'])
  })

  it('shows the acceptance criterion only when it adds to the expected behaviour', () => {
    const same = { requirement: 'Show the price chart', acceptance: 'Show the price chart', topic: 'chart' }
    expect(feedbackFields(row({ resolution: same })).map((field) => field.label)).toEqual(['Problem', 'Expected'])
    const more = { ...same, acceptance: 'The 7-day chart renders with at least one point' }
    expect(feedbackFields(row({ resolution: more })).at(-1)).toEqual({ label: 'Acceptance', value: more.acceptance })
  })

  it('leaves out a part that was left blank', () => {
    expect(feedbackFields(row({ desired: '  ' })).map((field) => field.label)).toEqual(['Problem'])
  })

  it('says where the feedback came from and what state it is in', () => {
    expect(feedbackContext(row())).toBe('Product owner · Entire page')
    expect(feedbackContext(row({ componentId: 'chart' }))).toBe('Product owner · chart')
    expect(feedbackStatus('clarification')).toBe('Needs clarification')
  })
})
