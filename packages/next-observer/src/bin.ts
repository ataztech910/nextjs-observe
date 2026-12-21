#!/usr/bin/env node
import { spawn } from 'node:child_process'
import { run } from './cli.js'

let stopping = false
const shutdownSignal = new Promise<string>((resolve) => {
  // SIGHUP too (the terminal was closed): without a handler Node exits at once, skipping the shutdown below.
  for (const signal of ['SIGINT', 'SIGTERM', 'SIGHUP'] as const) {
    process.on(signal, () => {
      // Second Ctrl+C = don't wait for a graceful shutdown.
      if (stopping) process.exit(130)
      stopping = true
      resolve(signal)
    })
  }
})

async function readOwnerPassword(): Promise<string> {
  if (process.stdin.isTTY) throw new Error('Pipe the new password to this command.')
  const chunks: Buffer[] = []
  let length = 0
  for await (const chunk of process.stdin) {
    length += (chunk as Buffer).length
    if (length > 258) throw new Error('The password is too long.')
    chunks.push(chunk as Buffer)
  }
  return Buffer.concat(chunks).toString('utf8').replace(/\r?\n$/, '')
}

function openOwnerSetup(url: string): void {
  if (!process.stdin.isTTY || !process.stdout.isTTY || process.env.CI || process.env.SSH_CONNECTION || process.env.SSH_TTY) return
  const command = process.platform === 'darwin' ? 'open' : process.platform === 'win32' ? 'explorer.exe' : 'xdg-open'
  const browser = spawn(command, [url], { stdio: 'ignore' })
  // The setup link is already visible in the terminal if a browser isn't available.
  browser.on('error', () => {})
  browser.unref()
}

run(process.argv.slice(2), {
  env: process.env, cwd: process.cwd(), log: (line) => console.log(line), spawn, shutdownSignal, readOwnerPassword, openOwnerSetup,
}).then(
  (code) => process.exit(code),
  (error: unknown) => {
    console.error(error)
    process.exit(1)
  },
)
