import type { SemanticCheckpoint } from './semantic-types.js'

export const PROMPT_SENT = 'semantic.prompt-sent'
export const REPORT_RENDERED = 'semantic.report-rendered'

/** A member of a JSON object; undefined for anything else. */
export function member(value: unknown, name: string): unknown {
  return isObject(value) ? value[name] : undefined
}

export function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** A JSON value as SQLite's `json_extract` gives it, as these reads were first written: true/false as 1/0, objects and arrays as JSON text. */
export function extracted(value: unknown): string | number | null {
  if (value === undefined || value === null) return null
  if (typeof value === 'boolean') return Number(value)
  return typeof value === 'object' ? JSON.stringify(value) : value as string | number
}

/** Missing, null, 0 or false: SQLite's `coalesce(…, 0) = 0`. */
const unset = (value: unknown) => extracted(value) === null || extracted(value) === 0

/**
 * Countable signals of a checkpoint, without the text of prompts or replies. A prompt is sent when it has a character
 * other than a space (SQLite's `trim`, which these were first written with, removes spaces only) and is not a part of
 * a streamed output.
 */
export function goalSignals({ interaction, state }: SemanticCheckpoint): { promptSent: boolean; renderedReport: string | null } {
  const promptSent = typeof interaction?.prompt === 'string' && /[^ ]/.test(interaction.prompt) && unset(member(interaction.output, 'part'))
  const generated = state.generatedUi?.status
  if (interaction?.status === 'failed' || generated === 'generated' || generated === 'attempted' || generated === 'failed') return { promptSent, renderedReport: null }
  if (generated === 'committed') return { promptSent, renderedReport: state.generatedUi!.interactionId }
  const report = state.components.find((component) => component.type === 'studio-report' && unset(member(component.data, 'building'))
    && isObject(member(component.data, 'spec')) && component.visible !== false)
  return { promptSent, renderedReport: report?.id ?? null }
}
