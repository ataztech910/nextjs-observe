export type N8nTarget = { id?: string; url: string; key?: string }
export type N8nConfiguration = N8nTarget & { project: string; workflowIds: string[] }
export type N8nWorkflow = { id: string; name: string; active: boolean }
export type N8nProbe = { workflows: N8nWorkflow[]; checkedAt: number; catalogPartial: boolean }
export type N8nConnection = { id: string; project: string; url: string; checkedAt: number; workflows: N8nWorkflow[] }
