# Unified single-container Docker image for free PaaS hosting (Render.com / Koyeb / Railway)
# Serves both React SPA (/) and NestJS API (/api, /api/docs) on $PORT
FROM node:22-alpine AS base
RUN apk add --no-cache openssl ca-certificates font-dejavu && update-ca-certificates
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
ENV NODE_OPTIONS="--max-old-space-size=384"

EXPOSE 10000

CMD ["node", "docker/render-entrypoint.mjs"]
