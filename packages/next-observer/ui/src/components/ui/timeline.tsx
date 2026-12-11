import type { ComponentProps, ReactNode } from 'react'
import { cn } from 'cn'

export function Timeline({ className, ...props }: ComponentProps<'ol'>) {
  return <ol data-slot="timeline" className={cn('min-w-0', className)} {...props} />
}

export function TimelineItem({ marker, active, tone = 'default', className, children, ...props }: ComponentProps<'li'> & {
  marker: ReactNode
  active?: boolean
  tone?: 'default' | 'danger'
}) {
  return <li data-slot="timeline-item"
    className={cn(
      'relative grid min-w-0 grid-cols-[2rem_minmax(0,1fr)] gap-3 pb-3 last:pb-0',
      'after:pointer-events-none after:absolute after:start-4 after:top-10 after:-bottom-2 after:border-s after:border-border last:after:hidden',
      className,
    )}
    {...props}>
    <span aria-hidden="true" data-slot="timeline-marker" className={cn(
      'relative z-10 mt-2 grid size-8 place-items-center rounded-full border bg-muted',
      active && 'border-signal/50 bg-card',
      tone === 'danger' ? 'text-destructive' : 'text-signal',
    )}>{marker}</span>
    {children}
  </li>
}
