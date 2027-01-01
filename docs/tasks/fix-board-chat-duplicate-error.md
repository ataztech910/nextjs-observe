# The board chat shows a failed turn once, not twice

Asked: "любой" (the next step), after PR #325 left this under Later.

## Why
When the model fails (seen with a rejected key in the e2e of PR #325), the board chat shows the same sentence twice:

> Could not finish: The model provider rejected the API key — check the configured key …
>
> The model provider rejected the API key — check the configured key … (a red alert under it)

`src/boards/builder.ts` saves the failure as an assistant message ("Could not finish: …") and also emits an `error`
event; `ui/src/components/boards/board-chat.tsx` shows the history and puts every `error` event into the alert. Other
errors are not in the history and need the alert: an HTTP error before the stream (no model, busy, bad request), an
error thrown in `routes.ts` after the stream began, a network failure.

## Files
- `packages/next-observer/ui/src/lib/boards.ts` — a pure helper: given the turn's failure and the messages before and after the turn, the alert text, or none when the turn added an assistant message (the failure is in the history then).
- `packages/next-observer/ui/src/components/boards/board-chat.tsx` — `send` keeps the failure of the turn (from an `error` event or the caught error) and sets the alert only after the messages are refetched, through the helper. No flash of the alert before the history arrives.
- `packages/next-observer/test/boards-ui.test.ts` — the helper: a failure with a new assistant message → no alert; a failure with only the user's message saved, or nothing new → the alert; no failure → none.

## Out of scope
- The server: `builder.ts` and `routes.ts` keep emitting and saving as they do (the event stream is a contract).
- The main chat; the wording of the messages.

## Done when
- `npm test` and `npm run typecheck` in `packages/next-observer` pass; mutation check: the helper always returning the
  failure fails the new test.
- e2e on the packed tarball with the rejected Kitana key (as in #325): the board chat shows "Could not finish: …" once
  and no alert; after a reload the same one message is there.

## Later
- `/deploy` page cards; Step B (ingest keys in Settings).

Max lines: 60
Status: approved
