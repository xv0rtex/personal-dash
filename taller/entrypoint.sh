#!/bin/sh
# © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
# Cortafuegos del taller: qué parte de tu red local puede ver Claude. Internet siempre sí, y
# también la red de Docker de este compose (para hablar con el dashboard) y el DNS interno.
#
#   TALLER_LAN=off                         (por defecto) nada de tu red local
#   TALLER_LAN=all                         toda tu red local (192.168.x.x, 10.x…)
#   TALLER_LAN=192.168.1.50,192.168.1.0/24 solo esas IPs o redes
#
# TALLER_ALLOW_LAN=1 (lo de antes) equivale a TALLER_LAN=all.
set -e
LAN="${TALLER_LAN:-off}"
[ "${TALLER_ALLOW_LAN:-0}" = "1" ] && LAN=all
LAN=$(echo "$LAN" | tr ',;' '  ')

if [ "$LAN" = "all" ]; then
	iptables -F OUTPUT 2>/dev/null || true
	echo "[taller] red local: toda (TALLER_LAN=all). Claude puede llegar a cualquier equipo de tu red"
elif iptables -L OUTPUT >/dev/null 2>&1; then
	SUBNET=$(ip -4 route | awk '/proto kernel/ {print $1; exit}')
	iptables -F OUTPUT
	iptables -A OUTPUT -o lo -j ACCEPT
	iptables -A OUTPUT -m state --state ESTABLISHED,RELATED -j ACCEPT
	GW=$(ip -4 route | awk '/^default/ {print $3; exit}')
	ALLOWED=""
	if [ "$LAN" != "off" ] && [ "$LAN" != "0" ] && [ "$LAN" != "no" ]; then
		for NET in $LAN; do
			if echo "$NET" | grep -Eq '^([0-9]{1,3}\.){3}[0-9]{1,3}(/[0-9]{1,2})?$'; then
				iptables -A OUTPUT -d "$NET" -j ACCEPT
				ALLOWED="$ALLOWED $NET"
			else
				echo "[taller] TALLER_LAN: «$NET» no es una IP ni una red (p. ej. 192.168.1.50 o 192.168.1.0/24), la ignoro"
			fi
		done
	fi
	# La puerta de enlace de Docker es la propia máquina: por ahí se llegaría a todo lo que escucha en
	# ella (el servidor de voz, SSH…). Fuera, salvo que la hayas puesto en TALLER_LAN.
	[ -n "$GW" ] && iptables -A OUTPUT -d "$GW" -j REJECT
	[ -n "$SUBNET" ] && iptables -A OUTPUT -d "$SUBNET" -j ACCEPT
	for NET in 10.0.0.0/8 172.16.0.0/12 192.168.0.0/16 100.64.0.0/10 169.254.0.0/16 224.0.0.0/4; do
		iptables -A OUTPUT -d "$NET" -j REJECT
	done
	ip6tables -A OUTPUT -o lo -j ACCEPT 2>/dev/null || true
	ip6tables -A OUTPUT -d fc00::/7 -j REJECT 2>/dev/null || true
	ip6tables -A OUTPUT -d fe80::/10 -j REJECT 2>/dev/null || true
	if [ -n "$ALLOWED" ]; then
		echo "[taller] cortafuegos: internet sí; de tu red local solo:$ALLOWED (y ${SUBNET:-?} de Docker)"
		export TALLER_LAN_ALLOWED="${ALLOWED# }"
	else
		echo "[taller] cortafuegos: internet sí; red local no (solo ${SUBNET:-?} de Docker)"
	fi
else
	echo "[taller] ERROR: sin permiso para poner el cortafuegos (falta cap_add NET_ADMIN)."
	echo "[taller] No arranco sin él. Si de verdad quieres que llegue a toda tu red local: TALLER_LAN=all"
	exit 1
fi
[ "$LAN" = "all" ] && export TALLER_LAN_ALLOWED=all

mkdir -p /work/ideas /work/.home
chown worker:worker /work /work/ideas /work/.home
# Lo que cree Claude en la carpeta Dash, editable también por el dashboard (grupo de Syncthing)
umask 002
exec node /app/server.mjs
