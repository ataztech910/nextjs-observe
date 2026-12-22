---
name: scoped-change
description: Use before ANY change to files in this repository (feature, fix, UI/UX improvement, refactor, cleanup, docs) and above all when the request is vague, like "improve the UX of the page", "make it nicer", "refactor this", "clean up the code". Turns the request into one small change in an approved task spec (docs/tasks/<branch>.md, exact files and a line budget), then makes only that change.
---

# Scoped change

The maintainer reviews every line. Your job is not to do as much as possible, but to make the **one** change the
person actually needs, so small that it is obviously right. A wide request is the start of a conversation, never a
licence to rewrite.

Work through the stages in order. Until stage 4 you only read: no edits, no shell commands that write.

## 1. Is it a task yet?

It is a task when you can fill in all five:

| | Example |
|---|---|
| **Where**: one screen, module or command | the Traces page, `ui/src/pages/traces-page.tsx` |
| **Who does what** there | a developer looks for the slow request they just made |
| **What goes wrong now**, observable | the newest traces are at the bottom; they scroll every time |
| **What should happen instead** | newest first |
| **Done when**: how we check it | open the page after `node e2e/traffic.mjs`; the last request is the first row; a unit test pins the order |

…and it fits in about **5 files and 200 changed lines**. If anything is missing or it is bigger: stage 2.
If everything is there: stage 3.

## 2. Narrow it down

1. **Read first, then ask.** Open the page or module the request is about (and what it imports) so that your
   questions are concrete. A question with options taken from the code beats an open one.
2. **Ask at most three questions at a time**, in this order, and skip what you already know:
   - *Where?* "Which page do you mean: Traces, Trace, Errors, Checks, …?" (pages are `packages/next-observer/ui/src/pages/*`)
   - *What are you trying to do there, and what gets in the way?* Ask for one concrete moment: "the last time it
     annoyed you, what were you looking for?"
   - *What should happen instead? How will we know it is better?*
3. **Offer 2–4 small candidates** you found while reading, each one line + files + rough size, and ask the person to
   pick **one**:

   > On the Traces page I see three small things we could change:
   > 1. Newest traces first: `traces-page.tsx`, ~10 lines + a test.
   > 2. Show the error count in the header: `page-header.tsx`, `traces-page.tsx`, ~30 lines.
   > 3. Keep the selected filter in the URL, so a reload keeps it: `traces-page.tsx`, `router.tsx`, ~40 lines.
   >
   > Which one first? The others go under "Later" in the spec.

4. **If the person insists on "everything" or a redesign**, say plainly that it will not be reviewed as one change,
   propose the first slice, and list the rest under **Later**. A redesign of a whole page, a new library or a new
   structure needs the maintainer's agreement first (an issue or a message), not a PR.

Never answer a vague request with a plan to rewrite the page "in a cleaner way". If you catch yourself thinking
"while I'm at it, I'll also…", that is a candidate for **Later**, not part of this task.

## 3. Write the spec and get a yes

Create a branch for the task (`git checkout -b <short-task-name>` from fresh `master`), then write
`docs/tasks/<branch-name>.md` (branch `/` → `-`) with `Status: draft`:

```markdown
# <one line: the change, as the user sees it>

Asked: "<the original request, word for word>"

## Why
<who does what on which screen, what goes wrong now, what should happen instead>

## Files
- `packages/next-observer/ui/src/pages/traces-page.tsx` — sort newest first
- `packages/next-observer/test/traces-order.test.ts` — new: pins the order

## Out of scope
- <what you will NOT touch, including the tempting neighbours you noticed>

## Done when
- <checks a reviewer can repeat: test names, commands, what to click and see>

## Later
- <the other candidates from stage 2, one line each>

Max lines: 60
Status: draft
```

Rules for the spec:

- **Files**: every file you will create or change, one per bullet, exact paths, no folders or wildcards. Tests count.
  `package-lock.json` comes along with its `package.json` automatically.
- **Max lines**: your honest estimate of added + deleted lines with some slack, at most 400. Specs, screenshots and
  lockfiles are not counted.
- Show the whole spec to the person and ask: "Shall I go ahead with exactly this?" Only after a clear yes change the
  last line to `Status: approved`. A yes to something else ("sounds good, and also…") means: update the spec, ask again.

## 4. Make the change

- Edit only the listed files, only the lines the task needs, in the style the file already has.
- Change existing files with targeted edits; never write an existing file whole.
- Need a file that is not listed, or more lines than the budget? **Stop.** Tell the person what you found and why,
  and let them decide: extend the spec (and approve it again) or make it a separate task.
- Something unrelated is broken (a failing test, a bug, ugly code)? Do not fix it. Note it for the PR description.

## 5. Check and hand over

- Run the package's `npm test` and `npm run typecheck`; for UI changes also look at the page in the browser.
- Mutation check: undo your change for a moment; the new test must fail. Put it back.
- Run the PR check locally:
  `BASE_SHA=origin/master BRANCH=$(git branch --show-current) node scripts/scope/check-pr.mjs`
- PR description: link to the spec, what changed, how it was tested, and **Suggestions (not done)** for everything you
  noticed but left alone.

## Stop and ask when

- the request names no single screen or module, or names several;
- you are about to touch a file the spec does not list;
- the diff grows past the budget, or a "small" fix spreads over more than five files;
- you want to rename, move, restructure, reformat or add a dependency;
- the change would alter a public contract (API, CLI flags, env vars, storage schema, `'use observe'`,
  `observe.checks.ts`, `observe.agents.ts`);
- a guard blocks you. Do not work around it: explain the block to the person.
