import { useState, type FormEvent } from 'react'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'

export function OwnerAuthPage({ setup }: { setup: boolean }) {
  const [pending, setPending] = useState(false)
  const [error, setError] = useState('')
  const retryUrl = new URLSearchParams(window.location.search).get('returnTo')

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (pending) return
    const values = new FormData(event.currentTarget)
    setPending(true)
    setError('')
    try {
      const result = await api.enterOwner(setup, {
        email: values.get('email'),
        password: values.get('password'),
        ...(setup ? { code: values.get('code') } : {}),
        returnTo: retryUrl,
      })
      window.location.replace(result.destination)
    } catch (failure) {
      setError(failure instanceof Error ? failure.message : String(failure))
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
          {setup && <p className="text-sm text-muted-foreground">Use the one-time setup code printed when Observer started.</p>}
        </header>
        <form className="space-y-4" onSubmit={(event) => void submit(event)}>
          {setup && (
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
          <Button className="w-full" disabled={pending} type="submit">
            {pending ? (setup ? 'Creating owner…' : 'Signing in…') : (setup ? 'Create owner' : 'Sign in')}
          </Button>
        </form>
      </Card>
    </main>
  )
}
