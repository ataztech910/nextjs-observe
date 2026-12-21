// Picks the model for all agents from env:
//   OBSERVE_AI=mock (default) → MockLlm: no network, no tokens — for developing tools, UI and the chat pipeline
//   OBSERVE_AI=real           → Gemini when GEMINI_API_KEY is set (model name from GEMINI_MODEL, never hardcoded),
//                               otherwise Kitana (Claude / Codex CLI, Ollama or API key — see @kitana-sdk/adk;
//                               OBSERVE_KITANA_PROVIDERS / OBSERVE_KITANA_API_MODEL, see kitanaOptions)
import { Gemini, type BaseLlm } from '@google/adk'
import { MockLlm } from './mock-llm.js'

export type AiMode = 'mock' | 'real'
export type Env = Record<string, string | undefined>

export function resolveAiMode(env: Env): AiMode {
  const mode = env.OBSERVE_AI ?? 'mock'
  if (mode !== 'mock' && mode !== 'real') throw new Error(`OBSERVE_AI must be "mock" or "real", got "${mode}"`)
  return mode
}

export async function getModel(env: Env = process.env): Promise<BaseLlm | string> {
  if (resolveAiMode(env) === 'mock') return new MockLlm()
  if (env.GEMINI_API_KEY) {
    if (!env.GEMINI_MODEL) throw new Error('GEMINI_API_KEY is set but GEMINI_MODEL is not — set the Gemini model name to use')
    return env.OBSERVE_UI_GEMINI === 'on' ? new Gemini({ model: env.GEMINI_MODEL, apiKey: env.GEMINI_API_KEY }) : env.GEMINI_MODEL
  }
  const directKey = env.OBSERVE_UI_ANTHROPIC_KEY || env.OBSERVE_UI_OPENAI_KEY
  if (directKey && env.OBSERVE_KITANA_MODEL) {
    const { ApiModel } = await import('./api-model.js')
    return new ApiModel(env.OBSERVE_KITANA_MODEL, env.OBSERVE_UI_ANTHROPIC_KEY ? 'anthropic' : 'openai', directKey)
  }
  const { KitanaLlm } = await import('@kitana-sdk/adk')
  return new KitanaLlm(kitanaOptions(env) as ConstructorParameters<typeof KitanaLlm>[0])
}

const PROVIDERS = ['claude', 'codex', 'ollama', 'api-key']

/**
 * Kitana's settings from env. On a server there is no Claude/Codex CLI: OBSERVE_KITANA_PROVIDERS=api-key goes straight to
 * the API (ANTHROPIC_API_KEY) instead of failing through the CLIs on every call; OBSERVE_KITANA_API_MODEL names the API
 * model (Kitana's own default for it is an older one).
 */
export function kitanaOptions(env: Env): { model: string; chain?: string[]; models?: Record<string, string> } {
  const chain = env.OBSERVE_KITANA_PROVIDERS?.split(',').map((p) => p.trim()).filter(Boolean)
  const unknown = chain?.filter((p) => !PROVIDERS.includes(p)) ?? []
  if (unknown.length) throw new Error(`OBSERVE_KITANA_PROVIDERS: unknown provider ${unknown.join(', ')} (use ${PROVIDERS.join(', ')})`)
  return {
    model: env.OBSERVE_KITANA_MODEL ?? 'auto',
    ...(chain?.length ? { chain } : {}),
    models: { 'api-key': env.OBSERVE_KITANA_API_MODEL ?? 'claude-sonnet-5-5' },
  }
}
