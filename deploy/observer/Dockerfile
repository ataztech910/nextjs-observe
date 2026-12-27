# The observer (next-observer) as a container for Render, Railway or any Docker host.
# Build: docker build deploy/observer    Run and variables: packages/next-observer/README.md, "With Docker".
FROM node:22-slim

# A range: every build takes the newest 0.3.x from npm.
ARG NEXT_OBSERVER_VERSION=0.3
RUN npm install -g "next-observer@${NEXT_OBSERVER_VERSION}" && npm cache clean --force

ENV NODE_ENV=production OBSERVE_HOST=0.0.0.0 OBSERVE_DATA_DIR=/data
COPY start.sh /usr/local/bin/observer-start
RUN chmod 755 /usr/local/bin/observer-start && mkdir -p /data

# No VOLUME instruction: Railway refuses images with one. Mount a volume or disk on /data, or use OBSERVE_STORAGE=postgres.
EXPOSE 4318
HEALTHCHECK --interval=30s --timeout=5s --start-period=30s \
  CMD node -e "fetch('http://127.0.0.1:' + (process.env.OBSERVE_PORT || process.env.PORT || 4318) + '/health').then((r) => process.exit(r.ok ? 0 : 1), () => process.exit(1))"
CMD ["observer-start"]
