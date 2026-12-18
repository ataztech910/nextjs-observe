import { createHash } from 'node:crypto'
import { lstatSync, readFileSync, readdirSync } from 'node:fs'
import { basename, join } from 'node:path'

export const PLAYWRIGHT_FILE = /^[A-Za-z0-9][A-Za-z0-9._-]{0,150}\.(spec|test)\.tsx?$/
const DIRECTORY = /^[A-Za-z0-9_-]+$/
export const MAX_SPEC_BYTES = 1024 * 1024

export function deployedSpecs(root: string | undefined): string[] {
  if (!root) return []
  const specs: string[] = []
  function scan(path: string, depth: number) {
    for (const entry of readdirSync(join(root!, path), { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
      if (specs.length >= 250) return
      const child = `${path}/${entry.name}`
      if (entry.isFile() && PLAYWRIGHT_FILE.test(entry.name)) specs.push(child)
      if (depth < 5 && entry.isDirectory() && DIRECTORY.test(entry.name)) scan(child, depth + 1)
    }
  }
  try {
    if (lstatSync(join(root, 'e2e')).isDirectory()) scan('e2e', 0)
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error
  }
  return specs
}

export function matchDeployedSpec(root: string | undefined, specs: string[], file: { name: string; sha256: string }): string {
  const matches = root ? specs.filter((path) => {
    if (basename(path) !== file.name) return false
    const absolute = join(root, path)
    const stat = lstatSync(absolute)
    if (!stat.isFile() || stat.size > MAX_SPEC_BYTES) return false
    return createHash('sha256').update(readFileSync(absolute)).digest('hex') === file.sha256
  }) : []
  if (matches.length === 0) throw new Error(`“${file.name}” does not match a deployed test. Deploy this version or choose the server's copy.`)
  if (matches.length > 1) throw new Error(`Several deployed tests match “${file.name}”. Choose a specific path.`)
  return matches[0]
}
