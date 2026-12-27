#!/bin/sh
# Starts the observer in a container: the platform's port and public address, the owner from variables, the
# unprivileged node user. Everything else is read by next-observer itself (see its README, "Configuration").
set -eu

# Render and Railway tell the service which port to listen on.
export OBSERVE_PORT="${OBSERVE_PORT:-${PORT:-4318}}"

# On 0.0.0.0 the observer needs its public HTTPS origin: take the platform's unless it is set.
if [ -z "${OBSERVE_PUBLIC_URL:-}" ]; then
  if [ -n "${RENDER_EXTERNAL_URL:-}" ]; then
    export OBSERVE_PUBLIC_URL="$RENDER_EXTERNAL_URL"
  elif [ -n "${RAILWAY_PUBLIC_DOMAIN:-}" ]; then
    export OBSERVE_PUBLIC_URL="https://$RAILWAY_PUBLIC_DOMAIN"
  fi
fi

# A deploy form can only ask for variables, but the observer reads the first owner's password from a file. Without a
# provisioned owner, the first visitor of the public address could create the owner account.
if [ -n "${OBSERVE_OWNER_PASSWORD:-}" ] && [ -z "${OBSERVE_OWNER_PASSWORD_FILE:-}" ]; then
  password_file="$(umask 077 && mktemp /tmp/owner-password.XXXXXX)"
  printf '%s' "$OBSERVE_OWNER_PASSWORD" > "$password_file"
  [ "$(id -u)" = 0 ] && chown node:node "$password_file"
  export OBSERVE_OWNER_PASSWORD_FILE="$password_file"
fi
unset OBSERVE_OWNER_PASSWORD

# Volumes and disks are mounted owned by root: hand the data folder to node, then drop root. exec, so SIGTERM from the
# platform reaches the observer and it shuts down cleanly.
if [ "$(id -u)" = 0 ]; then
  mkdir -p "$OBSERVE_DATA_DIR"
  chown node:node "$OBSERVE_DATA_DIR"
  chmod 700 "$OBSERVE_DATA_DIR"
  exec env HOME=/home/node setpriv --reuid=node --regid=node --init-groups -- next-observer start
fi
exec next-observer start
