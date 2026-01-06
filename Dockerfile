# Builder
FROM node:20-bullseye AS builder
WORKDIR /app

# Install bun and required tools (download bun directly from GitHub releases)
RUN apt-get update && apt-get install -y --no-install-recommends curl ca-certificates unzip tar gzip \
  && rm -rf /var/lib/apt/lists/* \
  && curl -fsSL -o /tmp/bun.zip https://github.com/oven-sh/bun/releases/latest/download/bun-linux-x64.zip \
  && unzip /tmp/bun.zip -d /tmp/bun \
  && BIN_PATH=$(find /tmp/bun -type f -executable -name bun -print -quit) \
  && [ -n "$BIN_PATH" ] && mv "$BIN_PATH" /usr/local/bin/bun || (echo "bun binary not found in archive" && ls -la /tmp/bun && exit 1) \
  && chmod +x /usr/local/bin/bun \
  && rm -rf /tmp/bun /tmp/bun.zip

ENV PATH="/usr/local/bin:$PATH"

# verify bun is available and print version for easier debugging
RUN bun --version

# Cache dependencies (include dev deps for build)
COPY package.json package-lock.json* bun.lockb* ./
RUN bun install

# Copy project files and build
COPY . .
RUN bun run build

# Runner
FROM node:20-alpine AS runner
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=3000

COPY --from=builder /app/package.json ./
# next.config.js is optional; don't fail the build if it's absent
# COPY --from=builder /app/next.config.js ./
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/public ./public
COPY --from=builder /app/node_modules ./node_modules

EXPOSE 3000
CMD ["npm", "start"]
