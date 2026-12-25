# A wrong or expired Gemini key is explained as a key problem, not as a bug

Asked: "Предлагаю: публикуешь, затем начинаю с ошибки про ключ — на неё пользователь натыкается первым." (agreed by
the maintainer after FLOW-10a)

## Why
A developer puts a Gemini key into Settings (or `GEMINI_API_KEY`) and asks the AI agents a question in the chat. When the
key is wrong or expired, Google answers HTTP 400 with "API key not valid. Please pass a valid API key." or "API key
expired. Please renew the API key." `explainModelError` treats every 400 as "this is a bug in next-observer or in a
custom specialist, not something to retry", so the developer looks for a bug instead of fixing the key. Found during the
FLOW-10a demo with the invalid test key. The chat should say the same thing it says for 401/403: check the configured
key.

## Files
- `packages/next-observer/src/agents/model-errors.ts` — in `case 400`, when the provider's message says the API key is
  not valid or expired (or carries `API_KEY_INVALID`), return the 401/403 key text; every other 400 keeps the bug text
- `packages/next-observer/test/model-errors.test.ts` — new lines in `explainModelError`: invalid key and expired key at
  400 give "check the configured key"; a schema 400 still gives "bug in next-observer"
- `packages/next-observer/package.json` — version 0.3.81

## Out of scope
- Other statuses and their texts; `parseModelError`, `isTransient`, `resilient-llm.ts`.
- `test/gemini-compat.test.ts` (its schema 400 must keep the bug text unchanged).
- README: its line "a key without credits, a wrong key or a wrong model name is explained in the chat in plain words"
  already promises this behaviour and becomes true; no new wording.
- Readable dates in the investigate-failed-flow skill (FLOW-10a finding b).

## Done when
- `npm test` and `npm run typecheck` pass in `packages/next-observer`; `test/gemini-compat.test.ts` unchanged and green.
- Mutation check: remove the new key check in `case 400` → the new invalid/expired key expectations fail.
- `npm run build`, then the explanation for a Gemini-shaped `ApiError { status: 400, message: '{"error":{"code":400,
  "message":"API key not valid. Please pass a valid API key.","status":"INVALID_ARGUMENT"}}' }` run through
  `parseModelError` + `explainModelError` from `dist/` reads "rejected the API key — check the configured key…".
- Scope check: `BASE_SHA=origin/master BRANCH=fix/observer-invalid-model-key node scripts/scope/check-pr.mjs` passes.

## Later
- Readable dates in the investigate-failed-flow skill output.

Max lines: 30
Status: approved
