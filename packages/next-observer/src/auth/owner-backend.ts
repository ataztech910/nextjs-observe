type Awaitable<T> = T | Promise<T>

export interface OwnerBackend {
  readonly setupCode: string | undefined
  readonly ownerEmail: Awaitable<string | undefined>
  status(token?: string): Awaitable<{ setupRequired: boolean; email?: string }>
  setup(code: unknown, email: unknown, password: unknown, replace?: string): Promise<string>
  signIn(email: unknown, password: unknown, replace?: string): Promise<string>
  signOut(token?: string): Awaitable<void>
  installation(): Awaitable<{ id: string; activationKey: string | null }>
  activateInstallation(key: string): Awaitable<void>
}
