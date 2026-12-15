export const OBSERVE_PROXY_REQUEST = /(?:\/__observe\/v1\/traces|\/api\/next-observe)(?=[/?#]|$)/

export function exportUrlPattern(url: string): RegExp {
  const target = url.split(/[?#]/, 1)[0].replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`${target}(?=[?#]|$)`)
}
