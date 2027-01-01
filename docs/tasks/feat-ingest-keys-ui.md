# Create and revoke ingest keys in Settings → Connect your app (step B2 of 3)

Asked: "Возьмите ключ: … может создавать его прямо из обзервера в настройках ?", then "да" to step B1 (#328, the
API), merged.

## Why
B1 added `GET`/`POST /api/settings/ingest-keys`, but nobody can use it without curl. The owner opens **Settings →
Connect your app** to connect an app. That is where they should create a key, copy it once and revoke it later.

## What B2 does
- The **Ingest key** section gets:
  - a form with a label (required, at most 80 characters) and a **Create key** button;
  - the new key shown once, in a password field with **Copy key** and the line "Copy it now: Observer shows this key once";
  - the list of created keys: label, creation date and **Revoke**. Revoke asks for confirmation. The confirmation says
    that apps sending this key are refused, and that with no key left (and no `OBSERVE_API_KEY`) telemetry is
    accepted without a key again.
- The **Address** block puts the new key into `OBSERVE_API_KEY=` right after a create (until the page is left).
  Otherwise it shows `<a key created below, or the observer's OBSERVE_API_KEY>`. The line above it says the same.
- The text for the variables lives in a small helper (`ui/src/lib/connect.ts`) so it can be unit-tested.
- The docs (`install-and-configure.md`, "In production"):
  - how to create a key in Settings, that it is shown once, and what revoking does;
  - the 30 s for other instances;
  - that `OBSERVE_API_KEY` still works next to created keys.
- The screenshot `settings-connect.png` is retaken with a created key in the list. It is used on 5 docs pages, so they
  all show the new section.
- The README: one sentence in the Connect your app paragraph.

## Files
- `packages/next-observer/ui/src/api.ts` — `ingestKeys()`, `changeIngestKey()` and their types
- `packages/next-observer/ui/src/lib/connect.ts` — new: the app variables text, with or without a new key
- `packages/next-observer/ui/src/pages/connect-settings.tsx` — the form, the key shown once, the list and revoke
- `packages/next-observer/test/connect-ui.test.ts` — new: the variables text
- `packages/next-observer/README.md` — one sentence about creating a key in Settings
- `website/docs/install-and-configure.md` — creating and revoking a key, in "In production"
- `website/static/img/docs/settings-connect.png` — retaken with a created key

## Out of scope
- Any server change (B1 is merged as is).
- `OBSERVE_API_KEY` optional at start, the Vercel template, the other app endpoints (B3).
- The other docs pages that show the screenshot: they get the new picture, their text stays.

## Done when
- `test/connect-ui.test.ts` passes. The mutation check: the variables ignore the new key → it fails.
- `npm test` and `npm run typecheck` pass; `npm run build` in `website` passes.
- e2e in a browser on the packed tarball (`collector --auth-db`):
  - create a key → it is shown once, and the Address block has it;
  - a trace with it → the service shows **Receiving**, without it → "Last rejected request … no key";
  - reload → the key is not shown again, the list has it;
  - revoke → the list is empty and the status says "Not set".
  - 1440 and 390 px without horizontal scrolling.

## Later
- B3. The `/deploy` page TODO cards, Redis and BullMQ for Docker.

Max lines: 220
Status: approved
