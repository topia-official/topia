# Build from monorepo root:
#   docker build -f apps/share/Dockerfile -t topia-share:latest .
FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json package-lock.json tsconfig.base.json ./
COPY packages/core/package.json packages/core/tsconfig.json ./packages/core/
COPY apps/share/package.json apps/share/tsconfig.json apps/share/vite.config.ts ./apps/share/

RUN npm ci --workspace=@topia/core --workspace=@topia/share --include-workspace-root=false

COPY packages/core/src ./packages/core/src
COPY apps/share/index.html apps/share/server.mjs ./apps/share/
COPY apps/share/public ./apps/share/public
COPY apps/share/src ./apps/share/src

RUN npm --workspace=@topia/core run build && npm --workspace=@topia/share run build

FROM node:22-alpine AS runtime
WORKDIR /app
ENV NODE_ENV=production
ENV PORT=8787
ENV DATA_DIR=/data
ENV DIST_DIR=/app/dist

COPY --from=builder /app/apps/share/dist ./dist
COPY --from=builder /app/apps/share/server.mjs ./server.mjs

VOLUME ["/data"]
EXPOSE 8787

CMD ["node", "server.mjs"]
