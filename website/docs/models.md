---
title: Models
---

# Models

The [AI agents](ai-agents.md) and the board chat need a model to write their answers. The observer runs without one
(the mock model), and you can pick one in the UI or with environment variables.

## Choose a model in Settings

Sign in as the owner and open **Settings → AI models**.

![Settings → AI models: Anthropic API chosen, a model from the public reference catalog and its rates per million tokens](/img/docs/settings-ai.png)

1. **Provider**:
   - **Server configuration**: whatever the environment variables below say;
   - **Mock**: the stand-in without tokens;
   - **Google Gemini**, **Anthropic API** or **OpenAI API**, with an API key;
   - **Kitana**: Claude or Codex through their CLIs, Ollama, or an API key.
2. **API key** (Gemini, Anthropic, OpenAI): enter one, or leave it empty to use the key the server already has.
3. **Model**: the list starts with models from a public reference catalog (LiteLLM's). **Load models with API key**
   asks the provider which models your key can use. **Enter a model ID manually** takes any ID. For Kitana, type the
   model ID.
4. **Estimated USD per million tokens**: choosing a model fills in reference rates for input, output and cached
   input. Check them against your provider's pricing (the link under them) and edit them to match your account.
5. **Save AI settings**.

The new model answers new investigations and board messages. Calls already running finish on the old one, and the
next investigation starts a fresh conversation.

A key you enter is kept in the observer's database (the local owner file, or PostgreSQL) and never sent back to the
browser. The field shows only that a key is configured. Restrict access to that database and to its backups.

## Or with environment variables

| `OBSERVE_AI` | Model |
|---|---|
| `mock` (default) | the deterministic stand-in: the whole pipeline runs without a model, tokens or a network |
| `real` | Gemini when `GEMINI_API_KEY` and `GEMINI_MODEL` are set, otherwise Kitana |

| Variable | Default | |
|---|---|---|
| `OBSERVE_KITANA_PROVIDERS` | `claude,codex,ollama,api-key` | the order Kitana tries; on a server without the CLIs use `api-key` with `ANTHROPIC_API_KEY` |
| `OBSERVE_KITANA_API_MODEL` | `claude-sonnet-5-5` | the model Kitana asks for through the API key |
| `OBSERVE_MODEL_TIMEOUT_MS` | `90000` | how long one model call may take before it is started again |

**Server configuration** in Settings uses these.

## What a model call costs in time

One investigation makes 7 to 12 model calls. A call that hangs is started again once. "Too many requests" (429) and
"overloaded" (5xx) are waited out and retried, up to a minute, as the provider asks. A free Gemini tier allows only a
few requests a minute, so an investigation may pause for that minute. A key without credits, a wrong key or a wrong
model name is explained in the chat in plain words.

## Usage & Costs

With a real model active, **Usage & Costs** appears in the sidebar. Owners can always open `/usage`, also to see
earlier usage. Choose the area (all, **Investigations**, **Boards** or **Applications**) and the period (the past 1,
7, 30 or 90 days). It shows the totals and each request with its time, area, tokens and estimated cost:

- tokens and the estimated USD from the rates you entered;
- calls whose provider sent no token counts (such as the current Kitana adapter) are marked, and so are totals with
  calls that were only partly priced or measured;
- rates apply when a call runs; questions from before usage was recorded have no usage.

Your apps can report their own model usage under **Applications**. Send `POST /api/usage/events` with the ingest key
(`x-api-key`) and `id`, `app`, `operation`, `started` (Unix milliseconds), `calls`, `input`, `output` and `estimated`,
plus `usd` and `traceId` when you have them. Use one stable `id` per event; a repeat with the same app and id counts
once. Leave prompts and responses out.
