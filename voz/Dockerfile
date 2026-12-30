# ---- Build -------------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY tsconfig.json ./
COPY src ./src
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- Runtime -----------------------------------------------------------------
FROM node:22-bookworm-slim
# Claude Code (CLI) con tu suscripción. Versión fijada: súbela a mano (ARG) y reconstruye.
ARG CLAUDE_CODE_VERSION=2.1.292
ENV NODE_ENV=production \
	HOST=0.0.0.0 \
	PORT=8790 \
	DATA_DIR=/data \
	TZ=Europe/Madrid
RUN apt-get update \
	&& apt-get install -y --no-install-recommends tzdata ca-certificates \
	&& rm -rf /var/lib/apt/lists/* \
	&& npm install -g --no-audit --no-fund @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
	&& npm cache clean --force \
	&& claude --version \
	&& mkdir -p /data && chown node:node /data
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/dist ./dist
USER node
VOLUME /data
EXPOSE 8790 8791
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||8790)+'/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "dist/server.js"]
