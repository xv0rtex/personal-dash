#!/usr/bin/env python3
# © 2026 xv0rtex (https://github.com/xv0rtex) · AGPL-3.0-only, con las condiciones de NOTICE.md
"""
disk-agent: el agente de cada servidor Linux para el dashboard. Cuenta cómo está la máquina
(CPU, memoria, carga, uptime, discos, red y temperaturas) y, en el de Proxmox, además apaga y
enciende los discos externos.

Va en el HOST (no en un contenedor), como servicio de systemd. Solo usa la biblioteca estándar
de Python; smartctl (smartmontools) para la salud y temperatura de los discos y hdparm, opcionales.

  GET  /system             → la máquina: CPU, memoria, carga, uptime, sistemas de archivos, red,
                             temperaturas, actualizaciones pendientes y si pide reinicio
  GET  /disks              → estado de cada disco externo de la configuración
  GET  /sensors            → temperaturas del servidor: CPU, todos los discos (NVMe, SATA, USB) y placa
  POST /disks/<nombre>/off → comprueba que nadie lo usa, lo desmonta y lo pone en reposo
  POST /disks/<nombre>/on  → lo monta (y con eso vuelve a girar)

Todas las peticiones llevan «Authorization: Bearer <token>». Configuración en
/etc/disk-agent/config.json (ver config.example.json).
"""
import hmac
import json
import os
import re
import subprocess
import sys
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer

CONFIG_PATH = os.environ.get("DISK_AGENT_CONFIG", "/etc/disk-agent/config.json")
LOCK = threading.Lock()  # una acción a la vez
SMART_CACHE = {}  # disco → (cuándo, datos); no se pregunta a cada rato
SMART_TTL = 600


def load_config():
    with open(CONFIG_PATH) as f:
        cfg = json.load(f)
    if not cfg.get("token") or len(cfg["token"]) < 24:
        sys.exit("disk-agent: pon un token de al menos 24 caracteres en " + CONFIG_PATH)
    cfg.setdefault("disks", [])  # en un servidor sin discos externos, ninguno
    for d in cfg.get("disks", []):
        if not re.fullmatch(r"[A-Za-z0-9_-]{1,40}", d.get("name", "")) or not d.get("mount", "").startswith("/"):
            sys.exit("disk-agent: cada disco necesita name (letras, números, - y _) y mount (ruta absoluta)")
    return cfg


CFG = load_config()


def run(cmd, timeout=30):
    """Ejecuta sin shell. Devuelve (código, salida, error)."""
    try:
        p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
        return p.returncode, p.stdout, p.stderr
    except FileNotFoundError:
        return 127, "", f"no está instalado: {cmd[0]}"
    except subprocess.TimeoutExpired:
        return 124, "", "tarda demasiado"


# ---- Dónde está cada disco -------------------------------------------------------------

def mounts():
    out = {}
    with open("/proc/self/mounts") as f:
        for line in f:
            dev, mnt = line.split()[:2]
            out[mnt.replace("\\040", " ")] = dev
    return out


def fstab_source(mount):
    """La línea de /etc/fstab de ese punto de montaje (UUID=…, LABEL=… o /dev/…)."""
    try:
        with open("/etc/fstab") as f:
            for line in f:
                parts = line.split()
                if len(parts) >= 2 and not parts[0].startswith("#") and parts[1] == mount:
                    return parts[0]
    except OSError:
        pass
    return None


def resolve(source):
    if not source:
        return None
    for prefix, folder in (("UUID=", "/dev/disk/by-uuid/"), ("LABEL=", "/dev/disk/by-label/"), ("PARTUUID=", "/dev/disk/by-partuuid/")):
        if source.startswith(prefix):
            path = folder + source[len(prefix):].strip('"')
            return os.path.realpath(path) if os.path.exists(path) else None
    return os.path.realpath(source) if source.startswith("/dev/") and os.path.exists(source) else None


def mount_unit(mount):
    """
    La unidad de systemd de ese montaje (la de un «Directorio» de Proxmox o la que systemd crea
    para cada línea de /etc/fstab). Montar y desmontar a través de ella hace que el proceso que
    lleva el disco (ntfs-3g, exfat…) viva en la unidad de systemd y no dentro de este servicio:
    así, reiniciar el agente no deja el disco colgado.
    """
    code, out, _ = run(["systemd-escape", "-p", "--suffix=mount", mount])
    unit = out.strip()
    if code != 0 or not unit:
        return None
    code, state, _ = run(["systemctl", "show", "-p", "LoadState", "--value", unit])
    return unit if code == 0 and state.strip() == "loaded" else None


def stale(mount):
    """Montado pero roto (p. ej. «Transport endpoint is not connected»: el proceso de FUSE murió)."""
    try:
        os.statvfs(mount)
        return None
    except OSError as e:
        return e.strerror or str(e)


def drop_stale(mount):
    """Quita un montaje colgado sin esperar a nadie."""
    unit = mount_unit(mount)
    if unit:
        run(["systemctl", "stop", unit], timeout=30)
    if mount in mounts():
        run(["umount", "-l", mount], timeout=30)
    if mount in mounts():
        run(["fusermount", "-uz", mount], timeout=30)


def parent_disk(part):
    """/dev/sdb1 → /dev/sdb"""
    if not part:
        return None
    code, out, _ = run(["lsblk", "-no", "PKNAME", part])
    name = out.strip().splitlines()[0] if code == 0 and out.strip() else ""
    return f"/dev/{name}" if name else part


def lsblk_info(disk):
    code, out, _ = run(["lsblk", "-J", "-b", "-d", "-o", "NAME,MODEL,SERIAL,SIZE,TRAN,ROTA,VENDOR", disk])
    try:
        d = json.loads(out)["blockdevices"][0]
        return {
            "model": " ".join(x for x in [(d.get("vendor") or "").strip(), (d.get("model") or "").strip()] if x) or None,
            "serial": d.get("serial"),
            "size": int(d.get("size") or 0),
            "transport": d.get("tran"),
            "rotational": bool(d.get("rota")) if d.get("rota") is not None else None,
        }
    except (ValueError, KeyError, IndexError, TypeError):
        return {}


def smartctl(disk, args):
    """smartctl, y si el adaptador USB no se deja, otra vez con -d sat."""
    code, out, err = run(["smartctl", "-j", *args, disk])
    if "Unknown USB bridge" in out or "Unknown USB bridge" in err or (code & 1 and "-d" not in args):
        code, out, err = run(["smartctl", "-j", "-d", "sat", *args, disk])
    try:
        return code, json.loads(out)
    except ValueError:
        return code, {}


# Los adaptadores USB no entienden todos el mismo «idioma» para hablar con el disco: se prueban por orden
SAT_MODES = ([], ["-d", "sat"], ["-d", "sat,12"])


def transport_of(disk):
    code, out, _ = run(["lsblk", "-dno", "TRAN", disk])
    return out.strip() or None


def power_state(disk, transport=None):
    """
    'active' | 'standby' | None (no se puede saber), sin despertarlo.
    1) smartctl -n standby (ATA): si el adaptador deja pasar la orden, es lo fiable. Solo se cree
       «STANDBY»; «SLEEP» es lo que dice smartctl cuando la orden NO llega (adaptadores USB en UAS).
    2) Si no hay forma por ATA y es USB: la pregunta SCSI «¿estás listo?» (sdparm): tras pararlo con
       la orden SCSI responde «Not ready».
    (hdparm -C no vale: con adaptadores que no pasan la orden dice «standby» siempre.)
    """
    for args in SAT_MODES:
        code, out, _ = run(["smartctl", "-j", *args, "-n", "standby", "-i", disk])
        try:
            data = json.loads(out)
        except ValueError:
            continue
        msgs = json.dumps(data.get("smartctl", {})).upper()
        if code & 2 and "STANDBY" in msgs and "SLEEP" not in msgs:
            return "standby"
        if data.get("model_name") or data.get("serial_number"):
            return "active"
    if (transport or transport_of(disk)) == "usb":
        code, out, err = run(["sdparm", "--command=ready", disk], timeout=15)
        txt = (out + err).lower()
        if "not ready" in txt:
            return "standby"
        if "ready" in txt:
            return "active"
    return None


def smart(disk, state):
    """Salud y temperatura (cacheadas 10 min; si está en reposo, no se pregunta para no despertarlo)."""
    hit = SMART_CACHE.get(disk)
    if hit and time.time() - hit[0] < SMART_TTL:
        return hit[1]
    if state == "standby":
        return hit[1] if hit else None
    code, data = smartctl(disk, ["-n", "standby", "-H", "-A"])
    if not data:
        return None
    passed = data.get("smart_status", {}).get("passed")
    attrs = {a.get("name"): a.get("raw", {}).get("value") for a in data.get("ata_smart_attributes", {}).get("table", [])}
    info = {
        "passed": passed,
        "temperature": data.get("temperature", {}).get("current"),
        "power_on_hours": data.get("power_on_time", {}).get("hours"),
        "reallocated": attrs.get("Reallocated_Sector_Ct"),
        "pending": attrs.get("Current_Pending_Sector"),
    }
    SMART_CACHE[disk] = (time.time(), info)
    return info


def status(d):
    mount = d["mount"]
    mnt = mounts()
    mounted = mount in mnt
    part = os.path.realpath(mnt[mount]) if mounted else resolve(fstab_source(mount))
    disk = parent_disk(part) if part else None
    out = {"name": d["name"], "label": d.get("label") or d["name"], "mount": mount, "mounted": mounted, "present": bool(disk), "device": disk}
    broken = stale(mount) if mounted else None
    if broken:
        out["stale"] = True
        out["error"] = f"El montaje está colgado ({broken}): dale a Encender para rehacerlo"
    elif mounted:
        st = os.statvfs(mount)
        total = st.f_blocks * st.f_frsize
        free = st.f_bavail * st.f_frsize
        out.update(total=total, used=total - st.f_bfree * st.f_frsize, free=free)
    if disk:
        out.update(lsblk_info(disk))
        state = power_state(disk, out.get("transport"))
        out["power"] = state
        out["smart"] = smart(disk, state)
    out["containers"] = lxc_using(mount)
    out["restart_containers"] = bool(d.get("restart_containers"))
    return out


# ---- Apagar y encender -----------------------------------------------------------------

def procs_using(mount):
    """Programas con algo abierto en ese disco (los de los LXC también salen: son procesos del host)."""
    who = []
    # fuser saca los PID por la salida normal («kernel» es el propio montaje, no un programa)
    code, out, err = run(["fuser", "-m", mount])
    for pid in re.findall(r"\b(\d+)", out):
        try:
            with open(f"/proc/{pid}/comm") as f:
                who.append(f"{f.read().strip()} ({pid})")
        except OSError:
            who.append(pid)
    return sorted(set(who))


def lxc_using(mount):
    """Los LXC que montan ese disco (mpN: /mnt/…), encendidos o no."""
    out = []
    try:
        for f in sorted(os.listdir("/etc/pve/lxc")):
            if not f.endswith(".conf"):
                continue
            vmid = f[:-5]
            with open(f"/etc/pve/lxc/{f}") as fh:
                conf = fh.read().split("\n[")[0]  # sin las instantáneas
            if re.search(rf"^mp\d+:\s*{re.escape(mount)}(/|,|\s|$)", conf, re.M):
                code, st, _ = run(["pct", "status", vmid], timeout=10)
                name = re.search(r"^hostname:\s*(\S+)", conf, re.M)
                out.append({"vmid": vmid, "name": name.group(1) if name else f"CT {vmid}", "running": "running" in st})
    except OSError:
        pass
    return out


def ct_label(cts):
    return ", ".join(f"{c['name']} (CT {c['vmid']})" for c in cts)


def stop_cts(cts):
    for c in cts:
        code, _, _ = run(["pct", "shutdown", c["vmid"], "--timeout", "60"], timeout=90)
        if code != 0:
            run(["pct", "stop", c["vmid"]], timeout=60)
    still = [c for c in cts if "running" in run(["pct", "status", c["vmid"]], timeout=10)[1]]
    if still:
        raise RuntimeError(f"No he podido apagar {ct_label(still)}")


def start_cts(cts):
    """Los vuelve a arrancar. Devuelve un aviso si alguno no arranca (sin cortar lo demás)."""
    bad = []
    for c in cts:
        code, _, err = run(["pct", "start", c["vmid"]], timeout=120)
        if code != 0 and "running" not in run(["pct", "status", c["vmid"]], timeout=10)[1]:
            bad.append(f"{c['name']} (CT {c['vmid']}): {err.strip()[:120]}")
    return f"No ha vuelto a arrancar: {'; '.join(bad)}" if bad else None


def spin_down(disk):
    """
    Lo para de verdad y lo comprueba. Primero por ATA (smartctl), luego con la orden SCSI de parar
    (sdparm o sg_start, la que mejor entienden los adaptadores USB) y por último hdparm.
    hdparm con adaptadores USB a veces «funciona» sin hacer nada (SG_IO: bad/missing sense data).
    """
    transport = transport_of(disk)
    scsi = [["sdparm", "--readonly", "--command=stop", disk], ["sg_start", "--stop", disk]]
    ata = [["smartctl", "-d", "sat", "-s", "standby,now", disk], ["smartctl", "-d", "sat,12", "-s", "standby,now", disk], ["hdparm", "-y", disk]]
    # En USB, la orden SCSI de parar es la que entienden los adaptadores; en SATA, la de ATA
    cmds = scsi + ata if transport == "usb" else ata + scsi
    for cmd in cmds:
        code, out, err = run(cmd, timeout=20)
        if code != 0 or "SG_IO" in out + err or "sense data" in out + err:
            continue
        time.sleep(2)
        state = power_state(disk, transport)
        if state == "standby":
            return True
        # Si no hay forma de preguntarle, la orden SCSI de parar es de fiar
        if state is None and cmd[0] in ("sdparm", "sg_start"):
            return True
    return False


def spin_up(disk):
    """Al encender: que arranque el motor (si se paró con la orden SCSI, algunos no vuelven solos)."""
    if not disk:
        return
    for cmd in (["sdparm", "--readonly", "--command=start", disk], ["sg_start", "--start", disk]):
        if run(cmd, timeout=40)[0] == 0:
            return


def unmount(d):
    mount = d["mount"]
    procs = procs_using(mount)
    if procs:
        raise RuntimeError(f"Hay programas usándolo ({', '.join(procs[:5])}): ciérralos antes")
    disk = parent_disk(os.path.realpath(mounts()[mount]))
    run(["sync"], timeout=120)
    unit = mount_unit(mount)
    code, _, err = run(["systemctl", "stop", unit], timeout=60) if unit else run(["umount", mount], timeout=60)
    if code != 0 or mount in mounts():
        raise RuntimeError(f"No se ha podido desmontar: {err.strip()[:200] or 'está ocupado'}")
    # Que nada pueda escribir en la carpeta vacía mientras está desmontado
    if os.path.isdir(mount) and not os.listdir(mount):
        run(["chattr", "+i", mount])
    SMART_CACHE.pop(disk, None)
    if disk and not spin_down(disk):
        return "Desmontado, pero el adaptador USB no deja pararlo (instala sdparm: apt install sdparm). Desmontado nadie lo lee, así que se acabará durmiendo solo"
    return None


def do_mount(d):
    mount = d["mount"]
    unit = mount_unit(mount)
    source = fstab_source(mount)
    if not unit and not source:
        raise RuntimeError(f"{mount} no está en /etc/fstab: añádelo (con UUID y la opción nofail)")
    # Si estaba apagado de la corriente, darle unos segundos a que aparezca
    for _ in range(30):
        if unit or resolve(source):
            break
        time.sleep(1)
    if not unit and not resolve(source):
        raise RuntimeError("El disco no aparece: ¿está enchufado y con corriente?")
    spin_up(parent_disk(resolve(source)) if source else None)
    code, _, err = run(["systemctl", "start", unit], timeout=90) if unit else run(["mount", mount], timeout=90)
    if code != 0 or mount not in mounts():
        raise RuntimeError(f"No se ha podido montar: {err.strip()[:200] or 'el disco no responde'}")


def with_containers(d, action):
    """
    Si un LXC encendido usa el disco: con restart_containers se apaga, se hace la acción y se
    vuelve a arrancar (un contenedor solo ve el disco si estaba montado al arrancar); sin eso, error.
    """
    cts = [c for c in lxc_using(d["mount"]) if c["running"]]
    if cts and not d.get("restart_containers"):
        raise RuntimeError(f"Lo está usando {ct_label(cts)}: apágalo antes (o pon \"restart_containers\": true en la configuración)")
    if cts:
        stop_cts(cts)
    warnings = []
    try:
        w = action()
        if w:
            warnings.append(w)
    finally:
        if cts:
            w = start_cts(cts)
            if w:
                warnings.append(w)
    return " · ".join(warnings) or None


def same_mount_namespace():
    """Si systemd nos ha metido en otro espacio de montajes (PrivateTmp, ProtectHome…), desmontar no valdría de nada."""
    try:
        return os.readlink("/proc/self/ns/mnt") == os.readlink("/proc/1/ns/mnt")
    except OSError:
        return True


NS_ERROR = (
    "El servicio está aislado en su propio espacio de montajes y no puede montar ni desmontar en el Proxmox: "
    "quita PrivateTmp, ProtectHome y ProtectSystem de /etc/systemd/system/disk-agent.service, "
    "luego systemctl daemon-reload && systemctl restart disk-agent"
)


def turn_off(d):
    if not same_mount_namespace():
        raise RuntimeError(NS_ERROR)
    mount = d["mount"]
    if mount in mounts() and stale(mount):
        with_containers(d, lambda: drop_stale(mount))
    if mount not in mounts():
        st = status(d)
        if st["device"] and st.get("power") != "standby":
            spin_down(st["device"])
        return status(d)
    warning = with_containers(d, lambda: unmount(d))
    st = status(d)
    if warning:
        st["warning"] = warning
    return st


def turn_on(d):
    if not same_mount_namespace():
        raise RuntimeError(NS_ERROR)
    mount = d["mount"]
    if mount in mounts() and not stale(mount):
        return status(d)

    def remount():
        if mount in mounts():
            drop_stale(mount)
        return do_mount(d)

    warning = with_containers(d, remount)
    st = status(d)
    if warning:
        st["warning"] = warning
    return st


# ---- Temperaturas del servidor -----------------------------------------------------------

# Qué sensor es la CPU, por orden de preferencia (Intel, AMD, ARM…)
CPU_CHIPS = ("coretemp", "k10temp", "zenpower", "cpu_thermal", "soc_thermal", "x86_pkg_temp", "acpitz")


def _read(path):
    try:
        with open(path) as f:
            return f.read().strip()
    except OSError:
        return None


def _hwmon_device(d):
    """De qué disco es un hwmon: nvme0 → nvme0n1 · drivetemp → sda. None si no es de un disco."""
    dev = os.path.realpath(os.path.join(d, "device"))
    base = os.path.basename(dev)
    if re.fullmatch(r"nvme\d+", base):
        ns = sorted(x for x in os.listdir(dev) if re.fullmatch(base + r"n\d+", x)) if os.path.isdir(dev) else []
        return ns[0] if ns else base + "n1"
    blk = os.path.join(dev, "block")
    if os.path.isdir(blk):
        names = os.listdir(blk)
        return names[0] if names else None
    return None


def _hwmon():
    """Todo /sys/class/hwmon: [{chip, device, temps:[{label, temp, max, crit}]}]"""
    base = "/sys/class/hwmon"
    out = []
    for h in sorted(os.listdir(base)) if os.path.isdir(base) else []:
        d = os.path.join(base, h)
        chip = _read(os.path.join(d, "name")) or h
        temps = []
        for f in sorted(os.listdir(d)):
            m = re.fullmatch(r"temp(\d+)_input", f)
            if not m:
                continue
            raw = _read(os.path.join(d, f))
            if not raw or not raw.lstrip("-").isdigit():
                continue
            c = int(raw) / 1000
            if c <= -40 or c >= 150:  # sensor sin conectar
                continue
            n = m.group(1)

            def lim(kind):
                v = _read(os.path.join(d, f"temp{n}_{kind}"))
                return round(int(v) / 1000) if v and v.lstrip("-").isdigit() and 30 < int(v) / 1000 < 150 else None

            temps.append({"label": _read(os.path.join(d, f"temp{n}_label")) or f"temp{n}", "temp": round(c, 1), "max": lim("max"), "crit": lim("crit")})
        if temps:
            out.append({"chip": chip, "device": _hwmon_device(d), "temps": temps})
    return out


def _units(n):
    return n * 512000 if isinstance(n, int) and n > 0 else None


DRIVES_CACHE = [0, None]
DRIVES_TTL = 120


def drives(hw):
    """
    Todos los discos del servidor (internos y externos) con su temperatura. Los NVMe, del sensor del
    kernel y de su registro SMART (cuánto tiempo han pasado calientes). Los SATA/USB, por SMART, y
    solo si están girando: a un disco en reposo no se le pregunta (se despertaría).
    """
    if DRIVES_CACHE[1] is not None and time.time() - DRIVES_CACHE[0] < DRIVES_TTL:
        return DRIVES_CACHE[1]
    code, out, _ = run(["lsblk", "-J", "-b", "-d", "-o", "NAME,MODEL,SIZE,TRAN,ROTA,TYPE"])
    try:
        devs = [x for x in json.loads(out)["blockdevices"] if x.get("type") == "disk" and not re.match(r"(zram|loop|rbd|nbd|md|dm-|zd|sr)", x["name"])]
    except (ValueError, KeyError, TypeError):
        devs = []
    by_dev = {c["device"]: c for c in hw if c.get("device")}
    res = []
    for x in devs:
        name = x["name"]
        disk = "/dev/" + name
        nvme = name.startswith("nvme")
        rota = bool(x.get("rota")) if x.get("rota") is not None else None
        item = {
            "name": name,
            "model": (x.get("model") or "").strip() or None,
            "size": int(x.get("size") or 0),
            "transport": x.get("tran"),
            "kind": "nvme" if nvme else ("hdd" if rota else "ssd"),
            "temp": None, "warn": None, "crit": None, "sensors": [], "standby": False, "health": None,
        }
        hm = by_dev.get(name)
        if hm:
            first = hm["temps"][0]
            item.update(temp=first["temp"], warn=first["max"], crit=first["crit"])
            item["sensors"] = [{"label": t["label"], "temp": t["temp"]} for t in hm["temps"]]
        if nvme:
            code, data = smartctl(disk, ["-H", "-A"])
            log = data.get("nvme_smart_health_information_log") or {}
            if item["temp"] is None and data.get("temperature", {}).get("current") is not None:
                item["temp"] = data["temperature"]["current"]
            if log:
                item["health"] = {
                    "passed": data.get("smart_status", {}).get("passed"),
                    "critical_warning": log.get("critical_warning"),
                    "percentage_used": log.get("percentage_used"),
                    "media_errors": log.get("media_errors"),
                    # Minutos que ha pasado por encima del umbral de aviso y del crítico (desde siempre)
                    "warning_temp_min": log.get("warning_temp_time"),
                    "critical_temp_min": log.get("critical_comp_time"),
                    # Lo que se ha escrito y leído desde siempre (cada unidad son 1000 bloques de 512 bytes)
                    "written_bytes": _units(log.get("data_units_written")),
                    "read_bytes": _units(log.get("data_units_read")),
                    "power_on_hours": log.get("power_on_hours"),
                    "available_spare": log.get("available_spare"),
                    "spare_threshold": log.get("available_spare_threshold"),
                    "unsafe_shutdowns": log.get("unsafe_shutdowns"),
                }
                extra = [t for t in (log.get("temperature_sensors") or []) if isinstance(t, (int, float))]
                if extra and not item["sensors"]:
                    item["sensors"] = [{"label": f"Sensor {i + 1}", "temp": t} for i, t in enumerate(extra)]
        elif item["temp"] is None:
            state = power_state(disk, x.get("tran"))
            if state == "standby":
                item["standby"] = True
            else:
                info = smart(disk, state)
                if info:
                    item["temp"] = info.get("temperature")
                    item["health"] = {"passed": info.get("passed"), "reallocated": info.get("reallocated"), "pending": info.get("pending")}
        res.append(item)
    DRIVES_CACHE[0], DRIVES_CACHE[1] = time.time(), res
    return res


def sensors():
    """Temperaturas del servidor: CPU, discos (NVMe, SATA, USB) y lo demás que tenga sensor."""
    hw = _hwmon()
    cpu = None
    for name in CPU_CHIPS:
        c = next((x for x in hw if x["chip"] == name), None)
        if not c:
            continue
        pick = next((t for t in c["temps"] if re.match(r"(package|tctl|tdie)", t["label"], re.I)), None) or max(c["temps"], key=lambda t: t["temp"])
        cpu = {"temp": pick["temp"], "crit": pick["crit"], "max": pick["max"], "label": pick["label"], "chip": name,
               "cores": [{"label": t["label"], "temp": t["temp"]} for t in c["temps"] if t is not pick]}
        break
    try:
        dr = drives(hw)
    except Exception as e:  # sin smartctl o lsblk raro: la CPU sale igual
        sys.stderr.write(f"disk-agent: no he podido leer los discos: {e}\n")
        dr = []
    # Lo escrito desde que arrancó el servidor, en total y por máquina
    try:
        stats, up = _diskstats(), int(_uptime())
        src = io_sources(stats)
        for d in dr:
            if d["name"] in stats:
                r, w = stats[d["name"]]
                d["io"] = {"read": r, "written": w, "uptime": up, "sources": src.get(d["name"], [])}
    except Exception as e:
        sys.stderr.write(f"disk-agent: no he podido leer las escrituras: {e}\n")
    # Lo que no es ni CPU ni disco: placa, chipset, tarjeta de red, gráfica…
    other = [{"chip": c["chip"], "label": t["label"], "temp": t["temp"], "crit": t["crit"]}
             for c in hw if c["chip"] not in CPU_CHIPS and not c.get("device") and c["chip"] != "nvme" for t in c["temps"]]
    nvme = [{"label": d["name"], "temp": d["temp"]} for d in dr if d["kind"] == "nvme" and d["temp"] is not None]
    return {"host": os.uname().nodename, "cpu": cpu, "drives": dr, "other": other, "nvme": nvme, "host_io": host_io()}


# ---- Quién escribe en cada disco ---------------------------------------------------------

def _uptime():
    return float((_read("/proc/uptime") or "0").split()[0])


def _diskstats():
    """{nombre: (bytes leídos, bytes escritos)} desde que arrancó el servidor. Un sector son 512 bytes siempre."""
    out = {}
    for line in (_read("/proc/diskstats") or "").splitlines():
        p = line.split()
        if len(p) >= 10:
            out[p[2]] = (int(p[5]) * 512, int(p[9]) * 512)
    return out


def _physical(name, depth=0):
    """Los discos de verdad que hay debajo de un dispositivo: dm-1 → {nvme0n1}, sda1 → {sda}"""
    node = os.path.join("/sys/class/block", name)
    if depth > 8 or not os.path.exists(node):
        return set()
    slaves = os.path.join(node, "slaves")
    under = os.listdir(slaves) if os.path.isdir(slaves) else []
    if under:
        return set().union(*(_physical(s, depth + 1) for s in under))
    if os.path.exists(os.path.join(node, "partition")):
        return {os.path.basename(os.path.dirname(os.path.realpath(node)))}
    return {name}


def _physical_of_file(path):
    """En qué disco está un archivo (vacío si no se sabe: ZFS, red…)"""
    try:
        dev = os.stat(path).st_dev
    except OSError:
        return set()
    link = f"/sys/dev/block/{os.major(dev)}:{os.minor(dev)}"
    return _physical(os.path.basename(os.path.realpath(link))) if os.path.exists(link) else set()


def _vmid(text):
    """vm-105-disk-0, images/105/…, pve-vm--105--disk--0 → 105"""
    m = re.search(r"(?:vm|base|subvol)-+(\d+)-+(?:disk|state|cloudinit)", text) or re.search(r"/images/(\d+)/", text)
    return m.group(1) if m else None


def _kvm_files(pid):
    """Los discos en archivo que tiene abiertos una VM"""
    out = set()
    try:
        for fd in os.listdir(f"/proc/{pid}/fd"):
            try:
                path = os.readlink(f"/proc/{pid}/fd/{fd}")
            except OSError:
                continue
            if "/images/" in path and _vmid(path):
                out.add(path)
    except OSError:
        pass
    return out


def io_sources(stats):
    """
    Lo que ha escrito cada máquina en cada disco: {disco: [{id: "guest:105", dev: "loop3", bytes}, …]}.
    «dev» va aparte porque los loop se reparten al arrancar: el contador es del loop, no de la máquina.
    Se mira en los dispositivos por los que pasa: el loop de un contenedor en .raw o su volumen
    LVM. Una VM con el disco en un archivo no tiene dispositivo: se mira su proceso, y solo si
    todos sus archivos están en el mismo disco (si no, no se sabe cuánto va a cada uno).
    Lo que quede hasta el total del disco es del propio servidor.
    """
    out = {}

    def add(disks, key, dev, n):
        # En un espejo o un RAID se escribe en varios: no se reparte a ojo
        if len(disks) == 1 and n > 0:
            out.setdefault(next(iter(disks)), []).append({"id": key, "dev": dev, "bytes": n})

    by_block = set()
    for name, (_, written) in stats.items():
        if name.startswith("loop"):
            f = _read(f"/sys/class/block/{name}/loop/backing_file")
            vmid = _vmid(f) if f else None
            if vmid:
                add(_physical_of_file(f), f"guest:{vmid}", name, written)
        elif name.startswith("dm-"):
            dm = _read(f"/sys/class/block/{name}/dm/name") or ""
            vmid = _vmid(dm)
            if vmid:
                by_block.add(vmid)
                add(_physical(name), f"guest:{vmid}", name, written)
    for line in (_read("/proc/swaps") or "").splitlines()[1:]:
        dev = os.path.basename(os.path.realpath(line.split()[0]))
        if dev in stats:
            add(_physical(dev), "swap", dev, stats[dev][1])
    run_dir = "/var/run/qemu-server"
    for f in os.listdir(run_dir) if os.path.isdir(run_dir) else []:
        m = re.fullmatch(r"(\d+)\.pid", f)
        pid = _read(os.path.join(run_dir, f)) if m else None
        if not pid or m.group(1) in by_block:
            continue
        disks = set().union(*(_physical_of_file(x) or {"?"} for x in _kvm_files(pid)))
        if len(disks) == 1 and "?" not in disks:
            add(disks, f"guest:{m.group(1)}", f"pid{pid}", _proc_io(pid) or 0)
    return out


def _proc_io(pid):
    m = re.search(r"^write_bytes: (\d+)", _read(f"/proc/{pid}/io") or "", re.M)
    return int(m.group(1)) if m else None


def _unit(pid):
    """El servicio del host al que pertenece un proceso. None si es de una máquina."""
    m = re.search(r"^0::(.*)$", _read(f"/proc/{pid}/cgroup") or "", re.M)
    path = m.group(1) if m else ""
    if re.match(r"/(lxc|lxc\.monitor|qemu\.slice|machine\.slice)(/|$)", path):
        return None
    for part in reversed(path.split("/")):
        if part.endswith(".service") and not part.startswith("user@"):
            return part[: -len(".service")]
        if part.startswith("session-"):
            return "session"
    return "otros"


HOST_IO = {"since": None, "procs": None, "units": {}}


def sample_host_io():
    """
    Lo que escribe cada servicio del propio servidor, sumado desde que arrancó el agente. El
    kernel lo cuenta por proceso y, cuando uno acaba, le pasa su cuenta al padre: así no se pierde
    lo de los procesos cortos (una copia, por ejemplo), pero hay que quitarlo para no contarlo dos veces.
    """
    now = {}
    for pid in filter(str.isdigit, os.listdir("/proc")):
        stat = _read(f"/proc/{pid}/stat")
        if not stat:
            continue
        rest = stat.rsplit(")", 1)[-1].split()
        ppid, start = rest[1], rest[19]
        if pid == "2" or ppid == "2":  # hilos del kernel
            continue
        n = _proc_io(pid)
        if n is not None:
            now[pid] = (start, ppid, n)
    prev = HOST_IO["procs"]
    HOST_IO["procs"] = now
    if prev is None:
        HOST_IO["since"] = time.time()
        return
    gone = {}
    for pid, (start, ppid, n) in prev.items():
        if pid not in now or now[pid][0] != start:
            gone[ppid] = gone.get(ppid, 0) + n
    for pid, (start, _, n) in now.items():
        old = prev.get(pid)
        delta = n - (old[2] if old and old[0] == start else 0) - gone.get(pid, 0)
        if delta <= 0:
            continue
        unit = _unit(pid)
        if unit:
            HOST_IO["units"][unit] = HOST_IO["units"].get(unit, 0) + delta


def _host_io_sampler():
    while True:
        try:
            sample_host_io()
        except Exception as e:
            sys.stderr.write(f"disk-agent: escrituras: {e}\n")
        time.sleep(60)


def host_io():
    if HOST_IO["since"] is None:
        return None
    units = sorted(list(HOST_IO["units"].items()), key=lambda x: -x[1])[:25]
    return {"since": int(HOST_IO["since"]), "units": [{"name": k, "bytes": v} for k, v in units]}


# ---- Sistema: CPU, memoria, carga, uptime, discos y red --------------------------------
# La CPU y la red se miden cada 5 s en segundo plano (hace falta comparar dos lecturas).

SAMPLE = {"cpu": None, "cpu_pct": None, "net": None, "net_at": None, "rx_bps": None, "tx_bps": None}
FS_TYPES = {"ext2", "ext3", "ext4", "xfs", "btrfs", "zfs", "f2fs", "vfat", "exfat", "ntfs", "ntfs3", "fuseblk", "jfs", "reiserfs"}


def _cpu_times():
    with open("/proc/stat") as f:
        v = [int(x) for x in f.readline().split()[1:]]
    idle = v[3] + (v[4] if len(v) > 4 else 0)
    return idle, sum(v[:8])


def _net_bytes():
    """Bytes recibidos y enviados por las interfaces físicas (sin lo, puentes, docker ni veth)."""
    rx = tx = 0
    try:
        with open("/proc/net/dev") as f:
            lines = f.readlines()[2:]
    except OSError:
        return None
    for line in lines:
        name, data = line.split(":", 1)
        name = name.strip()
        if name == "lo" or not os.path.exists(f"/sys/class/net/{name}/device"):
            continue
        cols = data.split()
        rx += int(cols[0])
        tx += int(cols[8])
    return rx, tx


def _sampler():
    while True:
        try:
            now = _cpu_times()
            prev = SAMPLE["cpu"]
            if prev:
                total = now[1] - prev[1]
                SAMPLE["cpu_pct"] = round(100 * (1 - (now[0] - prev[0]) / total), 1) if total > 0 else SAMPLE["cpu_pct"]
            SAMPLE["cpu"] = now
            nb, t = _net_bytes(), time.time()
            if nb and SAMPLE["net"] and SAMPLE["net_at"]:
                dt = t - SAMPLE["net_at"]
                if dt > 0:
                    SAMPLE["rx_bps"] = max(0, round((nb[0] - SAMPLE["net"][0]) / dt))
                    SAMPLE["tx_bps"] = max(0, round((nb[1] - SAMPLE["net"][1]) / dt))
            SAMPLE["net"], SAMPLE["net_at"] = nb, t
        except Exception as e:  # que una lectura rara no pare el muestreo
            sys.stderr.write(f"disk-agent: muestreo: {e}\n")
        time.sleep(5)


def _meminfo():
    out = {}
    with open("/proc/meminfo") as f:
        for line in f:
            k, v = line.split(":", 1)
            out[k] = int(v.split()[0]) * 1024
    return out


def _filesystems():
    """Los sistemas de archivos de verdad (uno por dispositivo), con su ocupación."""
    seen, out = set(), []
    try:
        with open("/proc/mounts") as f:
            rows = [l.split() for l in f]
    except OSError:
        return out
    for dev, mnt, fstype, *_ in rows:
        mnt = mnt.replace("\\040", " ")
        if fstype not in FS_TYPES or dev in seen or mnt.startswith(("/snap", "/var/lib/docker", "/run", "/boot/efi")):
            continue
        try:
            st = os.statvfs(mnt)
        except OSError:
            continue
        total = st.f_blocks * st.f_frsize
        if total < 512 * 1024 * 1024:  # particiones pequeñas (boot, efi…), fuera
            continue
        seen.add(dev)
        free = st.f_bavail * st.f_frsize
        used = total - st.f_bfree * st.f_frsize
        out.append({"mount": mnt, "fstype": fstype, "total": total, "used": used, "free": free, "pct": round(100 * used / (used + free), 1) if used + free else 0})
    return sorted(out, key=lambda x: (x["mount"] != "/", x["mount"]))[:12]


UPDATES = [0, None]


def _updates():
    """Paquetes por actualizar (apt o dnf), cada 6 horas: no hace falta más."""
    if UPDATES[1] is not None and time.time() - UPDATES[0] < 6 * 3600:
        return UPDATES[1]
    n = None
    if os.path.exists("/usr/bin/apt"):
        code, out, _ = run(["apt", "list", "--upgradable"], timeout=60)
        if code == 0:
            n = sum(1 for l in out.splitlines() if "/" in l and "upgradable" in l)
    elif os.path.exists("/usr/bin/dnf"):
        code, out, _ = run(["dnf", "-q", "check-update"], timeout=120)
        if code in (0, 100):
            n = sum(1 for l in out.splitlines() if l.strip() and not l.startswith(("Last", "Obsoleting")))
    UPDATES[0], UPDATES[1] = time.time(), n
    return n


def _os_name():
    try:
        with open("/etc/os-release") as f:
            for line in f:
                if line.startswith("PRETTY_NAME="):
                    return line.split("=", 1)[1].strip().strip('"')
    except OSError:
        pass
    return None


def system():
    with open("/proc/uptime") as f:
        uptime = float(f.read().split()[0])
    mem = _meminfo()
    total, avail = mem.get("MemTotal", 0), mem.get("MemAvailable", mem.get("MemFree", 0))
    try:
        temps = sensors()
    except Exception as e:
        sys.stderr.write(f"disk-agent: sensores: {e}\n")
        temps = None
    load = os.getloadavg()
    return {
        "host": os.uname().nodename,
        "os": _os_name(),
        "kernel": os.uname().release,
        "uptime": int(uptime),
        "cores": os.cpu_count(),
        "cpu_pct": SAMPLE["cpu_pct"],
        "load": [round(x, 2) for x in load],
        "mem": {"total": total, "used": total - avail, "available": avail, "pct": round(100 * (total - avail) / total, 1) if total else 0},
        "swap": {"total": mem.get("SwapTotal", 0), "used": mem.get("SwapTotal", 0) - mem.get("SwapFree", 0)},
        "filesystems": _filesystems(),
        "net": {"rx_bps": SAMPLE["rx_bps"], "tx_bps": SAMPLE["tx_bps"]},
        "updates": _updates(),
        "reboot_required": os.path.exists("/var/run/reboot-required"),
        "sensors": temps,
        "at": int(time.time()),
    }


# ---- HTTP ------------------------------------------------------------------------------

class Handler(BaseHTTPRequestHandler):
    server_version = "disk-agent"

    def log_message(self, fmt, *args):
        sys.stderr.write("disk-agent: %s %s\n" % (self.address_string(), fmt % args))

    def reply(self, code, body):
        data = json.dumps(body, ensure_ascii=False).encode()
        self.send_response(code)
        self.send_header("content-type", "application/json; charset=utf-8")
        self.send_header("content-length", str(len(data)))
        self.end_headers()
        self.wfile.write(data)

    def denied(self):
        """None si puede pasar; si no, responde (IP fuera de «allow» o token malo) y devuelve True."""
        allow = CFG.get("allow")
        ip = self.client_address[0]
        # Desde el propio servidor (localhost) siempre puede, con token: para probarlo ahí mismo
        local = ip in ("127.0.0.1", "::1") or ip.startswith("::ffff:127.")
        if allow and not local and ip not in allow:
            self.reply(403, {"error": f"La IP {ip} no está en «allow» de la configuración"})
            return True
        got = self.headers.get("authorization", "")
        if not hmac.compare_digest(got.encode(), f"Bearer {CFG['token']}".encode()):
            self.reply(401, {"error": "Token no válido"})
            return True
        return None

    def disk(self, name):
        return next((d for d in CFG["disks"] if d["name"] == name), None)

    def do_GET(self):
        if self.denied():
            return
        if self.path.rstrip("/") == "/system":
            try:
                return self.reply(200, system())
            except Exception as e:
                return self.reply(500, {"error": f"No he podido leer el sistema: {e}"[:300]})
        if self.path.rstrip("/") == "/sensors":
            try:
                return self.reply(200, sensors())
            except Exception as e:
                return self.reply(500, {"error": f"No he podido leer los sensores: {e}"[:300]})
        if self.path.rstrip("/") != "/disks":
            return self.reply(404, {"error": "No existe"})
        disks = []
        for d in CFG["disks"]:
            try:
                disks.append(status(d))
            except Exception as e:  # que un disco raro no tire la lista entera
                disks.append({"name": d["name"], "label": d.get("label") or d["name"], "mount": d["mount"], "error": str(e)[:200]})
        self.reply(200, {"disks": disks})

    def do_POST(self):
        if self.denied():
            return
        m = re.fullmatch(r"/disks/([A-Za-z0-9_-]{1,40})/(on|off)", self.path.rstrip("/"))
        d = m and self.disk(m.group(1))
        if not d:
            return self.reply(404, {"error": "Ese disco no está en la configuración"})
        if not LOCK.acquire(timeout=1):
            return self.reply(409, {"error": "Ya hay otra acción en marcha, espera un momento"})
        try:
            st = turn_on(d) if m.group(2) == "on" else turn_off(d)
            sys.stderr.write(f"disk-agent: {d['name']} → {m.group(2)}\n")
            self.reply(200, {"ok": True, "disk": st})
        except RuntimeError as e:
            self.reply(409, {"error": str(e)})
        except Exception as e:
            self.reply(500, {"error": f"Error inesperado: {e}"[:300]})
        finally:
            LOCK.release()


if __name__ == "__main__":
    if os.geteuid() != 0:
        sys.exit("disk-agent: tiene que ir como root (monta, desmonta y habla con los discos)")
    addr = (CFG.get("bind", "0.0.0.0"), int(CFG.get("port", 8791)))
    threading.Thread(target=_sampler, daemon=True).start()
    threading.Thread(target=_host_io_sampler, daemon=True).start()
    srv = ThreadingHTTPServer(addr, Handler)
    # HTTPS propio (para un servidor en internet sin proxy delante): tls_cert y tls_key en la configuración
    if CFG.get("tls_cert") and CFG.get("tls_key"):
        import ssl

        ctx = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
        ctx.minimum_version = ssl.TLSVersion.TLSv1_2
        ctx.load_cert_chain(CFG["tls_cert"], CFG["tls_key"])
        srv.socket = ctx.wrap_socket(srv.socket, server_side=True)
    scheme = "https" if CFG.get("tls_cert") else "http"
    disks = ", ".join(d["name"] for d in CFG["disks"]) or "ninguno"
    print(f"disk-agent escuchando en {scheme}://{addr[0]}:{addr[1]} · discos externos: {disks}", flush=True)
    if CFG["disks"] and not same_mount_namespace():
        print("disk-agent: AVISO: " + NS_ERROR, flush=True)
    srv.serve_forever()
