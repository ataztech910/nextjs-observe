import { useState, type FormEvent } from 'react'
import { useMutation, useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'

export function RegistrationPage() {
  const owner = useQuery({ queryKey: ['owner-session'], queryFn: api.ownerStatus, retry: false })
  const [key, setKey] = useState('')
  const returnTo = new URLSearchParams(window.location.search).get('returnTo')
  const delivery = useMutation({ mutationFn: api.sendActivationKey })
  const activation = useMutation({
    mutationFn: () => api.activateInstallation(key, returnTo),
    onSuccess: ({ destination }) => window.location.replace(destination),
  })
  const signOut = useMutation({
    mutationFn: api.ownerSignOut,
    onSuccess: () => window.location.replace('/login'),
  })
  const email = owner.data?.enabled ? owner.data.email : undefined
  const error = activation.error ?? delivery.error ?? owner.error ?? signOut.error
  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault()
    if (!activation.isPending && key.trim()) activation.mutate()
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col justify-center gap-5 px-5 py-10">
      <div className="inline-flex items-center gap-2 text-sm font-semibold text-foreground">
        <span aria-hidden className="size-2.5 rounded-sm bg-signal shadow-[0_0_12px_var(--signal)]" />
        next-observer
      </div>
      <Card className="gap-5 px-6 py-6">
        <header className="space-y-2">
          <h1 className="text-xl font-semibold tracking-tight">Activate your free copy</h1>
          {email && <p className="break-all text-sm text-muted-foreground">Request an activation key for {email}.</p>}
        </header>
        <div className="space-y-2">
          <Button type="button" variant="outline" disabled={!email || delivery.isPending} onClick={() => delivery.mutate()}>
            {delivery.isPending ? 'Sending…' : delivery.isSuccess ? 'Send a new email' : 'Send me a free key'}
          </Button>
          {delivery.isSuccess && <p role="status" className="text-sm text-muted-foreground">Check your inbox for the activation key.</p>}
        </div>
        <form className="space-y-4" onSubmit={submit}>
          <label className="grid gap-1.5 text-sm" htmlFor="activation-key">
            Activation key
            <textarea id="activation-key" className="min-h-24 rounded-md border border-input bg-background px-3 py-2 font-mono text-sm"
              autoComplete="off" spellCheck={false} required maxLength={2048} value={key} onChange={(event) => setKey(event.target.value)} />
          </label>
          {error && <p role="alert" className="text-sm text-destructive">{error.message}</p>}
          <div className="flex items-center justify-between gap-3">
            <Button type="submit" disabled={!email || !key.trim() || activation.isPending}>{activation.isPending ? 'Activating…' : 'Activate'}</Button>
            <Button type="button" variant="ghost" disabled={signOut.isPending} onClick={() => signOut.mutate()}>Sign out</Button>
          </div>
        </form>
      </Card>
    </main>
  )
}
