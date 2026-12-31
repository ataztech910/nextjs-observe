import { flowStatuses, type FlowSearch } from '@/api'
import { createRootRoute, createRoute, createRouter, lazyRouteComponent } from '@tanstack/react-router'
import type { TraceSearch } from '@/api'
import { ObserverShell } from '@/components/observer-shell'
import { ChatPage } from '@/pages/chat-page'
import { ChecksPage } from '@/pages/checks-page'
import { parseWindow, type WindowKey } from '@/components/window-picker'
import { parseFixedPeriod, parseOverviewWindow, type FixedPeriod, type OverviewWindow } from '@/lib/overview-period'
import { HomePage } from '@/pages/home-page'
import { ErrorsPage } from '@/pages/errors-page'
import { OperationPage } from '@/pages/operation-page'
import { TracePage } from '@/pages/trace-page'
import { PerformancePage } from '@/pages/performance-page'
import { TracesPage } from '@/pages/traces-page'

const rootRoute = createRootRoute({ component: ObserverShell })

const indexRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  // `view`: which tab is open when boards share the Overview tab as tabs — a board's id; none: the standard overview.
  validateSearch: (search: Record<string, unknown>): Partial<FixedPeriod> & { window?: OverviewWindow; service?: string; view?: string } => ({
    view: typeof search.view === 'string' && /^[a-z0-9]{12}$/.test(search.view) ? search.view : undefined,
    window: parseOverviewWindow(search.window),
    service: typeof search.service === 'string' && search.service.trim() ? search.service.trim() : undefined,
    ...parseFixedPeriod(search.fromMs, search.toMs),
  }),
  component: HomePage,
})

// Filters live in the URL: shareable, back-button friendly, and agents can link to a ready-made search.
function validateTraceSearch(search: Record<string, unknown>): TraceSearch {
  const text = (v: unknown) => (typeof v === 'string' && v.trim() ? v.trim() : undefined)
  const minDurationMs = Number(search.minDurationMs)
  return {
    service: text(search.service),
    operation: text(search.operation),
    minDurationMs: Number.isFinite(minDurationMs) && minDurationMs > 0 ? minDurationMs : undefined,
    hasError: search.hasError === true || search.hasError === 'true' ? true : undefined,
    traffic: search.traffic === 'real' || search.traffic === 'checks' ? search.traffic : undefined,
  }
}

const tracesRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/traces',
  validateSearch: validateTraceSearch,
  component: TracesPage,
})

const traceRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/traces/$traceId',
  component: TracePage,
})

const errorsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/errors',
  validateSearch: (search: Record<string, unknown>): { window?: WindowKey; service?: string } => ({
    window: parseWindow(search.window),
    service: typeof search.service === 'string' && search.service.trim() ? search.service.trim() : undefined,
  }),
  component: ErrorsPage,
})

const checksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/checks',
  component: ChecksPage,
})

// The operation is a search parameter, not a path segment: names like "GET /api/inventory/[id]" contain slashes.
const operationRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/operation',
  validateSearch: (search: Record<string, unknown>): { name: string; service?: string; window?: WindowKey } => ({
    name: typeof search.name === 'string' ? search.name : '',
    service: typeof search.service === 'string' && search.service.trim() ? search.service.trim() : undefined,
    window: parseWindow(search.window),
  }),
  component: OperationPage,
})

const chatRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/chat',
  // `ask`: a question to send right away — how the regression banner hands over to the agents.
  validateSearch: (search: Record<string, unknown>): { ask?: string; draft?: string } => ({
    ask: typeof search.ask === 'string' && search.ask.trim() ? search.ask.trim() : undefined,
    draft: typeof search.draft === 'string' && search.draft.trim() ? search.draft.trim().slice(0, 2000) : undefined,
  }),
  component: ChatPage,
})

const performanceRoute = createRoute({ getParentRoute: () => rootRoute, path: '/performance', validateSearch: (search: Record<string, unknown>): { run?: string; report?: string; trace?: string; span?: string } => ({ span: typeof search.span === 'string' && /^[0-9a-f]{16}$/.test(search.span) ? search.span : undefined, trace: typeof search.trace === 'string' && /^[0-9a-f]{32}$/.test(search.trace) ? search.trace : undefined, run: typeof search.run === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(search.run) ? search.run : undefined, report: typeof search.report === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_-]{0,79}$/.test(search.report) ? search.report : undefined }), component: PerformancePage })

const SemanticPage = lazyRouteComponent(() => import('@/pages/semantic-page'), 'SemanticPage')

const semanticId = (value: unknown) => typeof value === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(value) ? value : undefined

const semanticRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/semantic',
  validateSearch: (search: Record<string, unknown>): { replay?: string; view?: 'feedback'; app?: string; session?: string; checkpoint?: string } => {
    return {
      replay: typeof search.replay === 'string' ? search.replay : undefined,
      view: search.view === 'feedback' ? 'feedback' : undefined,
      app: semanticId(search.app),
      session: semanticId(search.session),
      checkpoint: semanticId(search.checkpoint),
    }
  },
  component: SemanticPage,
})

const BoardsPage = lazyRouteComponent(() => import('@/pages/boards-page'), 'BoardsPage')
const BoardPage = lazyRouteComponent(() => import('@/pages/board-page'), 'BoardPage')

const GoalsPage = lazyRouteComponent(() => import('@/pages/goals-page'), 'GoalsPage')
// `period`: 24h, 7d (the default) or 30d — kept in the address so a goal and a shared link open on the same period.
const goalPeriod = (search: Record<string, unknown>): { period?: '24h' | '30d' | '7d' } => ({
  period: search.period === '24h' || search.period === '30d' || search.period === '7d' ? search.period : undefined,
})
const goalsRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/goals',
  validateSearch: (search: Record<string, unknown>): ReturnType<typeof goalPeriod> & { app?: string } => ({
    ...goalPeriod(search),
    app: semanticId(search.app),
  }),
  component: GoalsPage,
})
const GoalPage = lazyRouteComponent(() => import('@/pages/goal-page'), 'GoalPage')
const goalRoute = createRoute({ getParentRoute: () => rootRoute, path: '/goals/$goalId', validateSearch: goalPeriod, component: () => <GoalPage goalId={goalRoute.useParams().goalId} /> })

const boardsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/boards', component: BoardsPage })
const boardRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/boards/$boardId',
  // `ask` starts a normal new board. A session reference opens an editable draft instead.
  validateSearch: (search: Record<string, unknown>): {
    ask?: string; goalApp?: string; goalSession?: string; goalCheckpoint?: string
  } => ({
    ask: typeof search.ask === 'string' && search.ask.trim() ? search.ask.trim().slice(0, 2000) : undefined,
    goalApp: semanticId(search.goalApp),
    goalSession: semanticId(search.goalSession),
    goalCheckpoint: semanticId(search.goalCheckpoint),
  }),
  component: () => {
    const { ask, goalApp, goalSession, goalCheckpoint } = boardRoute.useSearch()
    return <BoardPage boardId={boardRoute.useParams().boardId} ask={ask}
      goalSource={goalApp && goalSession ? { app: goalApp, session: goalSession, checkpoint: goalCheckpoint } : undefined} />
  },
})

const TasksPage = lazyRouteComponent(() => import('@/pages/tasks-page'), 'TasksPage')

const tasksRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/tasks',
  validateSearch: (search: Record<string, unknown>): { task?: string } => ({
    task: typeof search.task === 'string' && /^[a-zA-Z0-9_-]{1,100}$/.test(search.task) ? search.task : undefined,
  }),
  component: () => <TasksPage taskId={tasksRoute.useSearch().task} />,
})

const UsagePage = lazyRouteComponent(() => import('@/pages/usage-page'), 'UsagePage')
const usageRoute = createRoute({ getParentRoute: () => rootRoute, path: '/usage', component: UsagePage })

const AlertsPage = lazyRouteComponent(() => import('@/pages/alerts-page'), 'AlertsPage')
const alertsRoute = createRoute({ getParentRoute: () => rootRoute, path: '/alerts', component: AlertsPage })

const FlowsPage = lazyRouteComponent(() => import('@/pages/flows-page'), 'FlowsPage')
const flowsRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/flows', component: FlowsPage,
  validateSearch: (search: Record<string, unknown>): FlowSearch & { view?: 'runs' } => {
    const days = Number(search.days)
    return {
      project: typeof search.project === 'string' && /^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(search.project) ? search.project : undefined,
      source: typeof search.source === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(search.source) ? search.source : undefined,
      workflow: typeof search.workflow === 'string' && search.workflow.length <= 128 ? search.workflow || undefined : undefined,
      status: flowStatuses.find(status => status === search.status),
      view: search.view === 'runs' ? 'runs' : undefined,
      days: days === 1 || days === 30 ? days : undefined,
    }
  },
})

const FlowRunPage = lazyRouteComponent(() => import('@/pages/flow-run-page'), 'FlowRunPage')
const flowRunRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/flows/$sourceId/runs/$runId', component: FlowRunPage,
  validateSearch: (search: Record<string, unknown>): { step?: string; attempt?: number } => ({
    step: typeof search.step === 'string' && search.step.length <= 256 ? search.step || undefined : undefined,
    attempt: typeof search.attempt === 'number' && Number.isSafeInteger(search.attempt) && search.attempt > 0 ? search.attempt : undefined,
  }),
})

const SettingsPage = lazyRouteComponent(() => import('@/pages/settings-page'), 'SettingsPage')
const settingsRoute = createRoute({
  getParentRoute: () => rootRoute, path: '/settings', component: SettingsPage,
  validateSearch: (search: Record<string, unknown>): { section?: 'database' | 'integrations' | 'connect' } => ({
    section: search.section === 'database' || search.section === 'integrations' || search.section === 'connect' ? search.section : undefined,
  }),
})

export const router = createRouter({ routeTree: rootRoute.addChildren([indexRoute, performanceRoute, errorsRoute, checksRoute, tracesRoute, traceRoute, operationRoute, chatRoute, boardsRoute, boardRoute, goalsRoute, goalRoute, semanticRoute, tasksRoute, usageRoute, alertsRoute, flowsRoute, flowRunRoute, settingsRoute]) })

declare module '@tanstack/react-router' {
  interface Register {
    router: typeof router
  }
}
