import { useSyncExternalStore } from 'react'

const key = 'next-observer:application'
const changeEvent = 'next-observer:application-change'
let fallback: string | undefined

function readApplication() {
  try {
    return window.localStorage.getItem(key) ?? undefined
  } catch {
    return fallback
  }
}

function subscribe(listener: () => void) {
  window.addEventListener(changeEvent, listener)
  window.addEventListener('storage', listener)
  return () => {
    window.removeEventListener(changeEvent, listener)
    window.removeEventListener('storage', listener)
  }
}

export function usePreferredApplication() {
  return useSyncExternalStore(subscribe, readApplication, () => undefined)
}

export function rememberApplication(app: string | undefined) {
  fallback = app
  try {
    if (app) window.localStorage.setItem(key, app)
    else window.localStorage.removeItem(key)
  } catch {
    // Keep the preference for this tab when browser storage is unavailable.
  }
  window.dispatchEvent(new Event(changeEvent))
}
