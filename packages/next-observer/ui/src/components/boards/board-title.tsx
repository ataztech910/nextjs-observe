import { Pencil } from 'lucide-react'
import { useEffect, useRef, useState, type FormEvent } from 'react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'

export function BoardTitle({
  title, saving, onRename,
}: {
  title: string
  saving: boolean
  onRename: (title: string) => Promise<void>
}) {
  const [draft, setDraft] = useState<string>()
  const renameButton = useRef<HTMLButtonElement>(null)
  const restoreFocus = useRef(false)

  useEffect(() => {
    if (draft === undefined && !saving && restoreFocus.current) {
      restoreFocus.current = false
      renameButton.current?.focus()
    }
  }, [draft, saving])

  function close() {
    restoreFocus.current = true
    setDraft(undefined)
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    const next = draft?.trim()
    if (!next || saving) return
    if (next === title) {
      close()
      return
    }
    try {
      await onRename(next)
      close()
    } catch {
      // The board page displays the save error. Keep the draft available for another attempt.
    }
  }

  if (draft === undefined) {
    return (
      <div className="flex min-w-0 items-center gap-1">
        <h1 className="min-w-0 truncate text-2xl font-semibold tracking-tight" title={title}>{title}</h1>
        <Button type="button" variant="ghost" size="icon-sm" className="shrink-0"
          aria-label="Rename board" title="Rename board" disabled={saving}
          ref={renameButton}
          onClick={() => setDraft(title)}>
          <Pencil aria-hidden />
        </Button>
      </div>
    )
  }

  return (
    <form className="flex flex-wrap items-center gap-2" onSubmit={(event) => void submit(event)}
      onKeyDown={(event) => {
        if (event.key === 'Escape' && !saving) {
          event.preventDefault()
          close()
        }
      }}>
      <Input aria-label="Board name" className="min-w-28 flex-1" value={draft} maxLength={200} required autoFocus
        onFocus={(event) => event.currentTarget.select()} onChange={(event) => setDraft(event.target.value)} readOnly={saving} />
      <Button type="submit" size="sm" disabled={saving || !draft.trim()}>Save</Button>
      <Button type="button" size="sm" variant="ghost" disabled={saving} onClick={close}>Cancel</Button>
    </form>
  )
}
