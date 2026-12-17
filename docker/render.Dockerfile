# Unified single-container Docker image for free PaaS hosting (Render.com / Koyeb / Railway)
# Uses Debian Bookworm Slim (glibc + OpenSSL 3.0) with full RFC 3484 IPv4-first gai.conf
FROM node:22-bookworm-slim AS base

RUN apt-get update \
  && apt-get install -y --no-install-recommends openssl ca-certificates fonts-dejavu-core postgresql-client \
  && rm -rf /var/lib/apt/lists/* \
  && update-ca-certificates \
  && printf 'precedence ::1/128       50\nprecedence ::/0          40\nprecedence 2002::/16     30\nprecedence ::/96         20\nprecedence ::ffff:0:0/96 100\n' > /etc/gai.conf

RUN corepack enable && corepack prepare pnpm@12.16.1 --activate
WORKDIR /app

COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile

COPY packages/shared ./packages/shared
COPY apps/api ./apps/api
COPY apps/web ./apps/web

ARG VITE_API_URL=/api
ENV VITE_API_URL=$VITE_API_URL

RUN pnpm --filter @water/shared build
RUN pnpm --filter @water/api db:generate
RUN pnpm --filter @water/api build
RUN pnpm --filter @water/web build

COPY docker/render-entrypoint.mjs ./docker/render-entrypoint.mjs

ENV NODE_ENV=production
ENV SERVE_STATIC_WEB=true
ENV PORT=10000
ENV SSL_CERT_FILE=/etc/ssl/certs/ca-certificates.crt
ENV SSL_CERT_DIR=/etc/ssl/certs
ENV NODE_OPTIONS="--max-old-space-size=384 --dns-result-order=ipv4first"

EXPOSE 10000

CMD ["node", "docker/render-entrypoint.mjs"]
