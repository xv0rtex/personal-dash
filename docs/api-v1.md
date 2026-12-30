# API v1 para apps (una del Mac, atajos…)

Base: `https://dash.example.com/api/v1`

## Autenticación

Crea un token en **Ajustes › Apps y tokens** y elige sus permisos:

| Permiso     | Endpoints                                  |
|-------------|--------------------------------------------|
| `reminders` | `/reminders`, parte de `/summary`          |
| `projects`  | `/projects…`, parte de `/summary`          |
| `chat`      | `/chat`, `/actions/{id}/…`                 |
| `health`    | `/health` (pasos y sueño del iPhone)       |
| `calls`     | `/wake` (llamada de buenos días)           |
| `freno`     | `/freno` (freno al scroll)                 |

Cada petición lleva la cabecera:

```
Authorization: Bearer vida_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx
```

- El token se enseña una sola vez. En macOS, guárdalo en el Llavero (Keychain).
- Se puede revocar en cualquier momento desde Ajustes.
- Límite: 240 peticiones/minuto por token (20/minuto en `/chat`). Si te pasas: `429`.
- Las respuestas son siempre JSON. Si algo falla: `{ "error": "mensaje legible" }` con
  `400` (datos mal), `401` (token mal o revocado), `403` (sin ese permiso), `404`, `429`,
  `503` (servicio no configurado, p. ej. Home Assistant) o `500`.
- Fechas: los instantes van en ISO 8601 UTC (`2026-10-12T08:00:00.000Z`). Las fechas
  «de calendario» (`due`, `due_date`) van como `YYYY-MM-DD` o `YYYY-MM-DDTHH:MM` en hora de
  Madrid.

## Comprobar el token

`GET /api/v1`

```json
{ "ok": true, "token": { "name": "MacBook", "scopes": ["reminders","projects","chat"] }, "server_time": "…" }
```

## Resumen para el notch

`GET /api/v1/summary` — todo en una petición (solo lo que permita el token).

```json
{
  "now": "2026-10-11T20:00:00.000Z",
  "reminders": {
    "overdue":  [Reminder],
    "today":    [Reminder],
    "upcoming": [Reminder],          // próximos 10 con fecha
    "undated_count": 3
  },
  "projects": {
    "in_progress": [Project],
    "waiting":     [Project],
    "ideas_count": 5,
    "deadlines":   [Deadline]        // próximos 14 días: uni (calendario) y proyectos
  }
}
```

Si algo falla, `reminders` llega como `{ "error": "…" }` y lo demás sigue.

## Recordatorios

**Reminder**

```json
{
  "list": "todo.pendientes", "list_name": "Pendientes", "uid": "a1b2…",
  "summary": "Llamar al taller", "description": null,
  "due": "2026-10-12T10:00", "due_at": "2026-10-12T08:00:00.000Z", "has_time": true,
  "overdue": false, "today": false
}
```

- `GET /api/v1/reminders` → `{ "lists": [{ "id", "name" }], "items": [Reminder] }` (pendientes, por fecha)
- `POST /api/v1/reminders` `{ "summary": "Comprar pilas", "due": "2026-10-12T10:00", "list": "todo.pendientes" }`
  → `{ "ok": true, "list", "uid" }` (`due` y `list` opcionales)
- `PATCH /api/v1/reminders` `{ "list", "uid", … }` con una o varias de:
  - `"done": true` / `false`
  - `"snooze": "1h"` · `"tomorrow"` (mañana a la hora por defecto) · `"2026-10-13T09:00"`
  - `"due": "2026-10-13"` o `null` para quitarla
  - `"summary": "nuevo texto"`

  → `{ "ok": true, "item": {…} }`

## Proyectos

**Project**

```json
{
  "id": 9, "title": "TFG", "status": "progress", "area": "uni",
  "next_step": "Revisar bibliografía", "steps_done": 3, "steps_total": 8, "progress": 0.38,
  "due_date": "2026-12-07", "next_due": { "date": "2026-10-30", "text": "Diseño del sistema" },
  "reminders_pending": 1, "tags": ["tfg"], "link": null,
  "updated_at": 1791717792472, "last_log_at": null
}
```

`status`: `idea` · `progress` · `waiting` · `done`. `area`: `personal` · `uni`.

- `GET /api/v1/projects?area=uni&status=progress` → `{ "projects": [Project] }` (filtros opcionales)
- `POST /api/v1/projects` `{ "title": "Idea nueva", "area": "personal" }` → `{ "ok": true, "project" }`
- `GET /api/v1/projects/{id}` →
  ```json
  { "project": { …Project, "notes": "la idea…" },
    "steps": [{ "id": 1, "text": "Estado del arte", "done": false, "due": "2026-10-12" }],
    "log": [{ "id": 4, "text": "He terminado el capítulo 2", "at": "…" }],
    "reminders": [{ "id": 3, "at": "…", "text": "Sigue con el TFG", "call": false }] }
  ```
- `PATCH /api/v1/projects/{id}` `{ "status": "done" }` (también `next_step`, `title`, `area`, `due_date`)
- `POST /api/v1/projects/{id}/steps` `{ "text": "Escribir conclusiones", "due": "2026-11-20" }`
- `PATCH /api/v1/projects/{id}/steps` `{ "step_id": 1, "done": true }` (también `text`, `due`)
  → `{ "ok": true, "step", "steps_done", "steps_total" }`
- `POST /api/v1/projects/{id}/log` `{ "text": "He terminado el capítulo 2" }`

## Chat

`POST /api/v1/chat`

```json
{ "messages": [
    { "role": "user", "content": "¿Qué tengo mañana?" }
] }
```

La app guarda la conversación y manda los últimos mensajes cada vez (máximo 20; el último
tiene que ser del usuario). Respuesta:

```json
{ "reply": "Mañana tienes Redes a las 15:00…",
  "actions": [{ "id": "x1K1kaLXXtn1", "tool": "add_todo", "status": "done",
                "summary": "Recordatorio añadido · …", "detail": null,
                "undoable": true, "destructive": false }] }
```

`status` de cada acción: `done` · `pending` (necesita confirmación: borrar algo, llamar a
alguien…) · `failed` · `cancelled` · `undone`.

## Explicar una captura (estudio)

`POST /api/v1/explain` (permiso `chat`, mismo límite que el chat)

```json
{ "image": "<base64 PNG o JPEG>", "media_type": "image/jpeg", "note": "opcional" }
```

Para el atajo de estudio de una app del Mac: una captura con una pregunta → la respuesta y el porqué.
Hasta 15 MB de imagen (mejor reducirla antes: ~1600 px de lado y JPEG). Respuesta:

```json
{ "kind": "test", "answer": "B", "answer_text": "TCP garantiza el orden",
  "question": "¿Qué protocolo…?", "explanation": "Porque…",
  "others": [{ "option": "A", "why": "UDP no confirma la entrega" }] }
```

Si no es tipo test: `"kind": "other"`, `"answer": null` y la respuesta en `answer_text`.

- `POST /api/v1/actions/{id}/confirm` — hacer una acción `pending`
- `POST /api/v1/actions/{id}/cancel` — descartarla
- `POST /api/v1/actions/{id}/undo` — deshacer una hecha (si `undoable`)

Las respuestas pueden tardar varios segundos (Claude, y a veces busca en internet): usa un
timeout de 120 s. El consumo sale en Ajustes › Consumo como «Apps».

## Salud

Permiso `health`. Para que un atajo del iPhone apunte los pasos y el sueño en los hábitos
enlazados a «Salud del iPhone» (*Ajustes › Hábitos*). Cada envío **sustituye** el valor del
día, así que el atajo se puede lanzar varias veces.

- `GET /api/v1/health` → `{ habits: [{ name, metric, goal, unit }], metrics }` (para probar el token).
- `POST /api/v1/health`:

```json
{
  "steps": 8432,
  "sleep": "2026-10-18T00:05:00+02:00;2026-10-18T03:10:00+02:00;Básico\n2026-10-18T03:10:00+02:00;2026-10-18T03:25:00+02:00;Despierto\n…",
  "date": "2026-10-18"
}
```

| Campo | Qué es |
| --- | --- |
| `steps` | Pasos del día (número o texto: `8432`, `"8.432"`). |
| `sleep` | Muestras de «Análisis del sueño», una por línea: `inicio;fin;valor` (fechas ISO 8601; también vale `18/10/26, 7:12`). Valores en español o inglés (*En cama, Dormido, Despierto, Básico, Profundo, REM…*). También un array `[{start, end, value}]`. |
| `sleep_minutes` / `sleep_hours` | Alternativa a `sleep` si ya lo traes calculado. |
| `steps` (histórico) | Varios días a la vez: texto con una línea por día, `fecha;pasos` (lo que sale de buscar los pasos agrupados por día). |
| `date` | Día de los pasos (por defecto hoy). Para el sueño, la noche que termina ese día. |
| `sleep_date` | Para forzar solo el día del sueño. |

El sueño de un día es lo dormido entre las 18:00 del día anterior y las 18:00 de ese día: se
juntan las muestras que se solapan (reloj y móvil), no cuentan los ratos despierto y, si no hay
fases, se usa «En cama» menos lo despierto. Sin `date`, el día es el de la última muestra.
Si las muestras abarcan más de día y medio (un **histórico**, p. ej. las de los últimos 15 días),
se apuntan todas las noches menos la más antigua, que suele llegar cortada por el filtro. La
respuesta trae entonces `steps_days` y `sleep_nights` con lo apuntado.

Respuesta:

```json
{ "ok": true, "message": "Apuntado: 8432 pasos y 7 h de sueño (00:05–07:20).",
  "saved": [{ "habit": "Pasos", "date": "2026-10-18", "value": 8432 }, { "habit": "Dormir", "date": "2026-10-18", "value": 420 }],
  "steps": { "date": "2026-10-18", "value": 8432 }, "sleep": { "date": "2026-10-18", "minutes": 420, "from": "00:05", "to": "07:20" },
  "warnings": [] }
```

## Freno al scroll

Permiso `freno`. Lo llama un atajo del iPhone al abrir Instagram (los pasos, en *Ajustes › Freno al scroll*).

- `POST /api/v1/freno` `{ "app": "instagram" }` → `{ "ok": true, "preguntar": "Es la 4.ª vez que abres Instagram hoy.\n\nHoy tienes gym a las 18:00. Deja la bolsa preparada." }`.
  Sin `preguntar`, no hay que enseñar nada: acabas de elegir seguir o solo se está contando.
- `POST /api/v1/freno` `{ "app": "instagram", "respuesta": "dejo" }` → apunta lo elegido (`dejo` o `sigo`) en la última apertura.

`app`: `instagram`, `youtube`, `tiktok`, `x` o `reddit`.

## Llamada de buenos días (despertador)

Permiso `calls`. Para que un atajo del iPhone ponga tus alarmas y, a la vez, le diga al
dashboard a qué hora tiene que llamarte Claude (te despierta y te cuenta el día). Hay **una por
mañana**: si lo vuelves a mandar, cambia la hora. Ese día no se hace la de hora fija (si la tienes).
Si no lo coges, vuelve a llamar a los 3 minutos (hasta 3 veces en total). La hora que mandas es
la de la **llamada**: el atajo la calcula a partir de la de la alarma (p. ej. alarma + 5 min).
Los pasos del atajo están en *Ajustes › Llamadas › Llamada de buenos días*.

- `POST /api/v1/wake` con `{ "time": "7:30" }` → la próxima vez que sean las 7:30 (si ya han pasado hoy, mañana).
  También vale `{ "time": "7:30", "date": "2026-11-08" }` o una fecha completa en ISO 8601 (`"2026-11-08T07:30:00+01:00"`). Como mucho, a una semana vista.
- `GET /api/v1/wake/suggestion` → a qué hora levantarte y qué tienes ese día, para enseñarlo antes de preguntar la hora:
  `{ "date": "2027-01-11", "time": "07:00", "at": "2027-01-11T07:00:00+01:00", "summary": "Mañana, lunes 11: Piscina a las 7:15 y trabajo a las 8:30.", "reason": "Te recomiendo las 7:00: tienes Piscina a las 7:15.", "text": "<summary>\n\n<reason>" }`.
  Es la hora de la **alarma**. Hasta mediodía, el día es hoy (si esa hora no ha pasado). Solo mira: no programa la llamada ni cuenta como acostarte.
- `GET /api/v1/wake` → `{ wake: { id, at, when } | null, message }`.
- `DELETE /api/v1/wake` (opcional `{ "date": "2026-11-08" }`) → la quita.

Respuesta del POST:

```json
{ "ok": true, "wake": { "id": 12, "at": "2026-11-08T06:30:00.000Z", "when": "mañana a las 07:30" }, "replaced": 0,
  "message": "Te llamo mañana a las 07:30." }
```

Si no coges, te llega un aviso.

El momento en que lo mandas cuenta como la hora de acostarte: si esa noche no llega el sueño por
`/health`, se apunta desde entonces hasta la alarma, marcado como estimado. Si quitas la llamada, no.

## Archivos

Permiso `files`. La carpeta Dash por rutas relativas (`Notas/compra.md`; también vale `Dash/Notas/compra.md`).

| Método | Ruta | Qué hace |
| --- | --- | --- |
| GET | `/api/v1/files?path=Notas` | Lista una carpeta: `{ dir, entries: [{ name, path, kind, size, mtime, mime }] }` |
| GET | `/api/v1/files?path=Notas/compra.md` | Info del archivo y, si es de texto (hasta 5 MB), `text` |
| GET | `/api/v1/files?q=factura&path=Archivos` | Busca por nombre (en esa carpeta y sus subcarpetas) |
| GET | `/api/v1/files/raw?path=…` | El archivo tal cual (admite `Range`; `&download=1` para descargarlo) |
| PUT | `/api/v1/files` | Escribe texto: `{ path, text, mode?: "replace" \| "append" \| "create", base_mtime? }` |
| POST | `/api/v1/files?dir=Notas&name=foto.jpg` | Sube un archivo (el cuerpo son los bytes, hasta 20 MB; si el nombre existe, «foto (2).jpg») |

`kind` es `dir`, `image`, `pdf`, `video`, `audio`, `markdown`, `text` u `other`. Con `base_mtime` (el `mtime` que leíste), si ha cambiado mientras tanto responde 409 y no pisa nada.

## Subir un .ics a un calendario

Permiso `push`. `POST /api/v1/push` con el `.ics` como cuerpo (o en un formulario `multipart/form-data`). Lo que traiga va al calendario de Google de `PUSH_CALENDAR_ID`:

- Lo que ya está (mismo `UID`) no se toca, salvo que llegue una versión más nueva (`SEQUENCE` mayor): entonces se actualiza.
- Lo nuevo se crea; lo que viene cancelado y ya estaba, se borra; lo que borraste tú en Google no vuelve.
- Series con sus excepciones, eventos de día entero y las zonas horarias de Outlook («Romance Standard Time», «(UTC+01:00) Bruselas, Madrid…»).

```bash
curl -H "Authorization: Bearer $TOKEN" --data-binary @calendario.ics https://tu-dominio/api/v1/push
# {"ok":true,"total":120,"added":3,"updated":1,"removed":0,"skipped":116,"errors":[]}
```

## Ejemplo en Swift

```swift
var req = URLRequest(url: URL(string: "https://dash.example.com/api/v1/summary")!)
req.setValue("Bearer \(token)", forHTTPHeaderField: "Authorization")
let (data, res) = try await URLSession.shared.data(for: req)
guard (res as? HTTPURLResponse)?.statusCode == 200 else { /* {"error": …} */ }
```
