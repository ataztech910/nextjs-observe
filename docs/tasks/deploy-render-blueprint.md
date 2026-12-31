# A "Deploy to Render" button that starts a working observer

Asked: "делаем но мне нужен работающий вариант кнопок не заглушки", "важен результат оттестированый и гарантированный".
Choice for Render: "Starter + disk". Step 3 of the working deploy buttons; the image is #230/#231
(`ghcr.io/ataztech910/next-observer`).

## Why

Someone who wants the observer in the cloud should click one button, enter an email and a password, and get an observer
at `https://<name>.onrender.com` that their app can send traces to. The button
(`https://render.com/deploy?repo=https://github.com/ataztech910/nextjs-observe`) reads a Blueprint, `render.yaml`, from
the repo root. Without it, the button has nothing to deploy.

The Blueprint creates one web service from the published image, Starter plan (0.5 CPU, 512 MB, about $7 a month; the
observer idles at about 80 MB), with a 1 GB disk on `/data`. On the disk, traces, the owner, settings and Semantic
sessions survive restarts and redeploys. Render gives `PORT` and `RENDER_EXTERNAL_URL`, which the image already uses.
The ingest key is generated. The form asks for the owner's email and password, so nobody else can claim the address.

## Files

- `render.yaml`: new. One `web` service: `runtime: image` with `ghcr.io/ataztech910/next-observer:0.3`, `plan: starter`,
  `healthCheckPath: /health`, `disk` (`/data`, 1 GB); `envVars`: `OBSERVE_API_KEY` (`generateValue: true`),
  `OBSERVE_OWNER_EMAIL` and `OBSERVE_OWNER_PASSWORD` (`sync: false`, asked in the form).
- `packages/next-observer/README.md`: under "With Docker", a "Render" part: the button, what it creates and costs, the
  password rules (12+ characters, an uppercase letter, a number; otherwise the service does not start), where to find
  the ingest key for the app (`OBSERVE_ENDPOINT` = the service URL, `OBSERVE_API_KEY`).

## Out of scope

- A free variant (free web service + free Postgres): manual steps, later, in the deploy docs
- The button on the website (step 6), Railway (step 4), the example shop (step 5)
- Changing the image or the observer

## Done when

- `render blueprints validate render.yaml` (Render CLI) passes.
- A real deploy from this branch's button
  (`https://render.com/deploy?repo=https://github.com/ataztech910/nextjs-observe/tree/deploy/render-blueprint`), clicked
  by the maintainer, who enters the owner's email and password:
  - the form asks for exactly the email and the password; the key is generated;
  - the service becomes live; `/health` answers on its `onrender.com` URL over HTTPS;
  - a trace with the generated key is stored (read through the Render API into a file, never printed), one without the
    key gets 401;
  - `/api/auth/status` reports no setup required; the maintainer signs in in the browser;
  - after a restart through the Render API, the trace count and the sign-in are unchanged.
- Afterwards the maintainer decides whether the test service stays (as a demo observer) or is deleted.

## Later

1. Step 4: the Railway template and its button
2. Step 5: `examples/shop` with Vercel and Netlify buttons
3. Step 6: the /deploy page with the working buttons and "Deploy with Claude Code / Codex"
4. Step 7: the AI buttons on every doc page and `llms.txt`
5. A free Render variant (free web service and free Postgres) as manual steps in the deploy docs
6. Track B: the observer on Vercel and Netlify

Max lines: 120
Status: approved
