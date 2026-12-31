# Docs: the Owner and sign-in page, with screenshots of setup, sign-in and activation

Asked: "так - так как сайт это документация то там нужно подробно все фичи и как их использовать со скриншотами".
Second page of the design's Production group (On a server, Owner and sign-in, Databases, Run archives).

## Why
Every observer that keeps data has one owner. The UI and its API need that owner's sign-in. The site says how to
create the owner on a server (On a server), but not the rest:
- what the setup form asks for and when a setup code is needed;
- the password rules;
- how long a sign-in lasts and the attempt limit;
- the free activation that `start` asks for;
- resetting a forgotten password;
- moving a server from the shared `OBSERVE_UI_PASSWORD` to an owner.

The facts are only in the package README and `docs/OBSERVER_WORKFLOWS.md`.

## Files
- `website/scripts/screenshots.mjs` — three shots, no stand needed. `owner-setup`: an observer of its own with an
  empty auth file and no demo, showing **Create the instance owner** with an email and a password typed in (the rules
  met, the strength bar filled); nothing is submitted. `owner-login`: **Sign in to Observer** of the main observer, in
  a context with no cookie. `owner-activation`: an observer of its own with registration configured (a loopback
  `OBSERVE_REGISTRATION_URL` and an Ed25519 public key made for the run, the owner provisioned), showing **Activate
  your free copy** after sign-in; no key is requested, so nothing is sent anywhere. These observers start only for
  their shots, are stopped with the run, and their temp folders are removed.
- `website/docs/owner-and-sign-in.md` — new page. Create the owner: the form on a direct local connection, the setup
  link or code printed at startup otherwise, or provisioning with `OBSERVE_OWNER_EMAIL` +
  `OBSERVE_OWNER_PASSWORD_FILE` (only while there is no owner). The password rules: 12+ characters, an uppercase
  letter, a number, at most 256 bytes; a strength estimate while typing. Signing in: sessions last 7 days and survive
  restarts; after 12 failed attempts in a minute sign-in waits; what needs the owner and what doesn't (`/health`, the
  app's endpoints with the ingest key, MCP with its key). Activation: `start` asks for a free key emailed to the
  owner, checked locally afterwards and kept in the auth file; `collector` asks only with `OBSERVE_REGISTRATION_URL`
  and `OBSERVE_REGISTRATION_PUBLIC_KEY_FILE`; running a registration service is a link to the README. Reset the
  password: `owner reset-password` from stdin, ending all sessions, also with the owner in PostgreSQL. Move from a
  shared password. Back up the auth file.
- `website/sidebars.ts` — `owner-and-sign-in` in Production, after On a server (the design's order).
- `website/static/img/docs/owner-setup.png` — new
- `website/static/img/docs/owner-login.png` — new
- `website/static/img/docs/owner-activation.png` — new

## Out of scope
- The Databases page.
- Running the registration service (a link to the README).
- Any change to the observer.
- Retaking the other shots.

## Done when
- `npm run screenshots -- owner-setup owner-login owner-activation` writes the 3 PNGs. Afterwards there is no
  observer process and no temp folder, and no request has gone to a registration service.
- `npm run screenshots -- overview` starts no second observer.
- Every statement on the page is checked against the code (`cli.ts`, `auth/*`, `registration/*`,
  `owner-auth-page.tsx`, `registration-page.tsx`, `collector/server.ts`).
- `npm run build` in `website/` passes. The page is checked in the browser and the images load.

## Later
- The Databases page; APM agent, Deploy, Reference pages.

Max lines: 320
Status: approved
