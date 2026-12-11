import { z } from 'zod'
import type { DevelopmentTask } from './semantic-feedback-types.js'

export const taskAction = z.enum(['github', 'implement'])
export type TaskAction = z.infer<typeof taskAction>

export const jobResult = z.strictObject({
  message: z.string().min(1).max(2000),
  issueUrl: z.string().regex(/^https:\/\/github\.com\/[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+\/issues\/\d+$/).optional(),
  commit: z.string().regex(/^[a-f0-9]{40,64}$/).optional(),
  worktree: z.string().max(512).optional(),
})
export type TaskJobResult = z.infer<typeof jobResult>

export interface TaskJob {
  id: string
  taskId: string
  action: TaskAction
  status: 'queued' | 'running' | 'succeeded' | 'failed'
  result?: TaskJobResult
}

export interface TaskWorkflow {
  enabled: boolean
  app?: string
  githubRepo?: string
  jobs: TaskJob[]
}

export interface TaskClaim {
  id: string
  token: string
  action: TaskAction
  task: DevelopmentTask
  githubRepo?: string
}
