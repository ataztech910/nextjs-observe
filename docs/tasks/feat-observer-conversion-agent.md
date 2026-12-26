# The AI agents answer goal and funnel questions with numbers

Asked: "двай все правим" (finding 5 of the new-site scenario check: the investigation AI agents cannot see goals; part
6b, after `goalReport` in #220)

## Why

A site owner on an observer with `--semantic-db` asks the chat "Why do people not finish the purchase?". The AI agents
answer from traces only (5 card declines in `lib/payment.ts`) and never say how many visits reached the goal or at
which funnel step they dropped off: no specialist has a tool for goals. They should quote the goal's visits,
conversion, the step that loses most visits, and the error behind those drop-offs.

## Files

- `packages/next-observer/src/agents/specialists.ts`: `get_goal` added to `TOOL_NAMES` (additive change to the
  `observe.agents.ts` contract), new `CONVERSION_SPECIALIST` (`conversion_agent`: `get_goal`, `get_errors`,
  `get_trace`), and one orchestrator line: goal, funnel and drop-off questions go to the conversion specialist
- `packages/next-observer/src/agents/investigator.ts`: option `goals?: () => SemanticGoals | undefined`, and the
  `get_goal` tool that calls `goalReport`. Without goals, the tool returns a note: no `--semantic-db`, so no visits
- `packages/next-observer/src/agents/chat.ts`: passes `goals` through to the investigator
- `packages/next-observer/src/agents/index.ts`: exports `CONVERSION_SPECIALIST`
- `packages/next-observer/src/cli.ts`: with `--semantic-db`, `loadChat` adds `conversion_agent` to the built-in
  specialists and passes a lazy getter for the semantic store's goals. The store is created later in `startWith`,
  and the getter is read only during an investigation
- `packages/next-observer/README.md`: `get_goal` in the tools line, and one sentence on `conversion_agent`
- `packages/next-observer/test/conversion-agent.test.ts`: new

## Out of scope

- The three existing built-in specialists, their tools and the mock model. The mock never calls `get_goal`, because
  the tool needs a goal name.
- Evidence cards for `get_goal` (`cards.ts`)
- The board builder's goal tools
- Without `--semantic-db` nothing changes: same specialists, same start lines

## Done when

- `conversion-agent.test.ts`, with a scripted model and a SemanticStore holding a funnel goal:
  - `conversion_agent` calls `get_goal`, and the result has the goal's visits and per-step drop-offs;
  - without `goals`, `get_goal` returns the note;
  - `defineSpecialist` accepts `get_goal`.
- Mutation: the tool ignores `goals` → the test fails.
- next-observer `npm test` and `npm run typecheck` pass.
- e2e on the packed tarball, in the scenario shop with its goals:
  - the start line lists `conversion_agent` among the built-ins;
  - a real-model run (Kitana, Claude CLI; start, read and stop in one command) on "Why do people not finish the
    purchase?" quotes the funnel numbers from `get_goal` (checked against the tool result) and the card-decline error.

## Later

- An evidence card for the step that loses most visits
- The Kitana raw-error parse ("All providers in chain failed. Last error: 401 {…}")

Max lines: 160
Status: approved
