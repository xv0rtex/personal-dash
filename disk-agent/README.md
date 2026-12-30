# disk-agent

El agente del dashboard para **cada servidor Linux**: cuenta cómo está la máquina (`GET /system`:
CPU, memoria, carga, uptime, sistemas de archivos, red, temperaturas, actualizaciones pendientes y
si pide reinicio). En el **host de Proxmox**, además, deja ver los discos externos y apagarlos o
encenderlos con un botón.

**Otros servidores (un VPS, etc.):** se añaden en *Ajustes › Servidores*, que genera el token y
los comandos de instalación ya rellenos. Ahí no hace falta poner `disks`. Si va por internet,
limita `allow` a tu IP de casa y activa HTTPS propio con `tls_cert`/`tls_key` (certificado
autofirmado; en el dashboard marca «certificado autofirmado»), o mejor, usa Tailscale.

- **Apagar:** comprueba que nadie lo está usando (ni programas ni un LXC encendido con ese
  punto de montaje), lo desmonta y lo pone en reposo. Deja de girar y nada puede escribir en él.
  La carpeta vacía queda bloqueada (`chattr +i`) para que nada escriba por error en el disco del
  sistema mientras está desmontado.
- **Encender:** lo monta y, con eso, vuelve a girar.
- **Temperaturas y salud:** CPU (con cada núcleo), todos los discos del servidor (NVMe, SATA y USB, internos y externos) y lo demás con sensor (placa, chipset…) salen en la tarjeta del homelab en Casa, y Claude los conoce. De los NVMe, además, cada sensor (el controlador suele ir más caliente que el «Composite»), el desgaste, los errores y los minutos que han pasado por encima de su umbral desde siempre. La CPU y los NVMe se leen de `/sys/class/hwmon`; los SATA/USB, por SMART, y solo si están girando (un disco en reposo no se despierta para mirarle la temperatura). Si la CPU sale vacía: `modprobe coretemp` (Intel) o `modprobe k10temp` (AMD).
- **Histórico:** el dashboard guarda la temperatura cada 5 minutos, el desgaste y lo que se escribe cada día, con gráficas en *Casa › Discos*. Avisa si a un NVMe le sube el desgaste (a partir del 80 %), se queda sin celdas de reserva o tiene errores nuevos.
- **Quién escribe:** lo escrito en cada disco desde el arranque y de qué máquina viene (por su loop, su volumen LVM o, en una VM con el disco en un archivo, su proceso). Lo que queda hasta el total es del propio servidor, y de eso cuenta aparte qué servicios escriben más. En ZFS no se puede separar por contenedor: sale todo como del servidor.
- **Avisos por Telegram:** si algo pasa de su umbral más de 10 minutos seguidos, o llega a una temperatura peligrosa (al momento). Repite como mucho cada 2 horas mientras siga caliente y avisa cuando baja. Umbrales: CPU 85 °C (o 10 menos que su límite), NVMe 5 menos que su propio aviso (70 °C si no lo da), discos duros 50 °C, SSD SATA 65 °C. Peligroso = umbral + 10. Se apaga con el ajuste `temps.alerts` = 0; los minutos, con `temps.sustainMin`.
- **Estado:** si está montado, si está en reposo, el espacio usado y libre, el modelo, si es USB,
  y la salud SMART con la temperatura. No lo despierta para mirarlo: si está en reposo, enseña lo
  último que se supo.

Solo usa Python y herramientas que ya trae Proxmox (`smartctl`, `lsblk`, `mount`, `fuser`).
Instala también `sdparm`: es lo que mejor entienden los adaptadores USB para parar el disco (`hdparm` muchas veces no funciona con ellos).

## Instalación (en el host de Proxmox, como root)

```bash
apt install -y sdparm hdparm                # para parar los discos USB
mkdir -p /opt/disk-agent /etc/disk-agent
cp disk-agent.py /opt/disk-agent/
cp config.example.json /etc/disk-agent/config.json
chmod 600 /etc/disk-agent/config.json
openssl rand -hex 32                        # → el token
nano /etc/disk-agent/config.json            # token, IP del dashboard en "allow" y tus discos
cp disk-agent.service /etc/systemd/system/
systemctl daemon-reload && systemctl enable --now disk-agent
curl -s -H "Authorization: Bearer EL_TOKEN" http://localhost:8791/disks   # prueba
```

En el `.env` del dashboard:

```
DISKS_URL=http://IP_DEL_PROXMOX:8791
DISKS_TOKEN=el mismo token
```

## Actualizar

Desde la máquina del dashboard, después del `git pull`:

```bash
scp ~/dash/disk-agent/disk-agent.py root@IP_DEL_PROXMOX:/opt/disk-agent/
ssh root@IP_DEL_PROXMOX systemctl restart disk-agent
```

## Importante: el `/etc/fstab`

Para poder montarlos con el botón, cada disco tiene que estar en `/etc/fstab` (o ser un
«Directorio» creado desde Proxmox, que usa systemd: también vale). Usa el UUID y añade
**`nofail`**, para que el servidor arranque aunque el disco esté apagado:

```
UUID=1234-ABCD  /mnt/WD       ext4  defaults,nofail  0  2
UUID=5678-EFGH  /mnt/Seagate  ext4  defaults,nofail  0  2
```

El UUID lo ves con `blkid`.

Con eso se montan solos al arrancar el servidor, como hasta ahora. Si quieres que uno arranque **apagado** y
solo se monte cuando le des a «Encender» (para cuidarlo), cambia `nofail` por `noauto,nofail` en su línea.

## Cosas a saber

- Si un LXC tiene el disco montado (`mp0: /mnt/WD,…`) y está encendido, por defecto no te deja apagarlo. Si ese contenedor
  solo sirve el disco (p. ej. Samba), pon `"restart_containers": true` en ese disco: al **apagar**, apaga el contenedor,
  desmonta el disco y lo vuelve a arrancar (sin el disco, con la carpeta vacía y bloqueada); al **encender**, lo apaga,
  monta el disco y lo arranca otra vez (un contenedor solo ve el disco si estaba montado cuando arrancó).
- Si `/mnt/WD` es también un almacenamiento de Proxmox, márcalo con `is_mountpoint yes`
  (`pvesm set NOMBRE --is_mountpoint yes`): así Proxmox sabe que puede no estar y no lo da por roto.
- Si algún día quieres borrar la carpeta de un disco desmontado: `chattr -i /mnt/WD`.
- **Discos NTFS o exFAT** (los que vienen formateados para Windows): Linux los monta con FUSE (`ntfs-3g`), y si ese
  proceso muere el montaje queda colgado («Transport endpoint is not connected»). El agente monta y desmonta a través
  de systemd para que no dependa de él, y si ve un montaje colgado te deja «Rehacer» desde el dashboard. Para NTFS es
  mejor el driver del kernel: en el `/etc/fstab` pon `ntfs3` en vez de `ntfs-3g`/`ntfs`
  (`UUID=…  /mnt/Seagate  ntfs3  defaults,nofail,uid=0,gid=0  0  0`).
- Para ver si un disco está parado: `smartctl -d sat -n standby -i /dev/sdX` («Device is in STANDBY mode» = parado). Si en cambio dice «SLEEP», el adaptador USB no deja pasar la pregunta (suele pasar con UAS): entonces usa `sdparm --command=ready /dev/sdX` («Not ready» = parado por el agente). No te fíes de `hdparm -C` con discos USB. Las RPM no se pueden leer: ningún disco las da en tiempo real.
- Un disco en reposo se despierta solo si algo lo lee. Desmontado, nada puede leerlo, así que se queda dormido.
- `allow` es opcional: solo atiende a esas IPs (pon la del dashboard y `127.0.0.1` para probar con `curl` desde el propio Proxmox). Si lo quitas, a cualquiera de la red que tenga el token.
