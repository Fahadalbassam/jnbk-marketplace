# JNBK V2 production application image.
# Builds the Next.js app and runs the canonical custom server (server.ts + Socket.IO).
#
# Build phase:  docker compose -f compose.build.yaml build
#               OR docker build -t jnbk/app:${JNBK_RELEASE_SHA} .
# Deploy phase: docker compose up -d --no-build
#
# Never rebuild at deploy time. JNBK_RELEASE_SHA must be set; see compose.yaml.

ARG NODE_BOOKWORM_DIGEST=sha256:752ea8a2f758c34002a0461bd9f1cee4f9a3c36d48494586f60ffce1fc708e0e
FROM node:22.18.0-bookworm-slim@${NODE_BOOKWORM_DIGEST} AS base

ARG NODE_BOOKWORM_DIGEST
RUN node -e "if (!/^sha256:[0-9a-f]{64}$/.test(process.argv[1] || '')) process.exit(1)" "${NODE_BOOKWORM_DIGEST}"

ENV NEXT_TELEMETRY_DISABLED=1

# ── Stage: full dependencies (build tooling + prod deps) ────────────────────
FROM base AS deps
WORKDIR /opt/jnbk
COPY package.json package-lock.json ./
RUN npm ci --ignore-scripts

# ── Stage: production-only dependencies ─────────────────────────────────────
FROM base AS prod-deps
WORKDIR /opt/jnbk
COPY package.json package-lock.json ./
# @next/env is in dependencies; tsx is in dependencies.
# This stage ships only what the runtime needs.
RUN npm ci --omit=dev --ignore-scripts

# ── Stage: Next.js build ─────────────────────────────────────────────────────
FROM deps AS build
WORKDIR /opt/jnbk
COPY . .
# Build-time placeholder env. Runtime secrets are injected at deploy via env_file.
# MONGODB_URI uses a guaranteed-unreachable loopback URI so no Atlas connection
# is attempted during build. Health routes must not execute any DB work at build
# time (force-dynamic guarantees this).
RUN NODE_ENV=production \
  APP_ENV=production \
  DEPLOYMENT_ENV=production \
  APP_ORIGIN=https://build.invalid \
  NEXT_PUBLIC_APP_URL=https://build.invalid \
  APP_VERSION=build \
  PORT=3000 \
  MONGODB_URI=mongodb://127.0.0.1:1/jnbk_build \
  MONGODB_DB_NAME=jnbk_v2_prod \
  JNBK_SESSION_SECRET=01234567890123456789012345678901 \
  JNBK_SESSION_COOKIE_NAME=__Host-jnbk.session \
  JNBK_SESSION_IDLE_SECONDS=1800 \
  JNBK_SESSION_ABSOLUTE_SECONDS=86400 \
  TURNSTILE_MODE=disabled_local \
  TURNSTILE_ALLOWED_HOSTNAMES=build.invalid \
  RATE_LIMIT_ENFORCE=false \
  SOCKET_PATH=/socket.io \
  SOCKET_ALLOWED_ORIGINS=https://build.invalid \
  SOCKET_TICKET_ISSUER=jnbk \
  SOCKET_TICKET_AUDIENCE=jnbk.socket.v1 \
  SOCKET_TICKET_SECRET=01234567890123456789012345678901 \
  SOCKET_TICKET_TTL_SECONDS=60 \
  SOCKET_RECOVERY_MAX_MS=120000 \
  AUTH0_ENABLED=false \
  RESEND_ENABLED=false \
  AUTHENTICA_ENABLED=false \
  ZOOM_ENABLED=false \
  NEOLEAP_ENABLED=false \
  OTO_ENABLED=false \
  npm run build

# ── Stage: runtime image ─────────────────────────────────────────────────────
FROM base AS runner
RUN groupadd --gid 10001 jnbk \
  && useradd --uid 10001 --gid jnbk --create-home --shell /usr/sbin/nologin jnbk

WORKDIR /opt/jnbk
RUN chown jnbk:jnbk /opt/jnbk

# Production node_modules only (no dev tooling, no eslint/vitest/playwright).
COPY --from=prod-deps --chown=jnbk:jnbk /opt/jnbk/node_modules ./node_modules

# Next.js build output.
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/.next ./.next

# Static public assets.
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/public ./public

# package.json (needed by tsx and npm scripts at runtime).
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/package.json ./package.json

# TypeScript source for tsx to execute at startup.
# tsx transpiles server.ts, instrumentation.ts, proxy.ts on first load.
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/tsconfig.json ./tsconfig.json
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/next.config.ts ./next.config.ts
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/server.ts ./server.ts
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/instrumentation.ts ./instrumentation.ts
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/proxy.ts ./proxy.ts

# Application source tree needed by tsx path aliases (@/ → ./).
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/app ./app
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/lib ./lib
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/components ./components
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/features ./features

# data/ is required by:
#   lib/providers/agreement/registration.ts → data/legal/provider-agreement/
#   lib/taxonomy/... → bundled into .next at build time (not needed at runtime)
# Include the full data/ directory; it contains no secrets.
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/data ./data

# Preload shim: tsx must pre-register the server-only resolver before any
# import can trigger the "server-only in non-server context" guard.
# Baked into the image so no host bind-mount or external NODE_OPTIONS is needed.
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/scripts/register-server-only.cjs ./scripts/register-server-only.cjs

# Canonical liveness probe (trusted-proxy-aware; conforms to ingress contract).
COPY --from=build --chown=jnbk:jnbk /opt/jnbk/scripts/container-healthcheck.cjs ./scripts/container-healthcheck.cjs

USER 10001:10001

ENV NODE_ENV=production
ENV PORT=3000
# Preload the server-only shim for every Node process started in this image.
# tsx exec, healthcheck node, and any future node invocation all inherit this.
ENV NODE_OPTIONS="--require /opt/jnbk/scripts/register-server-only.cjs"

EXPOSE 3000

# Liveness probe only — trusted-proxy-aware.
# Atlas unavailability must not cause Docker to restart a healthy Node process.
# Readiness (/health/ready) is checked by G1/nginx through the ingress layer.
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD node /opt/jnbk/scripts/container-healthcheck.cjs

# Exec form: tsx receives SIGTERM/SIGINT directly (no npm PID-1 wrapping).
# server.ts installs graceful shutdown handlers for both signals.
CMD ["./node_modules/.bin/tsx", "server.ts"]
