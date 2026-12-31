---
title: Owner and sign-in
---

# Owner and sign-in

An observer that keeps its data has one **owner**: an email and a password. Traces show what your users did and what
your servers answered, so the UI and its API open only after the owner signs in. Your app and your tools don't sign
in; they use keys of their own.

## Create the owner

`npx next-observer start` creates an auth file next to the traces on its first start and asks for the owner then.
There are three ways to answer.

**On your own machine.** Open the address `start` prints. On a direct local connection the form asks only for an
email and a password:

![Create the instance owner: email, a password with its strength bar and the rules it meets](/img/docs/owner-setup.png)

**Through a setup link.** Elsewhere the startup output prints a one-time link with a setup code (`owner setup …`).
Open it, or enter the code in the form. With `start` behind a reverse proxy on the same host and an HTTPS
`OBSERVE_PUBLIC_URL`, the form needs no code. It is then open to whoever comes first, so keep the address private
until the owner exists.

**From the environment.** On a public server, create the owner at startup, before anyone can reach the form:

```dotenv
OBSERVE_OWNER_EMAIL=you@example.com
OBSERVE_OWNER_PASSWORD_FILE=/etc/next-observer/owner-password
```

The file holds the initial password. It is used only while the auth file has no owner; later starts keep the account
as it is. [On a server](./on-a-server.md#the-first-owner) shows this in a systemd setup.

`next-observer collector` asks for an owner when it gets an auth file (`--auth-db` or `OBSERVE_AUTH_DB`), and on a
first start with a new `--trace-db`.

### The password

The form shows the rules and checks them as you type:

- at least 12 characters;
- an uppercase letter;
- a number;
- at most 256 bytes.

The form takes any password that meets them. The strength bar is advice: it estimates how hard the password is to
guess and turns green at **Strong**. **Show password** reveals what you typed.

## Sign in

![Sign in to Observer](/img/docs/owner-login.png)

A sign-in lasts 7 days and survives restarts; **Sign out** at the bottom of the sidebar ends it. After 12 failed
attempts within a minute, the observer refuses further attempts for a while: "Too many sign-in attempts. Try again
shortly."

The owner's sign-in opens everything in the UI: the pages, Settings, Alerts, Flows, and the API behind them. Without it,
only these answer:

- `/health`, for uptime checks;
- the app's endpoints, with the ingest key (`OBSERVE_API_KEY`): traces and metrics, its own alert events, and its
  visitors' Semantic checkpoints;
- [MCP](./mcp.md), with an assistant's read-only key.

## Activate your free copy

After the first sign-in, `start` asks for a free activation key:

![Activate your free copy: Send me a free key, and the field for the key from the email](/img/docs/owner-activation.png)

1. **Send me a free key** emails a key to the owner's address.
2. Paste the key from the email into **Activation key** and choose **Activate**.

The key belongs to this installation and this owner's email. The observer checks it on its own and keeps it in the auth
file, so it keeps working when the registration service is offline. A backup of the auth file keeps the installation,
and with it the key.

`collector` asks for activation only when it is given a registration service: `OBSERVE_REGISTRATION_URL` and
`OBSERVE_REGISTRATION_PUBLIC_KEY_FILE`. To run a registration service of your own, see
[the package README](https://github.com/ataztech910/nextjs-observe/tree/master/packages/next-observer#run-the-registration-service).

## Reset the password

On the machine that runs the observer, as the same user, with the same auth file:

```bash
IFS= read -r -s -p 'New owner password: ' observer_new_password
printf '\n'
printf '%s\n' "$observer_new_password" | npx next-observer owner reset-password --auth-db /var/lib/next-observer/traces.sqlite.auth.sqlite
unset observer_new_password
```

The command reads the new password from stdin, so it never lands in the shell history. The same rules apply as in the
form. It signs out every browser. With the owner in PostgreSQL (`OBSERVE_STORAGE=postgres`), leave out `--auth-db`.

## Move from a shared password

Older servers protected the UI with one shared password, `OBSERVE_UI_PASSWORD` (`--ui-password`). To move to an owner:

1. Keep the paths of the traces, Semantic data and checks.
2. Add `OBSERVE_AUTH_DB`, a file the observer's user can write.
3. Set `OBSERVE_PUBLIC_URL` to the HTTPS address and keep `OBSERVE_API_KEY` as it is, so the app keeps sending.
4. Restart, and create the owner with the setup link from the startup output, or from the environment as above.

From then on the UI needs the owner. The ingest key and the task worker key keep working for their own endpoints.

## Keep the auth file

The auth file holds the owner, the sessions, the installation and its activation, and the settings: integrations,
alerts, boards and checks. Back it up together with the traces. A lost auth file means a new owner and a new activation.
