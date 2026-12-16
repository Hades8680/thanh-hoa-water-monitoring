FROM node:22-alpine AS base
RUN apk add --no-cache openssl font-dejavu
RUN corepack enable && corepack prepare pnpm@12.16.1 --activate
WORKDIR /app

# Copy all workspace manifests so pnpm --frozen-lockfile resolves cleanly
COPY package.json pnpm-workspace.yaml pnpm-lock.yaml turbo.json tsconfig.base.json ./
COPY packages/shared/package.json ./packages/shared/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/

RUN pnpm install --frozen-lockfile --filter @water/api...

# Copy sources
COPY packages/shared ./packages/shared
COPY apps/api ./apps/api

# Build shared package, generate Prisma Client, build NestJS API
RUN pnpm --filter @water/shared build
RUN pnpm --filter @water/api db:generate
RUN pnpm --filter @water/api build

EXPOSE 3000

CMD ["sh", "-c", "pnpm --filter @water/api exec prisma db push --skip-generate && pnpm --filter @water/api db:seed && node apps/api/dist/main.js"]
