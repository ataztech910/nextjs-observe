import { ArrowUp, Loader2 } from 'lucide-react'
import { useState, type KeyboardEvent, type ReactNode } from 'react'
import { cn } from '@/lib/utils'

/** Enter sends, Shift+Enter inserts a new line. */
export function PromptBox({ onSend, busy, placeholder, label = 'What the board should show', large, status, autoFocus, initialText, requireEdit }: {
  onSend: (text: string) => void
  busy?: boolean
  placeholder: string
  label?: string
  large?: boolean
  /** A line under the box: what the conversation is working on. */
  status?: ReactNode
  autoFocus?: boolean
  initialText?: string
  requireEdit?: boolean
}) {
  const [text, setText] = useState(initialText ?? '')
  const canSend = Boolean(text.trim()) && (!requireEdit || text.trim() !== initialText?.trim())
  const send = () => {
    const value = text.trim()
    if (!canSend || busy) return
    onSend(value)
    setText('')
  }
  const onKey = (event: KeyboardEvent<HTMLTextAreaElement>) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
      event.preventDefault()
      send()
    }
  }
  return (
    <form className="rounded-2xl border bg-card shadow-sm transition-colors focus-within:border-conversation/60" onSubmit={(event) => { event.preventDefault(); send() }}>
      <textarea
        aria-label={label}
        value={text}
        maxLength={2000}
        rows={large ? 3 : 2}
        autoFocus={autoFocus}
        placeholder={placeholder}
        onChange={(event) => setText(event.target.value)}
        onKeyDown={onKey}
        className={cn('block w-full resize-none bg-transparent px-4 pt-3 placeholder:text-muted-foreground focus:outline-none', large ? 'text-base' : 'text-sm')}
      />
      <div className="flex items-center gap-2 px-3 pb-2.5">
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground" role="status">{status ?? 'Enter to send · Shift+Enter for a new line'}</span>
        <button type="submit" aria-label="Send" disabled={busy || !canSend} className="rounded-xl bg-conversation p-2 text-background transition-opacity focus-visible:ring-2 focus-visible:ring-conversation/60 disabled:opacity-40">
          {busy ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <ArrowUp className="size-4" aria-hidden />}
        </button>
      </div>
    </form>
  )
}

export function Suggestions({ items, onPick, disabled }: { items: string[]; onPick: (text: string) => void; disabled?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2">
      {items.map((item) => (
        <button key={item} type="button" disabled={disabled} onClick={() => onPick(item)}
          className="rounded-full border bg-card px-3 py-1.5 text-left text-xs text-muted-foreground transition-colors hover:border-conversation/50 hover:text-foreground disabled:opacity-50">
          {item}
        </button>
      ))}
    </div>
  )
}
