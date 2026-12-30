# Normas del cerebro

Este vault es el segundo cerebro del usuario y la memoria común de todas sus IAs: Claude en el Mac, ChatGPT, el dashboard y TARS (su asistente en Telegram, la voz y Home Assistant). Sigue el patrón LLM Wiki de Karpathy (https://gist.github.com/karpathy/442a6bf555914893e9891c11519de94f).

Cualquier IA que use este vault sigue estas normas. Si algo no está aquí, pregunta al usuario antes de inventarte una convención. Si nadie puede contestar (por ejemplo, el bibliotecario de noche), apúntalo en `wiki/revisar.md` y sigue con lo demás.

## Las tres capas

| Carpeta | Qué es | Quién escribe |
|---|---|---|
| `raw/` | Materia prima: notas rápidas, apuntes, transcripciones, exportaciones de memoria de otras IAs, documentos. Es la fuente de verdad. | El usuario y cualquier IA, **solo añadiendo**. |
| `wiki/` | Conocimiento ordenado y enlazado: quién es el usuario, cómo piensa, proyectos, decisiones, personas, en qué está ahora. Es la memoria común de verdad. | El bibliotecario (ver abajo). |
| `output/` | Lo que se produce a partir del wiki: informes, borradores, planes, entregables, tablas. | La IA a la que el usuario se lo pida. |

Este archivo (`AGENTS.md`) son las normas. `CLAUDE.md` solo remite aquí. `.obsidian/` es de Obsidian: **ninguna IA lo lee ni lo toca**. `.cerebro/` es del bibliotecario (su estado): nadie más lo toca.

### Nombres, fechas y horas

- **Todas las rutas y nombres van en minúsculas**: `raw/`, `wiki/`, `output/`, `inbox-dashboard-2026-12.md`. Nunca se crean variantes con mayúsculas de algo que ya existe: el Mac no distingue mayúsculas de minúsculas y Syncthing se rompería.
- Nombres con guiones, sin acentos ni espacios.
- **Fechas y horas, siempre en hora de Madrid** (Europe/Madrid): `AAAA-MM-DD` y `HH:MM`.

## `raw/`: inmutable

- Nada de `raw/` se edita, se renombra ni se borra. Solo se añade.
- Estructura:
  - `raw/*.md` y subcarpetas que cree el usuario: fuentes sueltas (exportaciones, documentos, apuntes).
  - `raw/import/`: importaciones de una vez (por ejemplo, `memoria-dashboard-AAAA-MM-DD.md`, la memoria antigua del dashboard).
  - `raw/inbox/`: las capturas del día a día de cada IA, un archivo por agente y por mes.
- Los inbox tampoco se mueven, se vacían ni se editan, ni siquiera el bibliotecario: él guarda hasta dónde ha leído cada uno en `.cerebro/estado-bibliotecario.json`. Así nadie pisa un archivo que otra IA esté escribiendo en el Mac mientras él trabaja en el servidor.

### Capturas en el inbox

Cada IA apunta en su propio archivo del mes en curso, `raw/inbox/inbox-<agente>-AAAA-MM.md`, y si no existe lo crea:

| Agente | Quién |
|---|---|
| `dashboard` | El chat web del dashboard |
| `tars` | TARS: Telegram, la voz y Home Assistant |
| `claude` | Claude en el Mac |
| `chatgpt` | ChatGPT |

Por ejemplo, `raw/inbox/inbox-tars-2026-12.md`. Llevan el prefijo `inbox-` porque los nombres base tienen que ser únicos en todo el vault, y `claude…` chocaría con `CLAUDE.md`.

Formato: **una línea por cosa**, añadida al final, con fecha y hora:

```
- 2026-12-03 09:41 · Decide usar MySQL y no PostgreSQL en la migración del CRM de Campsol, porque el VPS ya lo tiene.
- 2026-12-03 18:02 · Idea: imprimir el resumen del día en la impresora de tickets al despertarse.
```

- **Autocontenida**: que se entienda sola, sin la conversación. Nombres completos, nada de «eso» o «lo de antes».
- **Corta**: una idea por línea. Si son tres cosas, son tres líneas.
- **Qué merece apuntarse**: decisiones, avances de proyectos, ideas, datos sobre el usuario y su gente, preferencias, cambios de planes. **Qué no**: lo pasajero, lo que ya está en el wiki sin cambios, la propia conversación y el **estado interno de cada herramienta**: hasta cuándo no insistir con un pendiente, recordatorios y avisos, tareas o pasos marcados, ajustes. Eso lo guarda el dashboard (o la herramienta que sea) y en el cerebro solo ensucia.
- **Para el bibliotecario:** las líneas de inbox que sean estado de una herramienta (por ejemplo «Proyecto X: no insistir hasta el domingo 13») no se integran en el wiki. Si ya hay alguna en `wiki/`, se quita de la nota y se registra en `log.md` como `cambio`. Si una línea mezcla las dos cosas, se integra solo lo que es conocimiento («el usuario dice que retomará el proyecto X después de exámenes» sí; la fecha de no insistir, no).
- Nunca se reescriben ni se borran líneas anteriores, aunque estén mal. Si algo cambia, se añade una línea nueva que lo corrige («Corrige lo del 3 de diciembre: al final es PostgreSQL»).

## `wiki/`

### Archivos fijos

| Archivo | Qué contiene |
|---|---|
| `hot.md` | Cómo piensal usuario en menos de 500 palabras. Es lo primero que se lee. |
| `ahora.md` | En qué está ahora: proyectos activos, pendientes, plazos cercanos e ideas que tiene en mente. Corto y al día; lo que ya no está «ahora» sale de aquí (y queda en su nota). |
| `index.md` | Mapa de todo el wiki: enlace y resumen de una línea de cada nota, agrupado por carpeta. Se actualiza con cada cambio. Si pasa de unas 150 líneas, se divide en un índice por carpeta (`indice-proyectos.md`, `indice-personas.md`…) e `index.md` queda como portada que enlaza a ellos. |
| `log.md` | Registro de todos los cambios. Solo se añade al final. |
| `revisar.md` | Lo que tiene que decidir el usuario: contradicciones, posibles duplicados, dudas y enlaces rotos. |

### Carpetas

| Carpeta | Qué contiene |
|---|---|
| `fuentes/` | Una página por cada fuente de `raw/` (prefijo `fuente-`, mismo nombre base). Las líneas del inbox no llevan página propia: se citan directamente. |
| `principios/` | Lo que el usuario valora: el *porqué* de sus decisiones. |
| `metodos/` | Cómo trabaja: procesos, stacks y rutinas que repite. |
| `proyectos/` | Una nota por proyecto (estado, objetivo, decisiones, siguientes pasos). |
| `personas/` | Una nota por persona de su vida: relación y contexto, no un expediente. |
| `temas/` | Lo demás que merezca nota propia: asignaturas, el homelab, el coche, aficiones… |

Las carpetas nuevas se crean cuando hacen falta, no antes. Una carpeta nueva que no esté en esta tabla se propone en `revisar.md`.

### Formato de nota

```markdown
---
tipo: proyecto            # hot, ahora, indice, registro, revisar, fuente, principio, metodo, proyecto, persona, tema
estado: activo            # activo, en pausa, terminado, descartado (si no aplica, se omite)
actualizado: 2026-12-03
fuentes: [inbox-dashboard, lo-que-se-de-ti]
aliases: [Campsol, migración CRM]
---

# Migración del CRM de Campsol

…
```

- **Una nota por tema.** Antes de crear una nota, busca si ya existe (por título, `aliases` y en `index.md`). **Actualizar antes que duplicar.**
- Nombres de archivo en minúsculas, con guiones y sin acentos (`migracion-crm.md`). Los nombres base son únicos en todo el vault.
- Enlaces con `[[wikilink]]` (o `[[nombre|texto]]`). Cada nota enlaza al menos con otra y aparece en `index.md`.
- Se usa `aliases` (en plural) porque es lo que entiende Obsidian para encontrar la nota por otros nombres.
- Las notas creadas antes de estas normas (con `actualizada`, `archivo`, `ingerida`…) se pasan todas a este formato en el primer repaso del bibliotecario, de una vez, sin perder ningún dato (lo que no encaje en los campos nuevos se queda como campo extra) y registrándolo en `log.md`.

### Citas: de dónde sale cada dato

Toda afirmación sobre el usuario lleva su fuente en `raw/`:

- **Fuentes sueltas e importaciones**: cita literal con su línea, `«cita» ([[nombre-fuente|raw L##]])`. Las citas son subcadenas exactas de la fuente; solo se quitan las marcas `**` y los acentos graves. Sin puntos suspensivos dentro: si hay que saltar texto, son dos citas.
- **Líneas del inbox**: se citan contra el archivo del mes, con el día y la hora de la captura: `([[inbox-dashboard-2026-12|inbox 03 09:41]])`. Los inbox no tienen página en `fuentes/`; las importaciones sí.
- Los nombres de principios y métodos son interpretación de la IA; las citas son la evidencia. **Sin cita, no entra.**
- Las fuentes en segunda persona (Claude hablándole al usuario) se citan tal cual.
- En cada repaso, el bibliotecario comprueba con `grep` que cada cita literal existe en su fuente (y cada captura citada, en su inbox). Las que no aparezcan se apuntan en `revisar.md`; no se corrigen a ojo.

### Registro (`log.md`)

Cada entrada empieza por `## [AAAA-MM-DD] tipo | título` (tipos: `setup`, `ingest`, `inbox`, `query`, `lint`, `cambio`). Debajo, una línea por nota tocada:

```
## [2026-12-04] inbox | Repaso nocturno
- [[migracion-crm]]: decisión de usar MySQL (de [[inbox-dashboard-2026-12|inbox 03 09:41]]).
- [[ahora]]: añadida la idea de imprimir el resumen del día.
```

### Contradicciones y dudas

- Las contradicciones **nunca se resuelven por cuenta propia**: se anotan en `revisar.md` (y en la página de la fuente), con las dos versiones y sus citas. La nota afectada dice «hay dos versiones, ver [[revisar]]».
- En `revisar.md` también van los posibles duplicados, los enlaces rotos y cualquier duda. Cada punto con fecha. Cuando el usuario lo resuelve, se marca como hecho (`- [x]`) y se registra en `log.md`.

## Quién edita `wiki/`

- **Solo el bibliotecario** (el repaso nocturno del dashboard, a las 03:00, o el botón «Repasar ahora») edita `wiki/` de forma rutinaria: lee lo nuevo de `raw/` desde su última pasada, lo integra, revisa y registra.
- **Todas las demás IAs** solo leen `wiki/` y escriben en su archivo de `raw/inbox/`.
- **Excepción:** si el usuario pide explícitamente «actualiza el cerebro» o «apunta esto en el wiki», esa IA puede editar `wiki/` en ese momento, siguiendo estas mismas normas (citas, `index.md`, `log.md`, nada de duplicados). Antes apunta lo que integra en su inbox, para que el dato tenga fuente.

## Las memorias propias de cada IA

Claude, ChatGPT, el dashboard y TARS pueden tener su propia memoria. Es secundaria: **si contradice al wiki, manda el wiki**. La discrepancia se apunta en tu inbox («Mi memoria dice X, pero el wiki dice Y») para que el bibliotecario la revise, y mientras tanto se responde con lo que dice el wiki.

## Cómo usar el cerebro

- **Para responder:** lee `hot.md`, `ahora.md` e `index.md`, y abre solo las notas que hagan falta. No leas todo el vault de golpe.
- **Para producir algo** (un informe, un plan): guárdalo en `output/AAAA-MM-DD-titulo.md` y enlaza al final las notas de `wiki/` en las que te has basado.
- **Cuando una conversación deja una conclusión, una decisión o un dato nuevo**, apúntalo en tu inbox en ese momento, sin esperar a que te lo pidan.
- Si ves un archivo con `.sync-conflict-` en el nombre, es un conflicto de Syncthing: no lo borres ni lo fusiones, apúntalo en tu inbox para que se revise.

## Prohibido

- Guardar contraseñas, tokens, claves API, códigos de recuperación o cualquier credencial, en ninguna carpeta. Si aparece una, no se copia: se apunta en `revisar.md` que hay que quitarla (sin repetirla).
- Editar, renombrar, mover o borrar nada de `raw/`, inbox incluidos.
- Tocar `.obsidian/`, `.cerebro/`, `.git/`, `.stversions/` o `.stignore`.
- Borrar notas del wiki. Si sobra una, se propone en `revisar.md`.

## Idioma

Todo en español de España.
