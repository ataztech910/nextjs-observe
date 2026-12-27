# The observer image is published to GitHub Container Registry for every npm release

Asked: "делаем но мне нужен работающий вариант кнопок не заглушки", choice "GHCR via Actions". Step 2 of the working
deploy buttons; step 1 (the image, `deploy/observer`) is #230.

## Why

Someone who wants the observer on a VPS, or a platform that runs images rather than Dockerfiles, needs one command:
`docker run ghcr.io/ataztech910/next-observer`. Today they must clone the repo and build the image themselves.

The image follows the npm package, and npm is published by hand from the maintainer's machine. Git tags and GitHub
releases stopped at 0.3.70 while npm is at 0.3.84, so a workflow triggered by a release would miss versions. Instead the
workflow asks npm which version is current, and builds the image when that version has none yet.

## Files

- `.github/workflows/observer-image.yml`: new.
  - Triggers: `schedule` (hourly), `workflow_dispatch`, and `pull_request` / `push` to `master` on `deploy/observer/**`
    and the workflow itself.
  - Reads `npm view next-observer version`; skips when `ghcr.io/ataztech910/next-observer:<version>` already exists,
    unless it runs on a push to `deploy/observer/**` or a manual run (then it rebuilds).
  - Smoke test before pushing: builds amd64, starts the container with a public URL, key and owner, and checks `/health`
    and a trace with and without the key.
  - Pushes `linux/amd64` and `linux/arm64` with the tags `<version>`, `0.3` and `latest`, the OCI source label (links the
    package to the repo), `NEXT_OBSERVER_VERSION=<version>` as the build arg.
  - On a pull request: build and smoke test only, nothing is pushed. Permissions: `contents: read`, `packages: write`.
- `packages/next-observer/README.md`: "With Docker" shows `docker run ghcr.io/ataztech910/next-observer` first, building
  from `deploy/observer` second.

`.github/` is guarded: the assistant cannot write it. The assistant prepares the file outside the repo and the
maintainer copies it in with one `cp`; the assistant then commits and tests it.

## Out of scope

- Changing `deploy/observer` itself (step 1), `render.yaml` (step 3), Railway (step 4), the other steps
- Publishing npm from Actions (npm stays manual, with the OTP)
- Git tags and GitHub releases

## Done when

- On this PR the workflow runs on `pull_request`: build and smoke test pass, nothing is pushed.
- After the merge, a manual run (`gh workflow run observer-image.yml`) pushes `0.3.84`, `0.3` and `latest` for amd64 and
  arm64. A second run without changes skips ("already published").
- The maintainer makes the package public once (GitHub → Packages → next-observer → visibility). Then, logged out of
  ghcr.io, `docker pull ghcr.io/ataztech910/next-observer:latest` works and the local e2e script from step 1 passes
  against the pulled image.

## Later

1. Step 3: `render.yaml` and the Render button
2. Step 4: the Railway template and its button
3. Step 5: `examples/shop` with Vercel and Netlify buttons
4. Step 6: the /deploy page with the working buttons and "Deploy with Claude Code / Codex"
5. Step 7: the AI buttons on every doc page and `llms.txt`
6. Track B: the observer on Vercel and Netlify (owner, settings and Semantic sessions in PostgreSQL first)

Max lines: 150
Status: approved
