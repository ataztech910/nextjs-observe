import { useQuery } from '@tanstack/react-query'
import { useOwnerSignOut } from '@/lib/owner-sign-out'
import { Link, Outlet } from '@tanstack/react-router'
import { useEffect, useState } from 'react'
import { Activity, Bell, ClipboardList, Coins, Gauge, GitFork, Layers3, LayoutDashboard, LayoutGrid, ListChecks, LogOut, Menu, ScanSearch, Settings, Target, TriangleAlert, X } from 'lucide-react'
import { LiveIndicator } from './live-indicator'
import { ObserverOffline } from './observer-offline'
import { RegressionBanner } from './regression-banner'
import { api } from '@/api'
import { showsPerformance } from '@/lib/navigation'

const destinations = [
  { to: '/', label: 'Overview', icon: LayoutDashboard },
  { to: '/errors', label: 'Errors', icon: TriangleAlert },
  { to: '/checks', label: 'Synthetic tests', icon: ListChecks },
  { to: '/traces', label: 'Traces', icon: Activity },
  { to: '/chat', label: 'Investigations', icon: ScanSearch },
  { to: '/boards', label: 'Boards', icon: LayoutGrid },
  { to: '/goals', label: 'Goals', icon: Target },
  { to: '/performance', label: 'Performance', icon: Gauge },
  { to: '/semantic', label: 'Semantic', icon: Layers3 },
  { to: '/tasks', label: 'Tasks', icon: ClipboardList },
  { to: '/flows', label: 'Flows', icon: GitFork },
  { to: '/usage', label: 'Usage & Costs', icon: Coins },
  { to: '/alerts', label: 'Alerts', icon: Bell },
  { to: '/settings', label: 'Settings', icon: Settings },
] as const

export function ObserverShell() {
  const [menuOpen, setMenuOpen] = useState(false)
  const owner = useQuery({ queryKey: ['owner-session'], queryFn: api.ownerStatus, retry: false, refetchInterval: 30_000 })
  const signOut = useOwnerSignOut()
  useEffect(() => {
    if (!owner.data?.enabled) return
    const destination = owner.data.setupRequired ? '/setup'
      : !owner.data.email ? '/login'
        : owner.data.registrationRequired ? '/activation' : undefined
    if (destination) {
      const returnTo = window.location.pathname + window.location.search + window.location.hash
      window.location.replace(`${destination}?returnTo=${encodeURIComponent(returnTo)}`)
    }
  }, [owner.data])
  const ToggleIcon = menuOpen ? X : Menu
  // Same query as the Performance page, so opening it does not ask again.
  const features = useQuery({ queryKey: ['performance-features'], queryFn: api.performanceFeatures, staleTime: Infinity })
  const hasOwnerAccess = Boolean(owner.data?.enabled && owner.data.email && !owner.data.registrationRequired)
  const chat = useQuery({ queryKey: ['chat-info'], queryFn: api.chatInfo, enabled: hasOwnerAccess })
  const flowSources = useQuery({ queryKey: ['flow-sources'], queryFn: api.flowSources, enabled: hasOwnerAccess, staleTime: 30_000, retry: false })
  const showsUsage = chat.data?.enabled && chat.data.mode === 'real'
  const shown = destinations.filter(({ to }) => {
    if (to === '/performance') return showsPerformance(features.data)
    if (to === '/flows') return hasOwnerAccess && Boolean(flowSources.data?.length)
    if (to === '/usage') return hasOwnerAccess && showsUsage
    if (to === '/settings' || to === '/alerts') return hasOwnerAccess
    return true
  })

  return <div className="min-h-dvh text-foreground md:grid md:grid-cols-[13rem_minmax(0,1fr)]">
    <aside className="sticky top-0 z-30 flex flex-col border-b border-sidebar-border bg-sidebar text-sidebar-foreground md:h-dvh md:border-r md:border-b-0">
      <div className="flex h-14 shrink-0 items-center justify-between border-b border-sidebar-border px-4 md:h-16">
        <Link to="/" onClick={() => setMenuOpen(false)} className="flex items-center gap-2 font-semibold tracking-tight">
          <span aria-hidden className="size-2.5 rounded-sm bg-signal shadow-[0_0_12px_var(--signal)]" />
          next-observer
        </Link>
        <button type="button" aria-label={menuOpen ? 'Close menu' : 'Open menu'} aria-expanded={menuOpen} aria-controls="observer-navigation"
          onClick={() => setMenuOpen(!menuOpen)} className="rounded-md p-2 text-muted-foreground hover:bg-sidebar-accent hover:text-sidebar-foreground md:hidden">
          <ToggleIcon aria-hidden className="size-5" />
        </button>
      </div>
      <nav id="observer-navigation" aria-label="Main navigation"
        className={`${menuOpen ? 'flex' : 'hidden'} max-h-[60dvh] flex-col gap-1 overflow-y-auto p-3 md:flex md:max-h-none md:flex-1`}>
        {shown.map(({ to, label, icon: Icon }) => (
          <Link key={to} to={to} activeOptions={{ exact: to === '/', includeSearch: false }} onClick={() => setMenuOpen(false)}
            className="flex min-h-9 items-center gap-3 rounded-md px-3 py-2 text-sm text-muted-foreground transition-colors hover:bg-sidebar-accent hover:text-sidebar-foreground [&.active]:bg-sidebar-accent [&.active]:font-medium [&.active]:text-sidebar-accent-foreground">
            <Icon aria-hidden className="size-4 shrink-0" />
            {label}
          </Link>
        ))}
      </nav>
      {owner.data?.enabled && owner.data.email && (
        <div className={`${menuOpen ? 'block' : 'hidden'} space-y-1 border-t border-sidebar-border px-3 py-2 md:block`}>
          <p className="truncate px-2 text-xs text-muted-foreground" title={owner.data.email}>{owner.data.email}</p>
          <button type="button" disabled={signOut.isPending} onClick={signOut.requestSignOut}
            className="flex w-full items-center gap-2 rounded-md px-2 py-1 text-xs text-sidebar-accent-foreground hover:bg-sidebar-accent">
            <LogOut aria-hidden className="size-3.5" />
            Sign out
          </button>
          {signOut.error && <p role="alert" className="px-2 text-xs text-destructive">Could not sign out. Try again.</p>}
        </div>
      )}
      <div className={`${menuOpen ? 'flex' : 'hidden'} shrink-0 items-center border-t border-sidebar-border px-4 py-4 md:flex`}>
        <LiveIndicator />
      </div>
    </aside>
    <div className="min-w-0">
      <ObserverOffline />
      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
        <Outlet />
      </main>
      <RegressionBanner />
    {signOut.dialog}
    </div>
  </div>
}
