import { readFileSync } from 'node:fs'
import { describe, expect, it } from 'vitest'

// The npm registry keeps only the first 65,536 characters of a README for the package page; a longer one is cut
// and the page shows "This package does not have a README".
const LIMIT = 64_000

describe('README', () => {
  it('stays under the npm README limit', () => {
    const length = readFileSync(new URL('../README.md', import.meta.url), 'utf8').length
    expect(length, `README.md has ${length} characters; move a reference section to the docs site (website/docs)`).toBeLessThan(LIMIT)
  })
})
