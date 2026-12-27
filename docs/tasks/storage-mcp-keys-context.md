# Assistant keys become a Context of `AuthStore`: they live wherever the Client put the auth data

Asked: "дальше тестами оборачиваем стратегию затем адаптеры пишем"; "переедут в абстракцию а не супабазу". Step 4 of the
order of work in `docs/STORAGE_ARCHITECTURE.md`, the first module: assistant keys.

## Why

The owner creates an assistant key in **Settings → Integrations** and gives it to an assistant (for example Claude
through MCP), which then calls `/mcp` with it. `McpKeys` today writes SQL into the local SQLite auth file itself, so
with `OBSERVE_STORAGE=postgres` the keys still stay on the disk of one instance: a second instance on the same database
answers 401 to a key the first one created. After this PR `McpKeys` is a Context: it holds an `AuthStore`, receives
it in the constructor, has `setStrategy`, and works only through `listKeys`, `keyProject`, `addKey` and `deleteKey`.
Those methods already exist in both Concrete Strategies and pass the contract suite (#240, #241).

## Files

- `packages/next-observer/src/mcp/keys.ts`: `McpKeys(store: AuthStore, now)` + `setStrategy(store)`. No SQL left in
  it: `list` → `listKeys`; `authenticate` → `keyProject` of the token hash; revoke → `deleteKey` (false → 404); create
  → `addKey` with the limit of 20 (false → 409). The three methods become async. Validation, token format, hashing and
  messages stay as they are.
- `packages/next-observer/src/auth/owner-store.ts`: `OwnerAuthStore` keeps its data as an `AuthStore` (both Concrete
  Strategies already are one) and `mcpKeys()` gives `McpKeys` that strategy instead of the SQLite file.
- `packages/next-observer/src/collector/server.ts`: `/mcp` and `/api/settings/mcp` await the three methods.
- `packages/next-observer/test/flows-mcp.test.ts`: the key test runs `McpKeys` on the SQLite Concrete Strategy (the
  same checks, awaited); a new test runs it on the in-memory `AuthStore` of the contract suite and calls
  `setStrategy`: keys created before the switch are not found after it, keys created after it are.

## Out of scope

- Every other module (AI settings, telemetry settings, n8n, MQTT, Telegram, boards, semantic): one PR each.
- The SQLite table `mcp_keys` itself: `SqliteOwnerData` already creates the same table in the same file, so keys made
  before this PR keep working.
- README: nothing in it says where keys are stored.

## Done when

- `npm test` and `npm run typecheck` in `packages/next-observer` pass.
- Mutation check: let `mcpKeys()` hand `McpKeys` a strategy of its own instead of the store's; the e2e below fails
  (and the `setStrategy` test fails if `setStrategy` does not replace the field).
- On the packed tarball against PostgreSQL in Docker, two collectors on the same `OBSERVE_STORAGE=postgres` database:
  a key created through `/api/settings/mcp` on instance A is in `observer_auth.mcp_keys`, and `/mcp` on instance B
  accepts it; after revoking it on B, A answers 401.
- `BASE_SHA=origin/master BRANCH=storage/mcp-keys-context node scripts/scope/check-pr.mjs` passes.

## Later

- The next Contexts, in the order of the architecture doc: AI settings and usage; telemetry settings; n8n; MQTT;
  Telegram and alert rules; boards; semantic (two PRs).
- The Client's message for a URL that does not parse could say to percent-encode special characters in the password
  (a Supabase password with `#` gave only "must be a PostgreSQL connection URL").

Max lines: 160
Status: approved
