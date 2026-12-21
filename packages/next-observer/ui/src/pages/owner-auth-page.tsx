import { useState, useSyncExternalStore, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

function watchSetupLink(update: () => void): () => void {
  window.addEventListener('hashchange', update)
  return () => window.removeEventListener('hashchange', update)
}

function setupLinkCode(): string | null {
  const code = new URLSearchParams(window.location.hash.slice(1)).get('setup')
  return code && /^[A-Za-z0-9_-]{43}$/.test(code) ? code : null
}

export function OwnerAuthPage({ setup }: { setup: boolean }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const retryUrl = new URLSearchParams(window.location.search).get('returnTo')
  const setupCode = useSyncExternalStore(watchSetupLink, setupLinkCode)
  const { data: status, isFetching, refetch } = useQuery({ queryKey: ['owner-session'], queryFn: api.ownerStatus, enabled: setup && !setupCode, retry: false })
  const directSetup = status?.enabled && status.setupWithoutCode
  const checking = setup && !setupCode && isFetching && !status
  const showCode = setup && !setupCode && !directSetup && !checking

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending || checking) return
    const values = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const result = await api.enterOwner(setup, {
        email: values.get('email'),
        password: values.get('password'),
        ...(setup && !directSetup ? { code: setupCode ?? values.get('code') } : {}),
        returnTo: retryUrl,
      })
      window.location.replace(result.destination)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
      if (directSetup) void refetch()
      setPending(false)
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-md flex-col justify-center gap-5 px-5 py-10">
      <div className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
        <span aria-hidden className="size-2.5 rounded-sm bg-signal shadow-[0_0_12px_var(--signal)]" />
        next-observer
      </div>
      <Card className="gap-5 px-6 py-6">
        <header className="space-y-2">
          <h1 className="text-xl font-semibold tracking-tight">{setup ? 'Create the instance owner' : 'Sign in to Observer'}</h1>
          {setup && <p className="text-sm text-muted-foreground">{showCode
            ? 'Open the one-time setup link shown when Observer started, or enter its setup code below.'
            : 'Use an email address and password to sign in to this Observer instance.'}</p>}
        </header>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {showCode && (
            <label className="grid gap-1.5 text-sm" htmlFor="owner-code">
              Setup code
              <Input type="password" id="owner-code" name="code" autoComplete="one-time-code" spellCheck={false} required maxLength={43} />
            </label>
          )}
          <label className="grid gap-1.5 text-sm" htmlFor="owner-email">
            Email
            <Input type="email" id="owner-email" name="email" autoComplete="username" required maxLength={254} />
          </label>
          <label className="grid gap-1.5 text-sm" htmlFor="owner-password">
            Password
            <Input type="password" id="owner-password" name="password" autoComplete={!setup ? 'current-password' : 'new-password'}
              aria-describedby={setup ? 'owner-password-hint' : undefined} required minLength={setup ? 12 : 1} maxLength={256} />
            {setup && <span id="owner-password-hint" className="text-xs text-muted-foreground">Use at least 12 characters.</span>}
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" disabled={pending || checking} type="submit">
            {pending ? (setup ? 'Creating owner…' : 'Signing in…') : (setup ? 'Create owner' : 'Sign in')}
          </Button>
        </form>
      </Card>
    </main>
  )
}
