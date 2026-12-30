# ---- Build -----------------------------------------------------------------
FROM node:22-bookworm-slim AS build
WORKDIR /app
# Toolchain por si better-sqlite3 no encuentra binario precompilado para tu arquitectura
RUN apt-get update \
	&& apt-get install -y --no-install-recommends python3 make g++ \
	&& rm -rf /var/lib/apt/lists/*
COPY package.json package-lock.json ./
RUN npm ci --no-audit --no-fund
COPY . .
RUN npm run build && npm prune --omit=dev --no-audit --no-fund

# ---- Runtime ---------------------------------------------------------------
FROM node:22-bookworm-slim
# Claude Code (CLI) para el resumen y el asistente con tu suscripción. Versión fijada:
# súbela a mano cuando quieras (ARG) y reconstruye.
ARG CLAUDE_CODE_VERSION=2.1.358
ENV NODE_ENV=production \
	HOST=0.0.0.0 \
	PORT=3000 \
	DATA_DIR=/data \
	BODY_SIZE_LIMIT=20M \
	TZ=Europe/Madrid
# poppler: para que Claude abra los PDF por páginas
RUN apt-get update \
	&& apt-get install -y --no-install-recommends tzdata poppler-utils \
	&& rm -rf /var/lib/apt/lists/* \
	&& npm install -g --no-audit --no-fund @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
	&& npm cache clean --force \
	&& claude --version \
	&& mkdir -p /data /sync && chown node:node /data /sync
WORKDIR /app
COPY --from=build --chown=node:node /app/package.json ./
COPY --from=build --chown=node:node /app/node_modules ./node_modules
COPY --from=build --chown=node:node /app/build ./build
COPY --from=build --chown=node:node /app/scripts ./scripts
COPY --from=build --chown=node:node /app/server.js ./server.js
USER node
VOLUME /data
EXPOSE 3000
HEALTHCHECK --interval=30s --timeout=5s --start-period=15s --retries=3 \
	CMD node -e "fetch('http://127.0.0.1:'+(process.env.PORT||3000)+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["node", "server.js"]
