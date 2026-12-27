import type { RecordStore } from '../storage/record-store.js'

export type N8nTarget ={ id?: string; url: string; key?: string }
export type N8nConfiguration = N8nTarget & { project: string; workflowIds: string[]; historyDays?: N8nHistoryDays }
export type N8nWorkflow = { id: string; name: string; active: boolean }
export type N8nProbe = { workflows: N8nWorkflow[]; checkedAt: number; catalogPartial: boolean }
export type N8nHistoryDays = 1 | 7 | 30
export type N8nSyncStatus = { workflows: number; ready: number; executions: number; lastSyncedAt: number | null; error: string | null }
export type N8nConnection = { id: string; project: string; url: string; checkedAt: number; workflows: N8nWorkflow[]; historyDays: N8nHistoryDays; sync: N8nSyncStatus }
/** A saved connection with its API key and selected workflows, as `N8nSettings.connections` loads it. */
export type N8nStoredConnection = Omit<N8nConnection, 'sync'> & { apiKey: string }
/** `store`: read through this store, for example a transaction's, instead of the Context's own. */
export type N8nConnections = (project?: string, store?: RecordStore) => Promise<N8nStoredConnection[]>
