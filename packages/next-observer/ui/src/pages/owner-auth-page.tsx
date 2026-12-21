import { useEffect, useMemo, useState, useSyncExternalStore, type FormEvent } from 'react'
import { useQuery } from '@tanstack/react-query'
import { api } from '@/api'
import { Button } from '@/components/ui/button'
import { Card } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Check, Eye, EyeOff, Minus } from 'lucide-react'
import type zxcvbn from 'zxcvbn'
import { OWNER_PASSWORD_MAX_BYTES, ownerPasswordRequirements } from '../../../src/auth/password-policy'

function watchSetupLink(update: () => void): () => void {
  window.addEventListener('hashchange', update)
  return () => window.removeEventListener('hashchange', update)
}

function setupLinkCode(): string | null {
  const code = new URLSearchParams(window.location.hash.slice(1)).get('setup')
  return code && /^[A-Za-z0-9_-]{43}$/.test(code) ? code : null
}

function OwnerPasswordField({ setup }: { setup: boolean }) {
  const [visible, setVisible] = useState(false)
  const autocomplete = setup
    ? 'new-password'
    : 'current-password'
  const [password, setPassword] = useState('')
  const [estimate, setEstimate] = useState<typeof zxcvbn | null>(null)
  useEffect(() => {
    if (!setup) return
    let mounted = true
    void import('zxcvbn').then(({ default: calculator }) => {
      if (mounted) setEstimate(() => calculator)
    }).catch(() => { /* The required rules still work if the optional estimator is unavailable. */ })
    return () => { mounted = false }
  }, [setup])

  const rules = ownerPasswordRequirements(password)
  const eligible = rules.every(({ met }) => met)
  const score = useMemo(() => setup && password && estimate ? estimate(password).score : undefined, [setup, password, estimate])
  const ready = eligible && (score === undefined || score >= 3)
  const summary = !password ? 'Enter a password' : !eligible ? 'Requirements incomplete'
    : score === undefined ? 'Requirements met' : score >= 3 ? 'Strong' : score === 2 ? 'Fair' : 'Weak'
  const progress = !password ? 0 : score === undefined ? (eligible ? 100 : 30) : (score + 1) * 20

  return (
    <div className="grid gap-1.5 text-sm">
      <label htmlFor="owner-password">Password</label>
      <div className="relative">
        <Input type={visible ? 'text' : 'password'} id="owner-password" name="password"
          autoComplete={autocomplete} spellCheck={false}
          aria-describedby={setup ? 'owner-password-rules owner-password-strength' : undefined}
          required maxLength={OWNER_PASSWORD_MAX_BYTES} className="pr-10"
          onChange={setup ? (event) => setPassword(event.currentTarget.value) : undefined} />
        <Button type="button" variant="ghost" size="icon-sm"
          className="absolute inset-y-0 right-1 my-auto text-muted-foreground"
          aria-label={visible ? 'Hide password' : 'Show password'} aria-controls="owner-password"
          onClick={() => setVisible((previous) => !previous)}>
          {visible ? <EyeOff aria-hidden /> : <Eye aria-hidden />}
        </Button>
      </div>
      {setup && (
        <>
          <div className="h-1 overflow-hidden rounded-full bg-muted" role="progressbar"
            aria-label="Password strength" aria-valuemin={0} aria-valuemax={100} aria-valuenow={progress} aria-valuetext={summary}>
            <div className={`h-full rounded-full transition-[width,background-color] motion-reduce:transition-none ${ready ? 'bg-emerald-500' : 'bg-red-500'}`}
              style={{ width: `${progress}%` }} />
          </div>
          <div id="owner-password-strength" aria-live="polite" className="flex justify-between gap-2 text-xs">
            <span className="text-muted-foreground">Password strength</span>
            <span className={!password ? 'text-muted-foreground' : ready ? 'text-emerald-600 dark:text-emerald-400' : 'text-red-600 dark:text-red-400'}>{summary}</span>
          </div>
          <ul id="owner-password-rules" className="grid gap-1 text-xs">
            {rules.filter((rule, index) => index < rules.length - 1 || !rule.met).map(({ label, met }) => (
              <li key={label} className={`flex items-center gap-1.5 ${password && met ? 'text-emerald-600 dark:text-emerald-400' : 'text-muted-foreground'}`}>
                {met ? <Check className="size-3.5" aria-hidden /> : <Minus className="size-3.5" aria-hidden />}
                <span className="sr-only">{met ? 'Met: ' : 'Not met: '}</span>{label}
              </li>
            ))}
          </ul>
        </>
      )}
    </div>
  )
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
    const password = values.get('password')
    if (setup && (typeof password !== 'string' || ownerPasswordRequirements(password).some((rule) => !rule.met))) {
      setError('Meet the password requirements to continue.')
      return
    }
    setPending(true)
    setError('')
    try {
      const result = await api.enterOwner(setup, {
        email: values.get('email'),
        password,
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
          <OwnerPasswordField setup={setup} />
          {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
          <Button className="w-full" disabled={pending || checking} type="submit">
            {pending ? (setup ? 'Creating owner…' : 'Signing in…') : (setup ? 'Create owner' : 'Sign in')}
          </Button>
        </form>
      </Card>
    </main>
  )
}
