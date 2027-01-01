import { describe, expect, it } from 'vitest'
import { appVariables, KEY_PLACEHOLDER } from '../ui/src/lib/connect.js'

describe('the app variables in Settings → Connect your app', () => {
  it('carry the key just created', () => {
    expect(appVariables('https://observer.example.com', 'obs_ingest_abc')).toBe('OBSERVE_ENDPOINT=https://observer.example.com\nOBSERVE_API_KEY=obs_ingest_abc')
  })

  it('name where the key comes from when the page has none to show', () => {
    expect(appVariables('http://127.0.0.1:4318')).toBe(`OBSERVE_ENDPOINT=http://127.0.0.1:4318\nOBSERVE_API_KEY=${KEY_PLACEHOLDER}`)
    expect(KEY_PLACEHOLDER).toContain('created below')
  })
})
