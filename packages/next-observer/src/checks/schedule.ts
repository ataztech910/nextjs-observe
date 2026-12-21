import { Cron } from 'croner'

const options = { timezone: 'UTC', unref: true } as const

export function parseCheckCron(value: string): string {
  const pattern = value.trim().replace(/\s+/g, ' ')
  if (pattern.length > 120 || pattern.split(' ').length !== 5) {
    throw new Error('Use a five-field cron expression, for example */15 * * * *.')
  }
  try {
    if (!new Cron(pattern, options).nextRun()) throw new Error('no future runs')
  } catch (error) {
    throw new Error(`Invalid cron schedule: ${(error as Error).message}`)
  }
  return pattern
}

export function startCheckCron(pattern: string, tick: () => void) {
  return new Cron(pattern, options, tick)
}
