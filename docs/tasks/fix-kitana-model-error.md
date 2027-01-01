# A rejected model key through Kitana is explained in plain words, not as raw JSON

Asked: "вроде работает дае если модели нет - просто не откликается ии" (the droplet, 2026-12-30), then "любой" for
the next step.

## Why
On the droplet the chat showed nothing useful when Anthropic rejected the key. Reproduced on master (2027-01-01):
`collector --demo`, `OBSERVE_AI=real`, `OBSERVE_KITANA_PROVIDERS=api-key`, an invalid `ANTHROPIC_API_KEY`. The AI is
not silent: the chat, the board chat and the detector's own investigations all end with an error. But the person
reads the router's raw text:

> All providers in chain failed. Last error: 401 {"type":"error","error":{"type":"authentication_error","message":"invalid x-api-key"},"request_id":"req_…"}

`explainModelError` already turns a 401 into "The model provider rejected the API key — check the configured key and
its model permissions. Provider: …", and Models / the README promise exactly that. It never runs here:
`parseModelError` reads the status only from `error.status` and the provider body only when the whole message is
JSON. Kitana's router (`@kitana-sdk/core`, `router.js`) throws a plain `Error` whose message is
`All providers in chain failed. Last error: <status> <JSON body>`.

Found during the e2e (added with the owner's yes, budget 60 → 100): Kitana's ADK model (`@kitana-sdk/adk`,
`KitanaLlm.js`) does not throw that error either. It answers the call with `{ errorCode: 'KITANA_PROVIDER_FAILED',
errorMessage }`, which `ResilientLlm` passes on untouched, and `investigator.ts` / `boards/builder.ts` show as is.

## Files
- `packages/next-observer/src/agents/model-errors.ts` — `parseModelError`: without `error.status`, read a `Last error: <3-digit status> <JSON>` message (Kitana's router) as that status and that body, so the provider's own message is found the same way. Nothing else changes: an error with `status`, a JSON body, or plain text is read as before.
- `packages/next-observer/src/agents/resilient-llm.ts` — an answer with `errorMessage`, before any other part of the answer, is treated as the error it reports: the same parse, explanation, retry for 429/5xx and `onError`. An `errorMessage` without a known status is passed on exactly as before.
- `packages/next-observer/test/model-errors.test.ts` — Kitana's 401 is parsed (status, "invalid x-api-key") and explained as a rejected key; a Kitana 429 is transient; a Kitana message with no status (a CLI provider's failure) passes through unchanged. `ResilientLlm` with a model that answers like `KitanaLlm`: a 401 answer becomes the explained error, a 429 answer is waited for and retried, an answer without a status is passed on unchanged.

## Out of scope
- The board chat showing the error twice ("Could not finish: …" and the alert below): its own step.
- Kitana itself (not this repository), the Gemini and direct-key paths (they set `status` already), retries.
- Side effect, stated: a Kitana chain that ends in 429/5xx now counts as transient, so `ResilientLlm` waits and calls
  again, as it already does for Gemini and the direct key.

## Done when
- `npm test` and `npm run typecheck` in `packages/next-observer` pass.
- Mutation check: without the new branch in `parseModelError`, and separately without the `errorMessage` check in
  `ResilientLlm`, the new tests fail.
- The same reproduction on the built package: the chat, the board chat and a detector investigation show "The model
  provider rejected the API key — …" with "Provider: invalid x-api-key", and no raw JSON.

## Later
- The board chat's duplicate error line.
- `/deploy` page cards; Step B (ingest keys in Settings).

Max lines: 100
Status: approved
