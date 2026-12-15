FROM node:20-alpine AS base

# Install dependencies only when needed
FROM base AS deps
# openssl: Prisma's query engine; python3/make/g++: native modules (bcrypt)
RUN apk add --no-cache libc6-compat openssl python3 make g++
WORKDIR /app

# Yarn 4 (version from package.json "packageManager", via corepack)
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0

# Copy yarn files (NOT package-lock.json) and the Prisma schema
# (postinstall runs `prisma generate`)
COPY package.json yarn.lock .yarnrc.yml ./
COPY prisma ./prisma

# Install dependencies (strict mode: fail if yarn.lock is out of date)
RUN yarn install --immutable

# Build stage
FROM base AS builder
WORKDIR /app
RUN corepack enable
ENV COREPACK_ENABLE_DOWNLOAD_PROMPT=0

COPY --from=deps /app/node_modules ./node_modules
COPY . .

ENV NEXT_TELEMETRY_DISABLED=1

RUN yarn build

# Production image
FROM base AS runner
WORKDIR /app

ENV NODE_ENV=production
ENV NEXT_TELEMETRY_DISABLED=1

# Prisma's query engine needs OpenSSL at runtime
RUN apk add --no-cache openssl

RUN addgroup --system --gid 1001 nodejs
RUN adduser --system --uid 1001 nextjs

COPY --from=builder /app/public ./public

# Copy standalone output
COPY --from=builder --chown=nextjs:nodejs /app/.next/standalone ./
COPY --from=builder --chown=nextjs:nodejs /app/.next/static ./.next/static

USER nextjs

EXPOSE 3000

ENV PORT=3000
ENV HOSTNAME="0.0.0.0"

CMD ["node", "server.js"]