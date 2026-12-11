# Multi-stage standalone build for repoforai-mcp (local-first stdio MCP server)
FROM node:22-alpine AS builder

WORKDIR /app

COPY package.json package-lock.json tsconfig.json ./
RUN npm ci --ignore-scripts

COPY src ./src
RUN npm run build

FROM node:22-alpine AS runtime

WORKDIR /app

ENV NODE_ENV=production

COPY package.json package-lock.json ./
RUN npm ci --omit=dev --ignore-scripts && npm cache clean --force

COPY --from=builder /app/dist ./dist
COPY LICENSE README.md ./

RUN chown -R node:node /app
USER node

ENTRYPOINT ["node", "dist/index.js"]
