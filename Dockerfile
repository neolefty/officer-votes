FROM node:26-alpine AS base
WORKDIR /app
# Install the pnpm version pinned by packageManager in package.json
COPY package.json ./
RUN npm install -g "$(node -p "require('./package.json').packageManager")"

# Manifests only, so installs stay cached until a dependency changes
FROM base AS manifests
COPY pnpm-workspace.yaml pnpm-lock.yaml ./
COPY packages/shared/package.json ./packages/shared/
COPY packages/server/package.json ./packages/server/
COPY packages/client/package.json ./packages/client/

# All dependencies, for building
FROM manifests AS deps
RUN pnpm install --frozen-lockfile

# Runtime dependencies of the server and shared packages only
FROM manifests AS prod-deps
RUN pnpm install --prod --frozen-lockfile --filter server...

# Build shared
FROM deps AS build-shared
COPY packages/shared ./packages/shared
COPY tsconfig.json ./
RUN pnpm --filter shared build

# Build server (client depends on server types)
FROM build-shared AS build-server
COPY packages/server ./packages/server
RUN pnpm --filter server build

# Build client (needs server for AppRouter type)
FROM build-server AS build-client
COPY packages/client ./packages/client
RUN pnpm --filter client build

# Production
FROM base AS production
COPY --from=prod-deps /app ./
COPY --from=build-shared /app/packages/shared/dist ./packages/shared/dist
COPY --from=build-server /app/packages/server/dist ./packages/server/dist
COPY --from=build-client /app/packages/client/dist ./packages/client/dist

ENV NODE_ENV=production
ENV PORT=8080
EXPOSE 8080

CMD ["sh", "-c", "node packages/server/dist/db/migrate.js && node packages/server/dist/index.js"]
