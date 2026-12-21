import type { ReactNode } from 'react'
import { cn } from '@/lib/utils'

export function ConversationPanel({
  as: Panel = 'section', label, className, children,
}: {
  as?: 'aside' | 'section'
  label: string
  className?: string
  children: ReactNode
}) {
  return (
    <Panel aria-label={label} className={cn('flex min-h-0 min-w-0 flex-col gap-3 rounded-xl border border-conversation/20 bg-card/50 p-3', className)}>
      {children}
    </Panel>
  )
}

export function ConversationMessage({
  role, children, className,
}: {
  role: 'user' | 'assistant'
  children: ReactNode
  className?: string
}) {
  return (
    <div className={cn(
      'min-w-0 rounded-lg border px-3 py-2 text-sm [overflow-wrap:anywhere]',
      role === 'user' ? 'ml-auto w-fit max-w-[90%] border-conversation/20 bg-conversation/10' : 'mr-6 bg-card/70',
      className,
    )}>
      {children}
    </div>
  )
}
