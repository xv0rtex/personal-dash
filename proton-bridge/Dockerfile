# Proton Mail Bridge sin pantalla: descifra tu correo de Proton y lo da por IMAP solo al dashboard.
# Usa el .deb oficial de Proton. Cambia BRIDGE_VERSION para actualizar (mira la versión en
# https://proton.me/mail/bridge) y, si quieres, pon su SHA256 en BRIDGE_SHA256 para comprobarlo.
FROM debian:bookworm-slim

ARG BRIDGE_VERSION=3.27.1
ARG BRIDGE_SHA256=

RUN apt-get update \
	&& apt-get install -y --no-install-recommends ca-certificates curl gnupg pass socat tini \
	&& curl -fsSL --proto '=https' -o /tmp/bridge.deb "https://proton.me/download/bridge/protonmail-bridge_${BRIDGE_VERSION}-1_amd64.deb" \
	&& if [ -n "$BRIDGE_SHA256" ]; then echo "$BRIDGE_SHA256  /tmp/bridge.deb" | sha256sum -c -; fi \
	&& apt-get install -y --no-install-recommends /tmp/bridge.deb \
	&& rm -f /tmp/bridge.deb \
	&& apt-get purge -y curl && apt-get autoremove -y \
	&& rm -rf /var/lib/apt/lists/* \
	&& useradd --create-home --uid 1002 bridge

COPY --chmod=755 entrypoint.sh /usr/local/bin/entrypoint.sh

USER bridge
ENV HOME=/home/bridge
WORKDIR /home/bridge
VOLUME /home/bridge
# Solo para la red interna de Docker (no lo publiques con ports:)
EXPOSE 1144

ENTRYPOINT ["/usr/bin/tini", "--", "/usr/local/bin/entrypoint.sh"]
CMD ["run"]
