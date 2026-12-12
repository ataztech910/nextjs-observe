import type { Feedback } from '../../../src/collector/semantic-feedback-types.js'

export interface FeedbackField { label: string; value: string }

const statusWords: Record<Feedback['status'], string> = {
  open: 'Open',
  clarification: 'Needs clarification',
  proposed: 'Resolution proposed',
  approved: 'Approved',
}

export function feedbackStatus(status: Feedback['status']): string {
  return statusWords[status] ?? status
}

/**
 * What the product owner wrote, each part under its own name: the problem they saw and the behaviour they expected
 * side by side, then the assistant's question and their answer when there was one. The acceptance criterion is shown
 * only when it says something beyond the expected behaviour it was derived from.
 */
export function feedbackFields(row: Feedback): FeedbackField[] {
  const fields: FeedbackField[] = [
    { label: 'Problem', value: row.problem },
    { label: 'Expected', value: row.desired },
  ]
  if (row.question) fields.push({ label: 'Assistant asked', value: row.question })
  if (row.answer) fields.push({ label: 'Answer', value: row.answer })
  if (row.resolution && row.resolution.acceptance.trim() !== row.desired.trim()) {
    fields.push({ label: 'Acceptance', value: row.resolution.acceptance })
  }
  return fields.filter((field) => field.value.trim())
}

export function feedbackContext(row: Feedback): string {
  return `${row.author} · ${row.componentId ?? 'Entire page'}`
}
