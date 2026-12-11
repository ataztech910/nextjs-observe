export interface Resolution {
  requirement: string
  acceptance: string
  topic: string
}

export interface Feedback {
  id: string
  app: string
  sessionId: string
  checkpointId: string
  author: string
  componentId?: string
  problem: string
  desired: string
  question?: string
  answer?: string
  resolution?: Resolution
  status: 'open' | 'clarification' | 'proposed' | 'approved'
  createdAt: number
  updatedAt: number
}

export interface DevelopmentTask {
  schema: 'next-observer/development-task@1'
  id: string
  title: string
  status: 'draft' | 'approved'
  evidence: Array<Pick<Feedback, 'id' | 'app' | 'sessionId' | 'checkpointId' | 'componentId' | 'problem'> & { resolution: Resolution }>
  conflicts: Array<{ topic: string; alternatives: string[] }>
  resolutionNotes?: string
}
