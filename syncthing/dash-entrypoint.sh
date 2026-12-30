#!/bin/sh
# © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
# Prepara la carpeta Dash antes de arrancar Syncthing (como el usuario PUID:PGID):
#   Dash/Proyectos  los proyectos del taller (los escribe Claude, uid 1001, como Syncthing)
#   Dash/Archivos   lo que mandas «Al Mac» desde el dashboard (lo escribe el dashboard, uid 1000)
# y todo se puede tocar desde Archivos en el dashboard (grupo 1001)
set -eu
if [ -z "${STGUIAPIKEY:-}" ]; then
	echo "[syncthing] Falta SYNCTHING_API_KEY en el .env (genera una: openssl rand -hex 24)"
	exit 1
fi
D=/var/syncthing/Dash
mkdir -p "$D/Proyectos" "$D/Archivos"
chown "${PUID}:${PGID}" "$D" "$D/Proyectos" "$D/Archivos"
chmod 2775 "$D" "$D/Proyectos"
# El dashboard es otro usuario: Archivos tiene que dejarle escribir
chmod 2777 "$D/Archivos"
# Archivos (/archivos en el dashboard) edita toda la carpeta: el dashboard está en el grupo de
# Syncthing (group_add en el compose). Lo que ya había, que el grupo pueda escribirlo; las
# carpetas con setgid para que lo nuevo herede el grupo, y umask 002 para lo que traiga del Mac.
find "$D" -path "$D/.stversions" -prune -o \( -type d ! -perm -2070 -exec chmod g+rwxs {} + \) -o \( -type f ! -perm -0060 -exec chmod g+rw {} + \) 2>/dev/null || true
# Cerebro (el vault de Obsidian), si está montado: del mismo usuario y grupo que el resto, para que
# Syncthing, Claude en el taller y el dashboard (grupo 1001) puedan escribir. No se entra en .obsidian
# ni en .git: eso no se toca.
C=/var/syncthing/Cerebro
if [ -d "$C" ]; then
	chown "${PUID}:${PGID}" "$C"
	chmod 2775 "$C"
	find "$C" \( -path "$C/.obsidian" -o -path "$C/.git" -o -path "$C/.stversions" \) -prune -o \( -type d ! -perm -2070 -exec chmod g+rwxs {} + \) -o \( -type f ! -perm -0060 -exec chmod g+rw {} + \) 2>/dev/null || true
fi
umask 002
exec /bin/entrypoint.sh /bin/syncthing "$@"
