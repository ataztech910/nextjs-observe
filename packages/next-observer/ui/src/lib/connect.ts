/** A stand-in for the key when the page has none to show: the one just created is the only key it ever sees. */
export const KEY_PLACEHOLDER = "<a key created below, or the observer's OBSERVE_API_KEY>"

/** What the app sets in its environment: this observer's address and the key just created, when there is one. */
export function appVariables(endpoint: string, newKey?: string): string {
  return `OBSERVE_ENDPOINT=${endpoint}\nOBSERVE_API_KEY=${newKey ?? KEY_PLACEHOLDER}`
}
