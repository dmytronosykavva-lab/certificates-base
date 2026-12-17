# === Stage 1: Build Frontend (Vite) & Backend (TypeScript -> NodeNext) ===
FROM node:24-slim AS builder

WORKDIR /app

COPY package.json package-lock.json ./
RUN npm ci

COPY tsconfig.json tsconfig.app.json tsconfig.node.json vite.config.ts index.html ./
COPY src ./src
COPY public ./public
COPY server/tsconfig.json ./server/tsconfig.json
COPY server/src ./server/src
COPY server/scripts ./server/scripts

RUN npm run build && npm run build:server

# === Stage 2: Minimal Production Runtime ===
FROM node:24-slim AS runner

WORKDIR /app

ENV NODE_ENV=production
ENV PORT=3001
ENV DB_PATH=/app/server/data/registry.db
ENV UPLOADS_DIR=/app/server/uploads

COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY --from=builder /app/server/dist ./server/dist
COPY --from=builder /app/public ./public
COPY --from=builder /app/src/data/qualificationRegistry.ts ./src/data/qualificationRegistry.ts

RUN mkdir -p /app/server/data /app/server/uploads \
  && chown -R node:node /app/server/data /app/server/uploads

USER node

EXPOSE 3001

HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:3001/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1))"

CMD ["node", "server/dist/src/index.js"]
