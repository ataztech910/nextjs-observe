import { BaseLlm, type BaseLlmConnection, type LlmRequest, type LlmResponse } from '@google/adk'
import { extractText } from '@kitana-sdk/adk'
import type { Content, FunctionDeclaration, Part } from '@google/genai'
import { z } from 'zod'

const args = z.record(z.string(), z.unknown())
const tokens = z.number().int().nonnegative()
const claudeResponse = z.object({
  content: z.array(z.object({ type: z.string(), id: z.string().optional(), name: z.string().optional(), text: z.string().optional(), input: args.optional() })),
  usage: z.object({ input_tokens: tokens, output_tokens: tokens, cache_read_input_tokens: tokens.nullish(), cache_creation_input_tokens: tokens.nullish() }).optional(),
})
const openaiResponse = z.object({
  choices: z.array(z.object({ message: z.object({
    content: z.string().nullish(),
    refusal: z.string().nullish(),
    tool_calls: z.array(z.object({ id: z.string(), function: z.object({ name: z.string(), arguments: z.string() }) })).optional(),
  }) })),
  usage: z.object({
    prompt_tokens: tokens, completion_tokens: tokens, total_tokens: tokens,
    prompt_tokens_details: z.object({ cached_tokens: tokens.optional(), cache_write_tokens: tokens.optional() }).nullish(),
  }).nullish(),
})

function toolSchema(tool: FunctionDeclaration): object {
  const schema = tool.parametersJsonSchema ?? tool.parameters
  return schema && typeof schema === 'object' ? schema : { type: 'object', properties: {} }
}

function callId(part: { id?: string; name?: string }): string {
  return part.id || part.name || 'tool'
}

function claudeMessages(contents: Content[]) {
  return contents.flatMap(content => {
    const blocks = (content.parts ?? []).flatMap<unknown>(part => {
      if (part.functionCall) return [{ type: 'tool_use', id: callId(part.functionCall), name: part.functionCall.name, input: part.functionCall.args ?? {} }]
      if (part.functionResponse) return [{ type: 'tool_result', tool_use_id: callId(part.functionResponse), content: JSON.stringify(part.functionResponse.response ?? {}) }]
      return part.text && !part.thought ? [{ type: 'text', text: part.text }] : []
    })
    return blocks.length ? [{ role: content.role === 'model' ? 'assistant' : 'user', content: blocks }] : []
  })
}

function openaiMessages(contents: Content[]) {
  return contents.flatMap<unknown>(content => {
    const parts = content.parts ?? []
    const text = parts.flatMap(part => part.text && !part.thought ? [part.text] : []).join('\n')
    const calls = parts.flatMap(({ functionCall }) => functionCall ? [{
      id: callId(functionCall), type: 'function',
      function: { name: functionCall.name, arguments: JSON.stringify(functionCall.args ?? {}) },
    }] : [])
    const results = parts.flatMap(({ functionResponse }) => functionResponse ? [{
      role: 'tool', tool_call_id: callId(functionResponse), content: JSON.stringify(functionResponse.response ?? {}),
    }] : [])
    return [
      ...results,
      ...(text || calls.length ? [{ role: content.role === 'model' ? 'assistant' : 'user', content: text || null, ...(calls.length ? { tool_calls: calls } : {}) }] : []),
    ]
  })
}

function openaiArgs(text: string) {
  try { return args.parse(JSON.parse(text)) }
  catch { throw new Error('The model returned invalid arguments for a tool.') }
}

export class ApiModel extends BaseLlm {
  constructor(model: string, private readonly provider: 'anthropic' | 'openai', private readonly key: string, private readonly fetcher = fetch) {
    super({ model })
  }

  async *generateContentAsync(request: LlmRequest, _stream = false, signal?: AbortSignal): AsyncGenerator<LlmResponse, void> {
    const tools = Object.values(request.toolsDict ?? {}).flatMap(tool => {
      const declaration = tool._getDeclaration()
      return declaration ? [declaration] : []
    })
    const system = extractText(request.config?.systemInstruction)
    const model = request.model ?? this.model
    const claude = this.provider === 'anthropic'
    const body = claude ? {
      model, max_tokens: 4096, system, messages: claudeMessages(request.contents),
      ...(tools.length ? { tools: tools.map(tool => ({ name: tool.name, description: tool.description, input_schema: toolSchema(tool) })) } : {}),
    } : {
      model, messages: [...(system ? [{ role: 'system', content: system }] : []), ...openaiMessages(request.contents)],
      ...(tools.length ? { tools: tools.map(tool => ({ type: 'function', function: { name: tool.name, description: tool.description, parameters: toolSchema(tool) } })) } : {}),
    }
    const response = await this.fetcher(claude ? 'https://api.anthropic.com/v1/messages' : 'https://api.openai.com/v1/chat/completions', {
      method: 'POST', signal, redirect: 'error',
      headers: {
        'content-type': 'application/json',
        ...(claude ? { 'x-api-key': this.key, 'anthropic-version': '2023-06-01' } : { authorization: `Bearer ${this.key}` }),
      },
      body: JSON.stringify(body),
    })
    if (!response.ok) {
      const retryHeader = response.headers.get('retry-after')
      const seconds = Number(retryHeader)
      const retry = retryHeader && Number.isFinite(seconds) ? ` Retry in ${seconds}s.` : ''
      const value = await response.json().catch(() => undefined) as { error?: { message?: unknown } } | undefined
      const providerMessage = typeof value?.error?.message === 'string' ? value.error.message.split(this.key).join('[redacted]').slice(0, 1000) : ''
      throw Object.assign(new Error(`Model API returned HTTP ${response.status}.${retry} ${providerMessage}`.trim()), { status: response.status === 529 ? 503 : response.status })
    }
    const value: unknown = await response.json()
    let parts: Part[]
    let usage: LlmResponse['usageMetadata']
    let unpriced = false
    if (claude) {
      const answer = claudeResponse.parse(value)
      parts = answer.content.flatMap<Part>(block => {
        if (block.type === 'tool_use' && block.name) return [{ functionCall: { id: block.id, name: block.name, args: block.input } }]
        return block.type === 'text' && block.text ? [{ text: block.text }] : []
      })
      if (answer.usage) {
        const { input_tokens, output_tokens, cache_read_input_tokens, cache_creation_input_tokens } = answer.usage
        const input = input_tokens + (cache_read_input_tokens ?? 0) + (cache_creation_input_tokens ?? 0)
        usage = { promptTokenCount: input, candidatesTokenCount: output_tokens, totalTokenCount: input + output_tokens, cachedContentTokenCount: cache_read_input_tokens ?? 0 }
        unpriced = Boolean(cache_creation_input_tokens)
      }
    } else {
      const answer = openaiResponse.parse(value)
      const message = answer.choices[0]?.message
      const text = message?.content ?? message?.refusal
      parts = text ? [{ text }] : []
      for (const call of message?.tool_calls ?? []) {
        parts.push({ functionCall: { id: call.id, name: call.function.name, args: openaiArgs(call.function.arguments) } })
      }
      if (answer.usage) {
        const { prompt_tokens, completion_tokens, total_tokens, prompt_tokens_details } = answer.usage
        usage = { promptTokenCount: prompt_tokens, candidatesTokenCount: completion_tokens, totalTokenCount: total_tokens, cachedContentTokenCount: prompt_tokens_details?.cached_tokens ?? 0 }
        unpriced = Boolean(prompt_tokens_details?.cache_write_tokens)
      }
    }
    yield { content: { role: 'model', parts }, usageMetadata: usage, turnComplete: true, customMetadata: { unpriced } }
  }

  async connect(_request: LlmRequest): Promise<BaseLlmConnection> {
    throw new Error('This AI model supports text conversations.')
  }
}
