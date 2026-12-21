import { z } from 'zod'

const id = z.string().regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/)

export const sessionGoalSource = z.strictObject({
  app: id,
  session: id,
  checkpoint: id.optional(),
})

export type SessionGoalSource = z.infer<typeof sessionGoalSource>

interface GoalCheckpointSignal {
  checkpoint: string
  sequence: number
  route: string
  pageView: boolean
  events: string[]
}

export interface SessionGoalEvidence {
  selected?: GoalCheckpointSignal
  candidates: GoalCheckpointSignal[]
  limited: boolean
}
