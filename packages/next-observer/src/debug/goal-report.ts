// A goal for the AI agents, as a plain function like the queries next to it: its conversion and, for a funnel, where it
// loses visits and what the visits that dropped off met — the numbers the goal's page shows, without visit lists or
// session ids. Facts come from SemanticGoals and goalTraces as they are; nothing here asks a model.
import { goalTraces } from '../collector/goal-traces.js'
import type { Goal, SemanticGoals } from '../collector/semantic-goals.js'
import type { StorageAdapter } from '../collector/types.js'

const DAY_MINUTES = 24 * 60
/** The longest period one report covers. */
export const MAX_GOAL_MINUTES = 30 * DAY_MINUTES
const TOP = 3

export interface GoalReportArgs {
  /** The goal's name, case-insensitive; an exact match wins over a part of a name. */
  goal: string
  app?: string
  /** Look back this many minutes. Default 24 h, at most 30 days. */
  sinceMinutes?: number
}

const named = (goal: Goal) => ({ name: goal.name, app: goal.app })

export async function goalReport(goals: SemanticGoals, storage: StorageAdapter, args: GoalReportArgs, now = Date.now()) {
  const all = await goals.list(args.app)
  const wanted = args.goal.trim().toLowerCase()
  const exact = all.filter((goal) => goal.name.toLowerCase() === wanted)
  const matches = exact.length ? exact : all.filter((goal) => wanted && goal.name.toLowerCase().includes(wanted))
  if (!matches.length) {
    return all.length
      ? { note: `No goal is named like "${args.goal}". These goals exist; ask about one of them.`, goals: all.slice(0, 20).map(named) }
      : { note: 'No goals are defined yet: create one on the Goals page or ask the board chat to track one.', goals: [] }
  }
  const goal = matches[0]
  const minutes = Math.min(MAX_GOAL_MINUTES, args.sinceMinutes !== undefined && args.sinceMinutes > 0 ? args.sinceMinutes : DAY_MINUTES)
  const toMs = now
  const fromMs = now - minutes * 60_000
  const detail = await goals.detail(goal.id, fromMs, toMs, toMs - fromMs)
  const traced = await goalTraces(goals, storage, goal.id, fromMs, toMs)

  const notes: string[] = []
  if (matches.length > 1) notes.push(`Several goals match "${args.goal}"; this is "${goal.name}" (${goal.app}). The others: ${matches.slice(1).map((g) => `"${g.name}" (${g.app})`).join(', ')}.`)
  const untraced = traced.cohorts.find((c) => c.cohort === 'unknown')?.sessions ?? 0
  if (traced.examined > 0 && untraced === traced.examined) {
    notes.push('No visit has trace data: the app records checkpoints without trace ids, or their traces are past retention — failures cannot be linked to these visits.')
  }
  return {
    goal: { name: goal.name, kind: goal.kind, app: goal.app, ...(goal.kind === 'steps' ? { steps: goal.steps.map((s) => s.name) } : {}) },
    sinceMinutes: minutes,
    visits: detail.result.sessions,
    converted: detail.result.convertedSessions,
    conversion: detail.result.conversion,
    // Per app version: conversion, and the requests of those visits.
    byVersion: traced.byVersion.slice(0, 5),
    // errors = met a failure before converting (or at all, when they did not); clean = none; unknown = no trace data.
    cohorts: traced.cohorts,
    ...(detail.funnel ? {
      steps: detail.funnel.map((step, index) => {
        // goalTraces counts from the second step: the visits that stopped right before this one, from their traces.
        const dropped = traced.steps?.find((s) => s.step === index)
        return {
          name: step.name,
          visits: step.sessions,
          conversion: step.conversion,
          dropped: step.dropped,
          medianMs: step.medianMs === null ? null : Math.round(step.medianMs),
          ...(dropped ? { droppedTraced: dropped.traced, failures: dropped.errors.slice(0, TOP), slow: dropped.slow.slice(0, TOP) } : {}),
        }
      }),
    } : {}),
    ...(notes.length ? { note: notes.join(' ') } : {}),
  }
}
