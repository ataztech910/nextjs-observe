import { spawn } from 'node:child_process'
import { mkdir, symlink, writeFile } from 'node:fs/promises'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const maxRequest = 6 * 1024 * 1024 + 4096
const maxReport = 10 * 1024 * 1024
const filePattern = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(spec|test)\.tsx?$/
const controller = new AbortController()

function receiveJob() {
  let size = 0
  const chunks = []
  return new Promise((accept, reject) => {
    process.stdin.once('end', () => {
      controller.abort()
      reject(new Error('The caller disconnected.'))
    })
    process.stdin.once('error', reject)
    const receive = (chunk) => {
      size += chunk.length
      const end = chunk.indexOf(10)
      if (size > maxRequest) {
        process.stdin.off('data', receive)
        reject(new Error('The submitted test exceeded the size limit.'))
      } else if (end === -1) {
        chunks.push(chunk)
      } else {
        process.stdin.off('data', receive)
        chunks.push(chunk.subarray(0, end))
        accept(Buffer.concat(chunks).toString('utf8'))
      }
    }
    process.stdin.on('data', receive)
  })
}

function validate(data) {
  const job = JSON.parse(data)
  if (!job || !filePattern.test(job.filename) || typeof job.filename !== 'string'
    || typeof job.source !== 'string' || !job.source || Buffer.byteLength(job.source) > 1024 * 1024
    || !Number.isInteger(job.timeoutMs) || job.timeoutMs < 1000 || job.timeoutMs > 900_000) {
    throw new Error('Invalid Playwright test job.')
  }
  const url = new URL(job.baseUrl)
  if (!['https:', 'http:'].includes(url.protocol) || url.username || url.password) throw new Error('Invalid test application URL.')
  return { ...job, headers: {
    traceparent: String(job.headers?.traceparent ?? ''),
    'x-observe-check': String(job.headers?.['x-observe-check'] ?? ''),
  } }
}

function execute(job, directory) {
  const env = {
    PATH: '/usr/bin:/bin',
    HOME: directory,
    TMPDIR: directory,
    PLAYWRIGHT_BROWSERS_PATH: join(root, 'browsers'),
    PLAYWRIGHT_BASE_URL: job.baseUrl,
    OBSERVE_CHECK_HEADERS: JSON.stringify(job.headers),
    OBSERVE_PLAYWRIGHT_WORKSPACE: directory,
    FORCE_COLOR: '0',
  }
  return new Promise((resolveRun) => {
    const command = join(root, 'node_modules', '@playwright', 'test', 'cli.js')
    const child = spawn(process.execPath, [command, 'test', '--config', join(root, 'playwright.config.cjs'), '--reporter=json'], {
      cwd: root, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'],
    })
    const stdout = []
    const stderr = []
    let outputSize = 0
    let errorSize = 0
    let timedOut = false
    function kill() {
      if (!child.pid) return
      try { process.kill(-child.pid, 'SIGKILL') } catch { /* The process group already exited. */ }
    }
    const timer = setTimeout(() => { timedOut = true; kill() }, job.timeoutMs)
    controller.signal.addEventListener('abort', kill, { once: true })
    if (controller.signal.aborted) kill()
    child.stdout.on('data', (chunk) => {
      outputSize += chunk.length
      if (outputSize > maxReport) kill()
      else stdout.push(chunk)
    })
    child.stderr.on('data', (chunk) => {
      if (errorSize < 16 * 1024) stderr.push(chunk.subarray(0, 16 * 1024 - errorSize))
      errorSize += chunk.length
    })
    child.on('error', (error) => { if (!stderr.length) stderr.push(Buffer.from(error.message)) })
    child.on('close', (code) => {
      clearTimeout(timer)
      controller.signal.removeEventListener('abort', kill)
      resolveRun({ code, timedOut, stdout: outputSize > maxReport ? '' : Buffer.concat(stdout).toString('utf8'),
        stderr: outputSize > maxReport ? 'Playwright report exceeded the size limit.' : Buffer.concat(stderr).toString('utf8') })
    })
  })
}

let result
try {
  const job = validate(await receiveJob())
  const directory = process.env.RUNTIME_DIRECTORY
  if (!directory) throw new Error('No isolated workspace was created by systemd.')
  await symlink(join(root, 'node_modules'), join(directory, 'node_modules'), 'dir')
  const tests = join(directory, 'tests')
  await mkdir(tests, { mode: 0o700 })
  await writeFile(join(tests, job.filename), job.source, { flag: 'wx', mode: 0o600 })
  result = await execute(job, directory)
} catch (error) {
  result = { code: null, stdout: '', stderr: error.message, timedOut: false }
}
process.stdin.pause()
process.stdout.on('error', () => process.exit(1))
process.stdout.end(JSON.stringify(result))
