# Taller: Claude Code desarrolla aquí tus ideas, aislado del dashboard y de tu red local.
FROM node:22-bookworm
ARG CLAUDE_CODE_VERSION=2.1.358
ENV TZ=Europe/Madrid \
	LANG=es_ES.UTF-8 \
	PIP_BREAK_SYSTEM_PACKAGES=1 \
	WORK_DIR=/work \
	WORKER_UID=1001 \
	WORKER_GID=1001
# Lo que suele hacer falta para una web, un script o un documento (y para los archivos del
# chat limpio: PDF, imágenes, Office). Lo demás, Claude lo instala.
RUN apt-get update \
	&& apt-get install -y --no-install-recommends \
		git curl ca-certificates zip unzip jq iptables iproute2 procps locales tzdata \
		python3 python3-pip python3-venv build-essential pandoc poppler-utils imagemagick \
	&& sed -i 's/# es_ES.UTF-8/es_ES.UTF-8/' /etc/locale.gen && locale-gen \
	&& pip3 install --no-cache-dir python-pptx python-docx openpyxl markdown reportlab pypdf pillow \
	&& rm -rf /var/lib/apt/lists/* \
	&& npm install -g --no-audit --no-fund @anthropic-ai/claude-code@${CLAUDE_CODE_VERSION} \
	&& npm cache clean --force \
	&& groupadd -g 1001 worker && useradd -m -u 1001 -g 1001 -s /bin/bash worker \
	&& mkdir -p /work && chown worker:worker /work
WORKDIR /app
COPY server.mjs stream.mjs entrypoint.sh ./
RUN chmod +x entrypoint.sh
VOLUME /work
EXPOSE 8795
HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
	CMD curl -fsS http://127.0.0.1:8795/health || exit 1
ENTRYPOINT ["/app/entrypoint.sh"]
