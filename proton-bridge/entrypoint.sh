#!/bin/sh
# © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
# run (por defecto): Bridge sin pantalla + reenvío de su IMAP (127.0.0.1:1143) a la red interna (:1144)
# init: consola de Bridge para iniciar sesión la primera vez (login, info, exit)
set -e
ID='Proton Bridge <bridge@localhost>'

# Llavero de Bridge: «pass» con una clave GPG propia, creada la primera vez dentro del volumen
if ! gpg --batch --list-secret-keys "$ID" >/dev/null 2>&1; then
	echo "[bridge] Creando el llavero (solo la primera vez)…"
	gpg --batch --pinentry-mode loopback --passphrase '' --quick-gen-key "$ID" default default never
	pass init "$ID" >/dev/null
fi
chmod 700 "$HOME/.gnupg" "$HOME/.password-store" 2>/dev/null || true

case "$1" in
	init | login | cli)
		echo "[bridge] Consola de Bridge. Escribe: login  (tu cuenta de Proton y 2FA), luego: info  (usuario y contraseña IMAP para el dashboard), y: exit"
		exec protonmail-bridge --cli
		;;
	run)
		socat TCP-LISTEN:1144,fork,reuseaddr TCP:127.0.0.1:1143 &
		exec protonmail-bridge --noninteractive
		;;
	*)
		exec "$@"
		;;
esac
