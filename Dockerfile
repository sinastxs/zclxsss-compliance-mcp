# syntax=docker/dockerfile:1

FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.json ./
COPY src ./src

RUN npm install --no-audit --no-fund && npm run build

FROM node:22-alpine AS runtime
WORKDIR /app

LABEL io.modelcontextprotocol.server.name="io.github.sinastxs/compliance-mcp"
LABEL org.opencontainers.image.source="https://github.com/sinastxs/zclxsss-compliance-mcp"
LABEL org.opencontainers.image.description="EU KYB (VIES/EORI/LEI), EPREL, MedTech recalls, GEO & MCP security tools via Apify + offline check."
LABEL org.opencontainers.image.licenses="MIT"

ENV NODE_ENV=production

COPY package.json server.json LICENSE README.md ./
COPY --from=builder /app/dist ./dist

USER node

ENTRYPOINT ["node", "dist/cli.js"]
