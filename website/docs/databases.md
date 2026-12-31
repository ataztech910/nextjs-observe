---
title: Databases
---

# Databases

Out of the box the observer keeps everything in SQLite files on its own disk. That is enough for one server with a
lasting disk. A host whose disk doesn't last (a container platform, Vercel), or several observers that should see the
same data, need one shared database: PostgreSQL, for example on Supabase.

## The default: SQLite files

`next-observer start` writes three files into its data folder (`~/.next-observer`, or `OBSERVE_DATA_DIR`):

| File | Holds |
|---|---|
| `traces.sqlite` | traces and OTLP metrics, kept for `OBSERVE_TRACE_RETENTION_DAYS` (14 by default) |
| `traces.sqlite.auth.sqlite` | the owner, sign-ins and the installation's activation; the settings: AI models, integrations, alerts, boards, tests, the telemetry database choice |
| `semantic.sqlite` | Semantic visits, goals and tasks |

Back up the folder as a whole. [On a server](./on-a-server.md#data-and-backups) shows where it lives in a systemd
setup.

## Everything in PostgreSQL

Two variables put all of it into one PostgreSQL database:

```dotenv
OBSERVE_STORAGE=postgres
OBSERVE_DATABASE_URL=postgresql://observer:…@db.example.com:5432/postgres?sslmode=verify-full
```

The observer then keeps its data in three schemas, which it creates on its first start:

| Schema | Holds |
|---|---|
| `observer_auth` | the owner, sign-ins, the installation |
| `observer_records` | the settings, integrations, alerts, boards, tests and Semantic data |
| `observer_telemetry` | traces and metrics |

Every observer started with the same URL shares all of it: the same owner, the same rules, the same traces. Only run
archives and performance reports (`OBSERVE_CAPTURE_DIR`, `OBSERVE_PERFORMANCE_REPORT_DIR`) stay on disk. `OBSERVE_TRACE_RETENTION_DAYS` applies in PostgreSQL too.

The database role needs permission to create those schemas on the first start, or to create and change tables and
indexes in them if they already exist. Use a role of its own for the observer. Keep the URL in the service's secret
environment: it carries the password. The observer never prints it, not even in errors.

### Supabase

Use the connection string from the Supabase dashboard:

- **On a server** that runs for a long time: the **direct connection**. On a network without IPv6, the **session
  pooler**.
- **On Vercel**: the **transaction pooler** (port 6543). Vercel functions have no IPv6, which the direct connection
  needs. The session pooler allows only a few clients for the whole database, while every function instance opens up
  to 16. Supabase signs its certificate with its own root CA. The
  [Vercel project](https://github.com/ataztech910/nextjs-observe/tree/master/deploy/vercel) ships that CA, so
  add `?sslmode=verify-full&sslrootcert=/var/task/supabase-ca.crt`.

For any remote database, verify its certificate: `sslmode=verify-full`.

## One layer elsewhere

To keep one kind of data in another database, set it for that layer only. A layer's setting wins over
`OBSERVE_STORAGE` and `OBSERVE_DATABASE_URL`:

| Layer | Variables |
|---|---|
| Owner, sign-ins, installation | `OBSERVE_AUTH_STORAGE`, `OBSERVE_AUTH_DATABASE_URL` |
| Settings and module data | `OBSERVE_RECORDS_STORAGE`, `OBSERVE_RECORDS_DATABASE_URL` |
| Traces and metrics | `OBSERVE_TELEMETRY_STORAGE`, `OBSERVE_TELEMETRY_DATABASE_URL` |

Each `…_STORAGE` is `sqlite` or `postgres`. A layer on `postgres` takes its own URL, or `OBSERVE_DATABASE_URL`
without one. The observer refuses to start when a choice is unknown, a URL is missing, or `OBSERVE_DATABASE_URL` is set
but no layer uses it. The message names the variable.

## Move to another database

**The owner.** A new owner database starts without an owner: create it again, for example
[from the environment](./owner-and-sign-in.md#create-the-owner), and activate again.

**Traces from an SQLite file.** With the destination set as above, copy a snapshot of `traces.sqlite`:

```bash
npx next-observer migrate-traces --from ./traces-snapshot.sqlite
```

The copy keeps trace and span IDs and skips what an earlier run already copied, so it can be run again. First set
`OBSERVE_TRACE_RETENTION_DAYS` to cover the oldest trace in the snapshot, or the retention deletes the older ones.

**Traces from the UI.** Without `OBSERVE_STORAGE` in the environment, **Settings → Database** switches where traces
and metrics go while the observer runs:

![Settings → Database: PostgreSQL / Supabase chosen, a connection URL entered, and Copy existing traces and metrics, then switch](/img/docs/settings-database.png)

- **Connect and use the destination as is** starts writing there. The observer creates its tables if needed and uses
  what is already in the database.
- **Copy existing traces and metrics, then switch** copies the kept SQLite traces and the metrics in memory, then
  switches. During the copy, ingest answers with a retryable 503. If the switch fails, the observer keeps
  the old database.

The URL is never shown again. The choice is saved with the settings, and every observer that shares them uses it after
a restart. This screen moves only traces and metrics; the owner and the settings stay where they are. When
`OBSERVE_STORAGE` or `OBSERVE_TELEMETRY_STORAGE` is set, the screen only shows the database the environment chose.
To change it there, edit the variable and restart.
