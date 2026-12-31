// The design's code block (shared.tsx): a terminal or package-manager tabs, line numbers and a copy button.
import { useState } from 'react'
import { Check, Copy } from 'lucide-react'
import styles from './CodeBlock.module.css'

export function CopyButton({ text }: { text: string }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed') // e.g. no clipboard access: the command can still be selected by hand
    }
  }
  return (
    <button className={styles.copy} onClick={copy} aria-label={state === 'copied' ? 'Copied' : 'Copy command'}>
      {state === 'copied' ? <Check size={16} /> : <Copy size={16} />}
      {state !== 'idle' && <span className={styles.copyLabel}>{state === 'copied' ? 'Copied' : 'Copy manually'}</span>}
    </button>
  )
}

/** One command in a terminal, or one per tab (package managers) when `tabs` is given. */
export function CodeBlock({ code = '', tabs }: { code?: string; tabs?: Record<string, string> }) {
  const names = Object.keys(tabs ?? {})
  const [tab, setTab] = useState(names[0])
  const output = tabs ? tabs[tab] : code
  return (
    <div className={styles.code}>
      <div className={styles.codeHeader}>
        {tabs ? (
          <div className={styles.tabs} role="tablist" aria-label="Package manager">
            {names.map((m) => (
              <button key={m} role="tab" aria-selected={m === tab} onClick={() => setTab(m)}>{m}</button>
            ))}
          </div>
        ) : <span>Terminal</span>}
        <CopyButton text={output} />
      </div>
      <pre>
        {output.split('\n').map((line, i) => (
          <span className={styles.line} key={i}><span className={styles.lineNumber}>{i + 1}</span>{line}</span>
        ))}
      </pre>
    </div>
  )
}
