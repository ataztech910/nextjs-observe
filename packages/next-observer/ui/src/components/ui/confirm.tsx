import { useCallback, useEffect, useId, useRef, useState, type ReactNode } from 'react'
import { Button } from '@/components/ui/button'

interface Question { title: string; body?: ReactNode; action: string; resolve: (yes: boolean) => void }

/**
 * A confirmation before something that cannot be taken back (deleting a block, a board). A real modal dialog — the
 * page behind it is inert, Escape and a click outside answer "no" — instead of the browser's window.confirm.
 * Returns the dialog to render and `ask`, which resolves true only on the explicit action.
 */
export function useConfirm(): [ReactNode, (question: Omit<Question, 'resolve'>) => Promise<boolean>] {
  const [question, setQuestion] = useState<Question>()
  const titleId = useId()
  const dialog = useRef<HTMLDialogElement>(null)
  const ask = useCallback((q: Omit<Question, 'resolve'>) => new Promise<boolean>((resolve) => setQuestion({ ...q, resolve })), [])
  const answer = useCallback((yes: boolean) => {
    question?.resolve(yes)
    setQuestion(undefined)
  }, [question])

  useEffect(() => {
    if (question && !dialog.current?.open) dialog.current?.showModal()
    if (!question && dialog.current?.open) dialog.current.close()
  }, [question])

  const element = (
    <dialog
      ref={dialog}
      aria-labelledby={titleId}
      onCancel={(event) => { event.preventDefault(); answer(false) }}
      onClick={(event) => { if (event.target === dialog.current) answer(false) }}
      className="m-auto w-[min(26rem,calc(100vw-2rem))] rounded-xl border bg-card p-0 text-card-foreground shadow-xl backdrop:bg-black/50"
    >
      {question && (
        <div className="space-y-4 p-5" data-testid="confirm-dialog">
          <h2 id={titleId} className="font-semibold">{question.title}</h2>
          {question.body && <div className="text-sm text-muted-foreground">{question.body}</div>}
          <div className="flex justify-end gap-2">
            <Button variant="ghost" onClick={() => answer(false)} autoFocus>Cancel</Button>
            <Button variant="destructive" onClick={() => answer(true)}>{question.action}</Button>
          </div>
        </div>
      )}
    </dialog>
  )
  return [element, ask]
}
