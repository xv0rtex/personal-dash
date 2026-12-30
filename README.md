<div align="center">

# dash.

**Tu día de un vistazo, en tu propio servidor.**<br>
Agenda, recordatorios, objetivos, proyectos, correo, casa y homelab en una sola web, con un asistente que contesta en el chat, por Telegram y por teléfono.

[**Ver la demo →**](https://xv0rtex.github.io/personal-dash/)

[![CI](https://github.com/xv0rtex/personal-dash/actions/workflows/ci.yml/badge.svg)](https://github.com/xv0rtex/personal-dash/actions/workflows/ci.yml)
[![Licencia AGPL-3.0](https://img.shields.io/badge/licencia-AGPL--3.0-D4F23C)](LICENSE)

[Funciones](#funciones) · [Instalación](#instalación) · [Guía completa](docs/guia.md) · [Registro de cambios](CHANGELOG.md)

</div>

[![La pantalla Hoy, con el resumen del día, la agenda y el tiempo](docs/capturas/hoy-desk.webp)](https://xv0rtex.github.io/personal-dash/)

> *English: a self-hosted personal dashboard for one person (calendar, reminders, goals, projects, mail, smart home and homelab) with a Claude-based assistant you can chat with or call. The interface is available in Spanish and English; the docs are in Spanish.*

## Por qué

El calendario, las tareas, el correo, los hábitos y la casa suelen vivir en apps distintas. **dash.** los junta en una pantalla que se entiende de un vistazo, con un asistente que lo ve todo a la vez y puede cambiarlo.

- **Es tuyo.** Está pensado para una sola persona y se aloja en casa, con Docker y una base de datos SQLite.
- **Eliges qué usas.** Las 25 funciones vienen apagadas. En la bienvenida enciendes las que quieras y lo demás no aparece: ni en el menú, ni en el asistente, ni en segundo plano.
- **El asistente hace cosas.** TARS mira la agenda, busca un hueco, apunta el recordatorio y comprueba que está. Lo que crea se puede deshacer; lo que borra lo confirmas tú. Contesta en la web, por Telegram y por teléfono.
- **Va en el móvil como una app,** con notificaciones, modo oscuro y acceso con Face ID, huella o llave física.

<p align="center"><img src="docs/capturas/movil.webp" alt="Hoy, Entreno y Proyectos en el móvil, y Hoy en modo oscuro" width="900"></p>

## Demo

**[xv0rtex.github.io/personal-dash](https://xv0rtex.github.io/personal-dash/)** tiene los datos de una persona inventada: su agenda, sus proyectos, su correo… Puedes tocarlo todo, pero no guarda nada y el asistente contesta con un texto fijo.

Es una copia estática del modo demo, que GitHub rehace varias veces al día. Para usar el modo demo de verdad en tu ordenador:

```bash
git clone https://github.com/xv0rtex/personal-dash.git && cd personal-dash
docker build -f Dockerfile.demo -t dash-demo .
docker run --rm -p 3000:3000 dash-demo     # http://localhost:3000
```

## Funciones

| | |
| --- | --- |
| **Día a día** | Recordatorios · Objetivos (hábitos, libros y pelis, experiencias, diario cifrado y entreno) · Freno al scroll · Foco · Proyectos · Universidad · Trabajo · Correo · Gastos · Noticias · Regalos · Cuentas atrás · Archivos |
| **Calendario** | Google Calendar · Vista Horario · Traslados con el tráfico previsto |
| **Casa y servidores** | Home Assistant · Homelab (Proxmox, discos, webs vigiladas) · Impresora de tickets · Altavoz |
| **Claude** | Chat con herramientas · Memoria · Llamadas · Cerebro (Obsidian) · Taller |
| **Conexiones** | Carpeta sincronizada con tu ordenador · API con tokens para apps y atajos |

Cada integración es opcional. Lo que no configures sale como «sin configurar» y el resto funciona igual. El detalle está en la [guía](docs/guia.md).

| | |
| --- | --- |
| ![Calendario semanal](docs/capturas/calendario-desk.webp) | ![Objetivos, con el progreso por semanas](docs/capturas/objetivos-desk.webp) |
| ![Noticias como portada de periódico, en modo oscuro](docs/capturas/noticias-dark.webp) | ![Entreno, con el plan de media maratón](docs/capturas/entreno-desk.webp) |
| ![El chat con el asistente](docs/capturas/chat.webp) | ![La pantalla Hoy en modo oscuro](docs/capturas/hoy-dark.webp) |
| ![Tablero de proyectos](docs/capturas/proyectos-desk.webp) | ![Gastos del mes, en modo oscuro](docs/capturas/gastos-dark.webp) |

## Instalación

Necesitas Docker y un dominio con HTTPS que llegue a tu servidor (un túnel de Cloudflare, por ejemplo), porque las passkeys quedan atadas a él.

```bash
git clone https://github.com/xv0rtex/personal-dash.git && cd personal-dash
cp .env.example .env
```

Rellena lo mínimo en el `.env`:

| Variable | Qué poner |
| --- | --- |
| `ORIGIN` | La dirección exacta: `https://dash.example.com` |
| `RP_ID` | El dominio, sin `https`: `dash.example.com` |
| `SETUP_TOKEN` | Una clave para el primer acceso: `openssl rand -base64 32` |
| `ENCRYPTION_KEY` | Cifra el diario y las contraseñas del correo: `openssl rand -hex 32`. Guárdala también fuera del servidor |
| `USER_NAME` | Cómo te llamas |

Y arranca:

```bash
docker compose up -d --build
```

Escucha en `127.0.0.1:3003`: apunta ahí tu túnel. Abre `https://tu-dominio/login`, escribe el `SETUP_TOKEN`, registra tu passkey y la bienvenida te guía con las funciones.

**El asistente** usa [Claude Code](https://claude.com/claude-code) con tu suscripción: ejecuta `claude setup-token` y pon el token en `CLAUDE_CODE_OAUTH_TOKEN`. Sin él, todo lo demás funciona.

**Las llamadas** van en un servicio aparte, en [`voz/`](voz/README.md).

## Cómo está hecho

```mermaid
flowchart LR
    W[Navegador y móvil] -->|HTTPS, passkey| D
    T[Telegram] --> D
    P[Teléfono, Twilio] --> V
    D[dash<br>SvelteKit + SQLite] <-->|MCP| V[voz<br>WebSocket]
    D --> C[Claude Code]
    V --> C
    D --> I[Google Calendar, IMAP,<br>Home Assistant, Proxmox…]
    D -.opcional.-> K[taller<br>Claude Code aislado]
```

- **Web:** SvelteKit 3, Svelte 5 y `better-sqlite3`, con Node 22.
- **Voz:** TypeScript y WebSocket; OpenAI para oír y ElevenLabs para hablar.
- **Seguridad:** CSP estricta, secretos cifrados con AES-256-GCM, contenedor sin root y de solo lectura. Lo que escriben otros (un correo, una web) se trata como datos y nunca como órdenes. Más en la [guía](docs/guia.md#seguridad).

## Desarrollo

```bash
npm ci
DEMO=1 DATA_DIR=/tmp/demo ORIGIN=http://localhost:5173 RP_ID=localhost npm run dev
npm test
npm run check
```

El español es el idioma original; el inglés está en `src/lib/i18n/en.ts`. La demo estática se genera con `DEMO_BASE=/personal-dash npm run demo:pages` ([cómo funciona](demo/pages/build.mjs)).

## Autoría y licencia

© 2026 [**xv0rtex**](https://github.com/xv0rtex). Es un proyecto personal, sin garantía ni soporte.

Se publica con la [**GNU AGPL v3**](LICENSE) y unas [condiciones de autoría](NOTICE.md):

- **Puedes** usarlo, hacer un fork y modificarlo.
- **Tienes que** conservar el crédito a xv0rtex, en el código y abajo en la web, y decir que tu versión está modificada.
- **Si lo distribuyes o dejas que otros usen tu versión,** tienes que ofrecerles su código con esta misma licencia.

A este repositorio solo llegan los cambios que aprueba xv0rtex.
