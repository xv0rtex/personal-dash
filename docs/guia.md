# Guía completa

Todo lo que hace el dashboard, cómo se configura cada integración y cómo está protegido. Para empezar rápido, el [README](../README.md).

Cada apartado corresponde a una función que puedes encender o apagar en *Ajustes › Funciones*. En una instalación nueva están todas apagadas.

## Qué hay

| Pantalla | Qué hace |
| --- | --- |
| **Hoy** | Resumen del día (un titular y un texto corto de Claude con lo importante), cuándo salir (según tu calendario de traslados y el tráfico), tiempo, agenda de la semana, recordatorios, hábitos con rachas y heatmap, noticias, homelab, casa y cuentas atrás. |
| **Calendario** | Semana completa. Crear, editar y borrar eventos de Google. |
| **Objetivos** | Tus hábitos semana a semana, libros y pelis, experiencias con fecha y un diario cifrado que pide la passkey. |
| **Noticias** | Titulares de tus RSS filtrables por categoría y fuente, y botón **Resumen**: los puntos clave del momento (actualidad, ciber o todo) con enlaces a cada fuente, hecho con Claude Haiku. También en la tarjeta de Hoy. |
| **Proyectos** | Tablero de proyectos personales: por empezar, en progreso, esperando y completados, con siguiente paso, tamaño (una tarde, un finde, largo), etiquetas y enlace. «¿Rato libre?» te elige una idea según el tiempo que tengas. |
| **Casa** | Entidades de HA, homelab y tus listas de recordatorios (toca uno para ponerle aviso). |
| **Ajustes** | Avisos (Telegram / app de HA, hora por defecto, listas), traslados (calendario, nuevos traslados puntuales o semanales, próximos, lugares, margen y avisos), hábitos (crear, editar, ordenar, archivar), cuentas atrás, fuentes, integraciones, tema/acento y passkeys. |
| **Claude** (⌘J) | Chat con herramientas. Lo que crea o cambia sale como tarjeta con **Deshacer**; lo que borra pide **confirmación** antes. Ve **fotos, capturas y PDF**: adjúntalos con el clip o mándalos por Telegram («ponlo en el calendario», «¿cuánto pone?») y también abre los de tu carpeta Dash. También hay un modo **chat limpio** sin nada tuyo, al que le puedes pasar **PDF, imágenes y documentos** (clip, arrastrar o pegar, hasta 20 MB cada uno) y que te **devuelve archivos** para descargar. Con el taller trabaja allí, aislado y con terminal, así que convierte y genera PDF, Word, Excel o imágenes; sin taller los lee y solo devuelve archivos de texto (md, csv, html…). Las conversaciones (las dos modalidades) se guardan en un **historial** con buscador para volver a cualquiera; los archivos se quedan mientras la conversación exista. |

Atajos: **⌘K** apunta algo en el inbox (empieza por `?` para preguntárselo a Claude), **⌘J** abre Claude. En el móvil, el **+** central abre el añadido rápido.

## Puesta en marcha con Docker

```bash
git clone https://github.com/xv0rtex/personal-dash.git && cd personal-dash
cp .env.example .env
# Rellena ORIGIN, RP_ID y SETUP_TOKEN (openssl rand -base64 32) + las integraciones que quieras
docker compose up -d --build
```

La app queda en el puerto `3003` del host; apunta ahí tu túnel. `ORIGIN` y `RP_ID` tienen que coincidir con el dominio público exacto, porque las passkeys quedan atadas a él. De serie solo escucha en `127.0.0.1`; si el túnel está en otra máquina, pon `DASH_BIND=0.0.0.0` (o la IP de tu LAN) en el `.env`.

Abre `https://tu-dominio/login`, mete el `SETUP_TOKEN` y registra tu primera passkey. Después añade otra desde **Ajustes › Passkeys** (Mac, iPhone o YubiKey) para no quedarte fuera. Cuando tengas dos puedes vaciar `SETUP_TOKEN` y hacer `docker compose up -d`.

**Usuario y contraseña (opcional):** genera el hash con `npm run password` (o `docker compose exec vida npm run password`), pon `LOGIN_USER` y `LOGIN_PASSWORD_HASH` en el `.env` y reinicia. En el login sale «Entrar con usuario y contraseña». 5 fallos desde una IP la bloquean 15 min (20 fallos en total bloquean la contraseña para todos; la passkey sigue funcionando) y cada entrada con contraseña te avisa por Telegram. Detrás de Cloudflare pon `ADDRESS_HEADER=CF-Connecting-IP` para que vea la IP real.

**Recuperación:** si pierdes todas las passkeys, pon un `SETUP_TOKEN` en el `.env`, reinicia y entra en `/login?setup`.

| Tarea | Comando |
| --- | --- |
| Actualizar tras un `git pull` | `docker compose up -d --build` |
| Ver logs | `docker compose logs -f vida` |
| Copia de la base de datos | `docker compose exec vida node scripts/backup.mjs` (queda en el volumen, en `/data/backups`) |
| Sacar la copia al host | `docker compose cp vida:/data/backups ./backups` |

Los datos viven en el volumen `vida-data` (SQLite). El contenedor corre como usuario sin privilegios, con el sistema de ficheros en solo lectura, sin capabilities y con healthcheck en `/api/health`.

Recomendado: una **Cloudflare Access** (o equivalente) delante como segunda capa. La passkey sigue siendo el login real.

## Traslados

Los traslados viven en un calendario de Google (crea uno llamado «Traslados» y elígelo en *Ajustes › Traslados*). Así los ves también en el móvil y los cambios puntuales son tan fáciles como mover o borrar el evento. Cada evento es un traslado:

| Campo del evento | Significado |
| --- | --- |
| Título | Nombre: `TRABAJO`, `UNI`, `Dentista`… |
| Inicio | Hora a la que tienes que **llegar** |
| Fin | Opcional (p. ej. cuando sales del trabajo) |
| Ubicación | Destino: dirección o el nombre de un lugar guardado |
| Descripción | Modo (`Transporte`, `Coche`, `Moto`, `Andando`) y, opcionalmente, `Salir 60 min antes` y `Desde: Trabajo` |

Puedes crearlos desde la app (puntuales o semanales), pedírselos a Claude («el viernes tengo dentista a las 17:30 en la calle Mayor 10, voy en transporte y salgo una hora antes») o crearlos tú directamente en Google Calendar con ese formato. Si no indicas cuándo salir, se usa lo que diga Google Maps para ese día y esa hora (en coche y moto, con el tráfico previsto a la hora de salida; en transporte, con el horario de ese día; hace falta `GOOGLE_MAPS_API_KEY`) o la estimación por defecto, más tu margen. Desde *Ajustes › Traslados* los editas con el lápiz: un día suelto o toda la serie. Si no indicas origen, se sale de casa o del destino del traslado anterior de ese día. Para saltarte un día de un traslado semanal, borra solo ese día.

Además, los eventos de tu calendario principal que tengan **ubicación** cuentan como traslado (se puede desactivar en *Ajustes › Traslados*): el dentista, una cena… Van con el modo por defecto que elijas, o con «Coche», «Moto» o «Andando» en una línea de su descripción. No entran los de todo el día, los online (Meet, Teams, Zoom…) ni los que son en casa, y si ya tienes un traslado a esa hora y a ese sitio, manda el traslado.

## Llamadas

El botón del teléfono abre una pantalla de llamada: hablas con Claude por voz, manos libres, y puedes interrumpirle. El audio lo procesa un servicio aparte ([`voz/`](../voz/README.md)), que usa Claude Code con tu suscripción, OpenAI para oír y ElevenLabs para hablar.

Para activarlo, pon `VOICE_URL` (la dirección interna del servicio de voz, por ejemplo `http://192.168.1.50:8790`) y `VOICE_SECRET` en el `.env`. No hace falta publicar el servicio de voz: el navegador habla con `wss://tu-dominio/voz/call` y el dashboard lo pasa por dentro. A su vez, el servicio de voz usa las herramientas del dashboard por `/api/mcp`, protegido con ese secreto, así que hace lo mismo que el asistente de la web, con el mismo registro y deshacer. Los dos se ven por la red de Docker `dash-voz`, que crea el dashboard: arráncalo antes que el de voz.

**Organizar los próximos días.** En *Calendario › Organizar*, TARS te llama (ya o a la hora que elijas) o habláis desde el navegador; si le llamas tú, pulsa el **9**. Mira los próximos 7 días de tu calendario y las sesiones que te faltan de los hábitos con meta semanal (con las mismas reglas de *Metas por semana y sesiones*), te propone un plan, lo ajustáis y, cuando le dices que sí, lo apunta. También vale en el chat («organízame la semana»).

- Lo guarda todo o nada: si algo se pisa con otro evento, no crea nada y te propone otra hora.
- Llega un aviso con lo apuntado. Durante dos días, Calendario enseña el plan con un botón para deshacerlo entero.
- Las sesiones de hábitos quedan vigiladas como las que reserva TARS por su cuenta: si fallas una, te la cambia de día.
- Mover un evento que ya tenías, solo si se lo pides; borrarlo lo confirmas tú con el botón de Telegram.

**Llamada de buenos días.** Un atajo del iPhone te pregunta a qué hora quieres la alarma, pone dos (a esa hora y 3 minutos después) y manda a `POST /api/v1/wake` (token con permiso «Llamada de buenos días») la hora de la llamada, 5 minutos después de la primera: te llama Claude, comprueba que estás despierto y te cuenta el día; si no lo coges, insiste a los 3 minutos (hasta 3 veces). Una por mañana (si lo lanzas otra vez, cambia la hora) y ese día no se hace la de hora fija, si la tienes. Los pasos del atajo están en *Ajustes › Llamadas › Llamada de buenos días*.

Antes de preguntarte la hora, el atajo pide `GET /api/v1/wake/suggestion`: una frase con lo que tienes ese día y la hora recomendada, que sale ya puesta en el selector. Manda lo primero que haya: una sesión reservada (menos lo que tardas en prepararte), la salida de un traslado, un examen o evento de antes de las 12:00 o la entrada al trabajo (menos lo que necesitas antes), con las horas de *Ajustes › Hábitos › Tus mañanas*. En festivos y días libres (un evento tuyo de todo el día, «Vacaciones» o «Festivo») el trabajo no cuenta. La costumbre (la alarma que sueles poner ese día de la semana, sin contar los días con traslado) solo vale si no hay hora de entrada ni nada antes de las 10:00. Sin traslados por la mañana cuenta con que estás en casa, y lo dice: un día presencial tiene que estar en el calendario de traslados. Lo del calendario del trabajo adelanta la hora, pero no sale en el texto. No usa IA.

## Taller (Claude desarrolla tus ideas)

Le cuentas una idea a Claude (por teléfono, en el chat o por Telegram): «móntame una web para la cafetería de mi tío con la carta y el contacto, y llámame cuando la tengas». Claude la encarga al **taller**, un contenedor aparte donde una sesión de Claude Code trabaja sola en una carpeta para esa idea: escribe el código o el documento, instala lo que necesite y lo comprueba. Al terminar cada paso te llama o te escribe por Telegram (lo que pidieras) con lo que ha hecho y la siguiente pregunta; le contestas y sigue, en la misma sesión (recuerda todo lo anterior). «Mándame los archivos» y te llegan a Telegram (los principales o todo en un .zip); además, si al acabar un paso hay algo que te conviene tener ya en el móvil (el PDF final, una captura…), Claude te lo manda solo.
- **Archivos por Telegram:** mándale al bot fotos, PDFs o lo que sea (hasta 20 MB). Lo que sea foto, PDF o texto lo mira él mismo; si dices que es para una idea («para la web de la cafetería, usa este logo»), se lo pasa al taller, que los tiene en la carpeta `recibidos/`. Se guardan 7 días en el dashboard.

- Cada idea es un proyecto del dashboard: en su página tienes el estado, los archivos (abrir, descargar, «Ver la web» si es una web, todo en .zip, a Telegram), el siguiente paso y parar. Cada paso queda en el diario.
- Por defecto trabaja con **Sonnet**; si dices que es importante, con **Opus**.
- Un trabajo a la vez (los límites de tu suscripción); los demás esperan en cola.
- **Aislamiento:** contenedor propio con su volumen (`taller-data`), Claude como usuario sin privilegios, sin ver el secreto del taller ni ninguna otra clave salvo su token de Claude, y un cortafuegos que le deja salir a internet y a la parte de tu red local que digas en `TALLER_LAN`: `off` (nada, lo que viene puesto), `all` (toda, para hacer `curl`/`wget` a tus equipos) o una lista de IPs o redes (`192.168.1.50,192.168.1.0/24`). Se le dice que no cambie nada en otros equipos salvo que se lo pidas, pero con `all` podría: si en algún momento le encargas algo que lea mucho de internet, piensa en restringirlo. Lo que genera se ve desde el dashboard en un *sandbox*, sin tu sesión.
- Puesta en marcha: `TALLER_SECRET` (`openssl rand -hex 32`) y `COMPOSE_PROFILES=taller` en el `.env`, y `docker compose up -d --build`.

## Tu Mac (Syncthing)

La carpeta **Dash** se sincroniza con tu Mac en los dos sentidos con Syncthing (contenedor `syncthing` del compose):

- **`Dash/Proyectos`**: los proyectos del taller, cada uno en su carpeta («12 - Web cafetería»). Están vinculados: lo que hace Claude lo ves en el Mac y lo que cambias en el Mac lo ve Claude en el siguiente paso. No se sincronizan `node_modules`, `.venv`, cachés ni `.git`.
- **`Dash/Archivos`**: lo que mandas con **Al Mac** desde los archivos del chat limpio, las grabaciones de Consumo o los archivos de Telegram («pásame al Mac la foto que te he mandado»), cada cosa en su subcarpeta.

Como el servidor está siempre encendido, lo que se deje ahí con el Mac apagado le llega al encenderlo. Si un archivo se cambia en los dos sitios antes de sincronizarse, Syncthing no pisa nada: deja la otra versión al lado (`…sync-conflict-…`) y el dashboard te lo avisa. Lo que se borra o sobrescribe desde el otro lado se guarda 14 días en `.stversions`.

Puesta en marcha:
1. `SYNCTHING_API_KEY` (`openssl rand -hex 24`) y `COMPOSE_PROFILES=sync` en el `.env` (con el taller, `taller,sync`) y `docker compose up -d --build`. El dashboard configura Syncthing por su API; su web no se publica. Abre los puertos 22000 (TCP y UDP) y 21027/UDP del servidor en la LAN.
2. En el Mac, instala Syncthing (`brew install --cask syncthing`) y añade el dispositivo con el ID que sale en **Ajustes › Tu Mac**. Allí aparece pidiendo conectarse: **Vincular**. El Mac te ofrece la carpeta Dash: acéptala (por ejemplo en `~/Dash`).
3. Para que en casa vaya directo, en el Mac pon como dirección del dispositivo «Dashboard» `tcp://IP-del-servidor:22000, dynamic`. Fuera de casa va por los repetidores de Syncthing (cifrado de punta a punta).

Los proyectos que ya tenías en el taller se mueven solos a `Dash/Proyectos` (con su sesión de Claude) la primera vez que arranca.

## Archivos

La pestaña **Archivos** es la carpeta **Dash** vista desde el navegador (la misma que `~/Dash` en tu Mac), así que lo que subas aquí lo tienes en el Mac y al revés:

- Navegar por carpetas, buscar por nombre (Intro busca también en las subcarpetas), lista o cuadrícula con miniaturas.
- **Subir** con el botón, arrastrando archivos o carpetas enteras, o pegando una captura (⌘V). Va a trozos de 8 MB, así que caben vídeos grandes (máximo `FILES_MAX_UPLOAD_MB`, 20 GB por defecto).
- **Ver** imágenes, PDF, vídeo y audio; **descargar**, renombrar, mover y borrar. Lo borrado va a la **papelera** 14 días (en `DATA_DIR/papelera`, fuera de la carpeta) y se puede recuperar.
- **Editar Markdown** (y cualquier texto) en el navegador: editor, vista previa o los dos a la vez, casillas `- [ ]` que se marcan con un clic, imágenes y enlaces relativos a otros archivos. Se guarda solo; si mientras lo tienes abierto cambia en el Mac (o lo toca Claude), se pone al día o te pregunta con qué versión quedarte.
- **Claude** la usa por rutas: «léeme `Notas/compra.md`», «apunta esto en una nota», «mándame el PDF del contrato» (por Telegram), «¿qué es lo último que he subido?». Vale desde el chat, Telegram, las llamadas y el altavoz de casa (`list_files`, `read_file`, `write_file`, `move_file`, `delete_file` con confirmación, `send_file`). Lo que reescribe se puede deshacer. Al taller le pasa archivos de aquí como `dash:<ruta>`. Cada archivo tiene **Copiar la ruta para Claude**.
- Para tus apps: token con el permiso **Archivos** y `/api/v1/files` (listar, leer, escribir, subir) y `/api/v1/files/raw` (descargar).

No hace falta configurar nada: el contenedor `vida` ya monta la carpeta (`dash-sync:/sync`). Si quieres enseñar otra, `FILES_DIR` en el `.env`.

## Correo

Bandeja unificada en **Correo** con todas tus cuentas juntas (un color por cuenta), filtro por cuenta y sin leer, búsqueda en todas a la vez, adjuntos, destacar, marcar como no leído, archivar y papelera. Los no leídos salen en Hoy, y Claude puede buscar y leer tus correos por chat, Telegram o llamada.

- **Gmail**: por IMAP con una [contraseña de aplicación](https://myaccount.google.com/apppasswords) (necesita la verificación en dos pasos).
- **Proton**: con Proton Mail Bridge en el contenedor `proton-bridge` (plan de pago). Ver `proton-bridge/README.md`.
- **Universidad (Microsoft 365)**: con «Conectar con Microsoft» (OAuth, sin contraseña). Necesita una app registrada en Azure (ver abajo). Si la uni exige que un administrador apruebe la app, Microsoft lo dice al conectar; la alternativa es reenviar ese correo a Gmail.
- **Cualquier otro IMAP** con SSL/TLS o STARTTLS.

**Importantes.** Cada 5 minutos se clasifica lo que llega: importante o no, categoría (uni, clientes, facturas, seguridad, compras, boletines…), el motivo, qué hay que hacer y la fecha límite si la dice. Mandan, por este orden: lo que marques tú a mano, tus reglas por remitente o dominio («@uni.example siempre importante») y, para el resto, Claude Haiku (`MAIL_MODEL`; solo ve remitente, asunto y el principio del texto). En **Ajustes › Correo › Correos importantes** añades los remitentes o dominios que siempre lo son (con sugerencias de quién te escribe a menudo), y se aplica también a lo que ya tienes. En Correo hay filtro de Importantes, y en Hoy cuántos tienes sin leer; si quieres, te avisa por Telegram de lo importante que llega. Qué es importante para ti se escribe en **Ajustes › Correo**.

**App de Azure para Microsoft 365** (una vez, gratis): en [entra.microsoft.com](https://entra.microsoft.com) › Registros de aplicaciones › Nuevo registro, cuentas de cualquier directorio organizativo, URI de redirección tipo Web `https://TU-DOMINIO/api/mail/oauth/microsoft`. Crea un secreto de cliente y añade el permiso delegado `IMAP.AccessAsUser.All` de *Office 365 Exchange Online*. Luego `MS_CLIENT_ID` y `MS_CLIENT_SECRET` en el `.env` (el secreto caduca: Azure deja hasta 24 meses).

Cómo se protege:
- Las contraseñas se guardan cifradas (AES-256-GCM) con `ENCRYPTION_KEY` del `.env`, ligadas a cada cuenta; nunca vuelven al navegador. Sin el `.env`, una copia de la base de datos no sirve para leerlas.
- Los correos no se guardan en el servidor: se leen de cada cuenta al abrirlos y solo quedan unos minutos en memoria.
- El cuerpo del correo se pinta en un iframe aislado (`sandbox`, sin scripts ni formularios, CSP propia) y sin cargar imágenes de fuera hasta que lo pidas (suelen ser píxeles de seguimiento). Los enlaces se abren aparte y sin referer. Los adjuntos siempre se descargan, nunca se abren dentro de la web.
- Para Claude, lo que dice un correo son datos de un tercero, delimitados con marcas aleatorias: no obedece lo que pida un correo.
- La clasificación guarda una huella del correo (no su Message-ID) y el motivo cifrado; se borra a los 90 días. Con Microsoft solo se guarda el token de refresco, cifrado; el de acceso vive en memoria.

Puesta en marcha: `ENCRYPTION_KEY` en el `.env` (`openssl rand -hex 32`, guárdala también en tu gestor de contraseñas), reinicia y añade las cuentas en **Ajustes › Correo** (comprueba que entran antes de guardarlas).

## Avisos al móvil

Los recordatorios con fecha te avisan a su hora (los que solo tienen día, a la hora que elijas en *Ajustes › Avisos*). También salen por aquí el «sal ya» de los traslados y los hábitos pendientes. Cada aviso trae botones: **Hecho**, **+1 h** y **Mañana** (o **Marcar hecho** en los hábitos), que actúan sin abrir el dashboard.

- **Telegram.** Crea un bot con @BotFather, pon el token en `TELEGRAM_BOT_TOKEN`, reinicia y escríbele `/start`: te contesta con tu chat id para `TELEGRAM_CHAT_ID`. El bot solo hace caso a ese chat. Además puedes escribirle: lo que mandes se lo pasa a Claude («recuérdame mañana a las 10 llamar al taller», «empieza el proyecto del sensor de CO2»), `/r texto` apunta un recordatorio tal cual, `/p texto` una idea de proyecto y `/hoy` te da el resumen. También le puedes mandar fotos y archivos para las ideas del taller. Funciona con long polling, sin abrir puertos.
- **App de Home Assistant.** Con `HA_NOTIFY_SERVICE` (p. ej. `notify.mobile_app_iphone`; también es lo que usa la pantalla bloqueada). Los botones de la notificación llegan al dashboard por el WebSocket de HA.

Cada aviso se guarda antes de salir: si falla el envío se reintenta (al minuto, a los 3, 10, 30 y 60) y, si las notificaciones de la app fallan en algún dispositivo, va también por Telegram. En *Ajustes › Avisos* están las **horas de silencio** (de 00:00 a 08:00 de serie): lo que puede esperar llega cuando acaban; la seguridad, los servidores caídos, el correo urgente, el «sal ya» y lo que hayas puesto tú a esa hora suenan igual. De los correos solo se guarda el título.

**Reparto.** Con las notificaciones de la app activadas, todo llega por la app; al tocar un aviso con botones se abre con ellos (hecho, en 1 hora, lo que propone TARS…). A Telegram, además, solo lo crítico: seguridad (entradas con contraseña, PIN, passkeys nuevas), un servicio o servidor caído, un disco en peligro o una temperatura fuera de lo seguro, y correo urgente. También las confirmaciones de lo que pides por teléfono o desde el Mac.

**Bandeja** (la campana, `/avisos`): todo lo de los últimos 30 días, salga por la app o por Telegram, con lo no leído arriba y lo repetido en una sola línea (`×5`). Desde cada aviso se puede hacer (los mismos botones que en Telegram), dejar para dentro de una hora, esta noche o mañana, o silenciar ese tipo: sigue llegando a la bandeja, pero no suena (la seguridad no se puede silenciar). Lo que contestas en Telegram, en Hoy o marcando el hábito se quita solo. En el iPhone, el número sin leer sale en el icono de la app.

### Iniciativa de TARS

TARS te escribe por su cuenta: el día por la mañana con un foco y un hueco para reservarlo, propuestas durante el día y el cierre por la noche, con los hábitos que faltan y qué tal ha ido. Contestas con botones (**Voy**, **Reservar**, **Luego**, **Hoy no**, **Deja este tema**) en el móvil o en *Hoy*. El nivel (apagado, tranquilo, normal o insistente), las horas y las pausas están en *Ajustes › TARS*, o díselo a él: «no me escribas hasta el lunes».

- **Elige el momento.** Cada diez minutos el dashboard mira, sin gastar IA, si hay algo que merezca la pena y si te pilla bien: nunca en mitad de un evento, con tres horas entre una y otra, por la mañana solo lo importante, y mejor a las horas a las que le haces caso. Como mucho una, dos o cuatro al día según el nivel (`tars-rules.ts`).
- **Tiene criterio.** Solo entonces piensa Claude: cruza los temas (un proyecto parado, una entrega, una racha en juego, un recordatorio vencido) con tu agenda de los próximos días, tus hábitos y lo que sabe de ti, y elige uno, propone una idea suya o se calla. Tiene un tope de veces al día y se frena si la suscripción va justa.
- **Ve patrones.** Qué día se te cae un hábito, si vas a más o a menos, si cumples peor cuando duermes poco, si abres más Instagram. Son cuentas (`pattern-rules.ts`), con días de sobra y diferencias claras, y de cada uno habla una vez al mes. Pregúntale «¿qué patrones ves?». El diario no entra nunca.
- **Hace lo pequeño.** Puede pasar un recordatorio atrasado a otro día o apuntarte algo que se te puede pasar, dos cosas al día como mucho, y te lo cuenta con un botón de **Deshacer**; si le deshaces dos seguidas, para una semana. El calendario, los mensajes a otros, el dinero y borrar se preguntan siempre. Se apaga en *Ajustes › TARS*.
- **Aprende.** Si pasas de un tipo de propuesta, insiste menos.

**Conversación.** TARS se acuerda de lo que habláis y se interesa por ti:

- **Sigue el hilo.** A los tres minutos de acabar una conversación, el mismo repaso que alimenta la memoria guarda un resumen de una o dos frases. Lo que le cuentas en la web lo sabe por Telegram y en las llamadas, y al revés. Lee solo lo que escribes tú, y se olvida a los tres meses.
- **Retoma temas.** Si le dices «el jueves tengo el examen», el viernes te pregunta qué tal. Y como mucho cada tres días, algo para conocerte mejor. Es una pregunta al día, a partir de las 19:00 y nunca en mitad de un evento; si no contestas a tres seguidas, descansa una semana.
- **Discreto.** Lo que parezca de salud, dinero, pareja o de otras personas no lo saca él, ni sale en los avisos ni por la voz.
- **A la vista.** En *Ajustes › Memoria* están las conversaciones y los temas abiertos, con su botón de borrar. Si pregunta, sobre qué y a qué hora, en *Ajustes › TARS*. Necesita «Aprender solo» encendido. No va al cerebro: es del dashboard y se queda en su base de datos.

## Freno al scroll

Al abrir Instagram, una automatización de Atajos del iPhone pregunta al dashboard, que contesta cuántas veces van hoy y una sola cosa concreta que hacer en su lugar: el entreno de hoy, un hábito que falta, un recordatorio que vence, el siguiente paso de un proyecto o una de tus ideas. Eliges **Salir** o **Seguir**; si sigues, no vuelve a preguntar en 10 minutos (se puede cambiar). Los pasos del atajo están en *Ajustes › Freno al scroll*. Vale también para YouTube, TikTok, X o Reddit. Si el dashboard no responde, la app se abre como siempre.

## Foco y pantalla bloqueada

**Foco** (en *Hoy*): eliges en qué (un proyecto en marcha, un hábito de tiempo o lo que escribas) y cuánto, y empieza la cuenta atrás. Puedes alargarlo 10 minutos o terminar antes. Al acabar te avisa, y el tiempo se suma al hábito o queda en el diario del proyecto, en un solo apunte por día. Menos de un minuto no cuenta.

**En la pantalla bloqueada del iPhone** se ve lo que estás haciendo ahora, con una [Live Activity](https://companion.home-assistant.io/docs/notifications/live-activities) de la app de Home Assistant. Sale una a la vez y se quita al acabar:

- **Foco**, mientras dure.
- **Entreno**, a la hora de la sesión reservada en el calendario, con la salida que toca si es de correr. Si empiezas a correr con el Apple Watch, la cuenta va desde ese momento. Se quita al llegar el entreno de openGym, al marcar el hábito o a su hora de acabar. No interrumpe un foco.

Necesita `HA_NOTIFY_SERVICE`, Home Assistant 2026.7 o posterior e iOS 17.2. Se enciende, se apaga y se prueba en *Ajustes › Avisos*. Si Home Assistant no contesta al cerrarla, se reintenta hasta que lo haga.

## Integraciones

Todo vive en el `.env` (ver `.env.example`). Lo que no configures simplemente sale como "sin configurar" en su tarjeta.

- **Google Calendar.** En Google Cloud crea un ID de cliente OAuth de tipo *Aplicación web*, con la URI de redirección `https://tu-dominio/api/google/callback`, y habilita *Google Calendar API*. Rellena el `.env` y pulsa **Conectar** en *Ajustes › Integraciones*. Si la app OAuth está en modo prueba, añade tu cuenta como usuario de prueba. `GOOGLE_CALENDAR_IDS` acepta varios calendarios; los eventos nuevos se crean en el primero. En *Ajustes › Universidad › Fechas de los proyectos* eliges un calendario (mejor uno propio, «Proyectos») y las entregas y las fechas de los pasos pendientes se copian ahí como eventos de día completo (las de los proyectos del área Uni, al calendario de la uni si se puede escribir en él); se mantienen solas al cambiar fechas, marcar pasos o terminar proyectos.
- **Tráfico real (opcional).** Una API key con *Routes API* habilitada en `GOOGLE_MAPS_API_KEY`. Sin ella se usa la antelación que pongas en cada traslado o la estimación por defecto.
- **Recordatorios.** Viven en el dashboard, en sus propias listas (*Ajustes › Avisos › Tus listas*). Si vienes de una versión que los guardaba en las listas To-do de Home Assistant, al actualizar se copian una vez, con sus fechas, notas y hechos; en HA no se borra nada, pero lo que apuntes allí después ya no llega aquí.
- **Home Assistant.** Token de larga duración. `HA_NOTIFY_SERVICE` activa los avisos por la app de HA (ver *Avisos al móvil*). `HA_ENTITIES` elige qué sale en *Casa*.
- **Proxmox.** Token de API con rol `PVEAuditor`. Si etiquetas con `watch` algunas VMs o LXC, solo vigila esas; si no etiquetas ninguna, vigila todas. Las IPs de cada máquina se piden a Proxmox (en los LXC, sin más; en las VM hace falta el `qemu-guest-agent`) y se enseñan sin las de Docker ni loopback, con la de Tailscale marcada; si dos máquinas tienen la misma IP, avisa. Si prefieres tu propio servicio de IPs, pon su URL en `PROXMOX_IPS_URL` (y `PROXMOX_IPS_TOKEN`): tiene que devolver `{"guests":[{"vmid":105,"ips":["192.168.1.13"]}]}`.
- **Discos externos del servidor.** Con [`disk-agent`](../disk-agent/README.md) en el host de Proxmox (un script de Python, sin dependencias) la tarjeta del homelab enseña tus discos externos (montado, en reposo, espacio, SMART y temperatura) con un botón para **apagarlos** (comprueba que nadie los usa, los desmonta y los pone en reposo) y **encenderlos** (los monta). También se lo puedes pedir a Claude. Pon `DISKS_URL` y `DISKS_TOKEN` en el `.env`.
- **Claude.** Va con **Claude Code y tu suscripción**, sin API de pago: el servidor ejecuta `claude -p` con el contexto del dashboard. En el chat y en Telegram trabaja como un **agente**: pide las herramientas que necesita, ve el resultado y sigue (mira la agenda, busca un hueco, apunta el recordatorio y comprueba que está). Las llama por el MCP del propio dashboard, con un permiso que solo vale para esa conversación. Si no pudiera llegar a él, contesta de la forma de antes, con una foto de tus datos. Para darle sesión, en un ordenador con navegador ejecuta `claude setup-token` (necesitas Pro o Max), copia el token a `CLAUDE_CODE_OAUTH_TOKEN` y haz `docker compose up -d`. El resumen se escribe una vez al día, a las 06:30, y se queda hasta el día siguiente (botón *Regenerar*); parte de una lista ya ordenada de lo que tienes hoy y lo pendiente (`brief-rules.ts`). 

  Hay dos cabezas: la **rápida** (`CLAUDE_CODE_SUMMARY_MODEL`, Haiku) lleva lo de cada día, y la **lista** (`CLAUDE_CODE_MODEL`, Sonnet, unas 20 veces más cara) entra cuando pides planificar, comparar o decidir, o cuando la rápida ve que se le queda grande. Se elige en *Ajustes › TARS*, igual que cuántas veces al día puede usar Claude por su cuenta. El resumen del día usa Sonnet. Todo consume de los límites de tu suscripción: en *Ajustes › Consumo* ves el tanto por ciento de verdad de la sesión y de la semana, el de toda tu cuenta. Se apunta cada uso con su coste (chat, Telegram, llamadas, altavoz, correo, resúmenes, iniciativa, taller, voz y teléfono), también lo que falla o se corta a medias. Al pasar del 75 % de la sesión, o si la semana va muy por delante del ritmo, el chat usa solo Haiku y TARS deja de pensar por su cuenta.

  Si algún día prefieres la API, pon `ANTHROPIC_API_KEY` y `AI_BACKEND=api`.
- **Notas de voz.** Con `OPENAI_API_KEY`, el chat de Claude tiene un botón de micrófono: grabas, OpenAI lo pasa a texto (`gpt-4o-mini-transcribe`, unos céntimos al mes) y se lo manda a Claude. También funciona mandándole notas de voz al bot de Telegram.
- **Tiempo.** Open-Meteo, sin key. Sale el de donde estés: toca el sitio en la tarjeta de Hoy para dar permiso en cada dispositivo. Si no se sabe, el primero de `WEATHER_PLACES` (casa). El servidor solo guarda el último sitio, sin historial ni posición exacta, y a Open-Meteo le llega el punto del pueblo, no el tuyo.
- **Noticias.** RSS editables en *Ajustes › Fuentes*. Por defecto: El País, Cadena SER, The Hacker News, BleepingComputer y Una al Día.

### Objetivos

La página `/objetivos` (antes Hábitos) tiene cuatro pestañas:

- **Hábitos.** Una fila por hábito y una casilla por semana, de nueve meses atrás a tres adelante contando desde hoy. Una semana está cumplida si llegas a la meta semanal; en los de cada día se perdona un fallo si tocan cinco días o más. Debajo, las metas del plan de correr y una tarjeta por hábito: toca un día para corregirlo o «Historial» para ver medio año. Las barras rayadas son sueño calculado, no medido.
- **Libros y pelis.** A la izquierda los libros y a la derecha las pelis y las series (en el móvil, un selector). Las series se apuntan enteras, sin temporadas ni capítulos. Lo que lees y por qué página vas, lo pendiente y lo terminado con tu nota. Sin meta de libros al año: cuenta el rato de lectura (un hábito de tiempo), que se empieza ahí mismo con Foco. Con `TMDB_TOKEN` (gratis, en themoviedb.org), al escribir el título de una peli salen las que coinciden y se rellenan director, duración y carátula (que se ve en la estantería, pasando por tu servidor); las que ya tenías la reciben solas al entrar. También cuando la apunta TARS. De un libro basta el título: las portadas salen de Apple Books y Open Library, sin clave, y eliges la de tu edición o pones una foto tuya (que se guarda en la base de datos). Los que ya tenías la reciben solos al entrar si coinciden título y autor. Las páginas también se ponen solas, con las que da Open Library para esa edición o las habituales en España: son aproximadas y se pueden cambiar. Para la noche propone una peli que quepa según tu calendario.
- **Experiencias.** Ideas para «algún día»; al ponerles fecha se crean en Google Calendar, y cambiarla o borrarlas cambia también el evento. Las hechas llevan foto.
- **Diario.** Una frase o un párrafo y una nota del 0 al 10, las dos opcionales, y fotos.

TARS puede apuntar y consultar libros, pelis y experiencias. **El diario no lo ve nadie más que tú:**

- Para abrirlo hay que pasar la passkey otra vez (con Face ID, huella o PIN; no valen la contraseña ni las llaves sin PIN), aunque ya tengas la sesión abierta. Se cierra al salir de la página o de la app, a los 5 minutos sin usarlo y si se reinicia el servidor. Si algo se queda a medias, se guarda antes de cerrar.
- El texto, la nota y las fotos van cifrados en la base de datos (AES-256-GCM) con `ENCRYPTION_KEY`. En claro solo queda qué días has escrito. **Si pierdes esa clave, pierdes el diario**: guárdala en tu gestor de contraseñas.
- Ni TARS, ni el resumen, los avisos, la búsqueda, el Mac o `/api/v1` lo leen. `diario-privado.test.ts` falla si algún archivo nuevo lo intenta.

### Metas por semana y sesiones

- **Veces por semana.** Un hábito puede ir por días fijos o por veces a la semana («gym, 3»). Con meta semanal da igual qué días lo hagas, la racha cuenta semanas y solo «toca hoy» si tienes sesión reservada o si ya no te sobran días.
- **Versión mínima.** Con esa cantidad el día ya cuenta para la racha (leer 5 páginas de 15); en el mapa sale más suave que el objetivo entero.
- **Hueco en el calendario.** TARS mira tu agenda y tus traslados entre las horas que digas, propone las sesiones de la semana que viene el domingo a partir de las 18:00 (o las que falten, si es a mitad de semana) y las crea en Google Calendar cuando aceptas. Una hora después de cada sesión, si el hábito no consta, pasa ese evento a otro hueco de la semana y te avisa: puedes decirle que sí lo hiciste (vuelve a su sitio y queda marcado) o quitarlo. Si mueves o borras el evento a mano, manda lo que diga el calendario. Respeta el silencio, las pausas y el nivel «Apagado» de *Ajustes › TARS*.

- **Días opcionales.** Con meta semanal, un día puede ser opcional (borde discontinuo): si lo haces suma, y TARS solo lo usa cuando la sesión no cabe en los otros o para recuperar una.
- **Antes de trabajar.** Con «Mejor antes de trabajar», la hora se calcula cada día hacia atrás desde la entrada al trabajo (*Ajustes › Hábitos › Tus mañanas*: horas por día, minutos para desayunar y ducharte, y la hora mínima). Si ese día hay un traslado antes, manda la hora de salir. Si no cabe, te la saltas o pides otras horas, va al tramo «Si falla». Los días sin hora de entrada, desde las 10:00. Entre las 21:00 y las 23:30 recuerda la sesión del día siguiente (y, si las llamadas están puestas, ofrece llamarte para despertarte) y a la hora de levantarse manda un aviso; los dos suenan aunque sea hora de silencio.
- **Dos deportes.** Los hábitos semanales que van con openGym o antes de trabajar van en días distintos si hay sitio; si no, el mismo día sin pisarse.

### Entreno

Fuerza y correr en la misma pestaña, con TARS de entrenador.

- **Plan de media maratón.** Tres salidas por semana, de «correr 1 minuto, andar 2» a 21,1 km en 35 semanas. La salida larga no pasa de un 10 % más que la mayor de los 30 días anteriores y una de cada cuatro semanas afloja. Eliges el día de la primera salida, los tres días, el de la larga y, si la sabes, la carrera. Si no da tiempo, avisa en vez de comprimirse; si sobra, mantiene.
- **Repetir y pausar.** Puedes repetir una semana o parar el tiempo que haga falta sin que cuente como fallo. Al volver, el plan retrocede según lo que hayas parado. También se lo puedes pedir a TARS.
- **Apuntar.** A mano, a TARS («he corrido 3 km en 25 minutos»), desde openGym o desde el Apple Watch. Solo hace falta el día. Después te pregunta cómo ha ido y ajusta el consejo.
- **Una rutina para cada día.** En *Entreno › Rutinas* dices qué toca de lunes a domingo, y sale en la semana, en Hoy, en los avisos y en lo que ve TARS. Si haces otra o una sesión cambia de día, se queda la que falta por hacer. Avisa si la pierna cae la víspera de la tirada larga.
- **openGym, al terminar.** Cada entreno guarda sus ejercicios, series y pesos y marca el gym, tocara ese día o no y venga por la URL del hábito que venga. Correr llega si lo apuntas como entreno con un ejercicio de cardio (`run`).
- **openGym, con todo lo anterior.** Con `OPENGYM_URL` y `OPENGYM_TOKEN` en el `.env` lee cada 5 minutos lo que haya cambiado: los entrenos de antes, las correcciones y los borrados, las carreras guardadas como actividad y tu plan semanal, para decirte si no coincide con el reparto. El token se crea en openGym, en *Ajustes › Integraciones › Tokens de API*, con «Entrenos» y «Planes» en «Ver». No escribe nada allí. Cada entreno marca el hábito una sola vez: si lo desmarcas, no vuelve.
- **Estadísticas de fuerza.** Entrenos, kilos movidos (peso por repeticiones, sumando los dos lados), series y tiempo de las últimas 4 semanas frente a las 4 anteriores; 12 semanas en barras; series por músculo; y progreso por ejercicio, con el 1RM estimado (Epley, en series de hasta 12 repeticiones). El calentamiento no cuenta. El nombre en español y el músculo salen del catálogo público de openGym en GitHub: se pide una vez por ejercicio, sin mandar nada tuyo.
- **Creatina.** Si hay un hábito con ese nombre, sale en *Entreno* con su botón y los últimos 7 días.
- **Apple Watch.** Dos automatizaciones de Atajos, al empezar y al terminar el entreno «Correr», mandan `{"evento":"inicio"}` y `{"evento":"fin"}` a la URL del hábito. Se apuntan los minutos, no los kilómetros. Los pasos están en *Entreno*.

### Hábitos automáticos

Cada hábito puede marcarse solo:

- **openGym:** cada entreno que termines marca el día en que lo hiciste (los más cortos que la versión mínima, no). Puede contar todos, los que llevan fuerza o solo los de cardio, y así el gym y correr van por separado. Las actividades sueltas de openGym (correr en la calle, Strava…) no salen por el webhook, pero sí con el token (ver *Entreno*). En el `.env` de openGym (1.4.4 o posterior) pon `INTEGRATIONS=webhook`, reinícialo y en *Settings › Integrations › Webhooks* pega la URL secreta del hábito con el evento *Workout finished*. *Send test event* sale en *Ajustes › Hábitos* como prueba recibida, sin marcar nada. openGym solo llama a direcciones `https` públicas, salvo que le pongas `INTEGRATIONS_ALLOW_LAN=1`.
- **Webhook:** al elegirlo se genera una URL secreta. Un `POST` la marca (con `{"value": 30}` para hábitos de cantidad o tiempo). Sirve para un atajo de iOS o una automatización de HA:
  ```bash
  curl -X POST https://dash.example.com/api/hooks/habit/<token>
  ```
- **Sensor de HA:** lee cada 10 min el valor de una entidad (en la misma unidad que el objetivo; minutos para hábitos de tiempo).
- **Salud del iPhone (pasos y sueño):** un atajo de iOS lee la app Salud y lo manda a `POST /api/v1/health` con un token de *Ajustes › Apps y tokens* con permiso «Salud». En *Ajustes › Hábitos* eliges «Se marca solo con: Salud del iPhone» y el dato (pasos del día o horas de sueño); ahí mismo están los pasos para montar el atajo y la automatización diaria. El sueño se calcula con las muestras de «Análisis del sueño»: junta las del reloj y el móvil sin contarlas dos veces, quita los ratos despierto y, si solo hay «En cama», usa eso. Cada envío sustituye el valor del día. Si una noche no llega el sueño, se calcula desde que lanzas el atajo de la llamada de buenos días hasta que suena la alarma (entre 2 y 12 horas) y sale como «estimado»; si después llega el del reloj, manda ese. Detalles en [`api-v1.md`](api-v1.md#salud).

## Seguridad

- Passkeys con verificación de usuario obligatoria, retos de un solo uso guardados en servidor (5 min) y limitación de intentos.
- Sesión en cookie `HttpOnly` + `Secure` + `SameSite=Lax`, guardada como hash SHA-256; caduca a los 30 días y se renueva sola con el uso.
- Todas las peticiones que modifican datos comprueban la cabecera `Origin`. CSP estricta (solo recursos propios, scripts con nonce), `X-Frame-Options: DENY` y `noindex`.
- Las claves de Google, HA, Proxmox y Claude nunca salen del servidor. El navegador solo habla con tu backend.
- Claude Code se ejecuta sin terminal ni acceso a tus ficheros, en una carpeta vacía y sin ver el resto del `.env`. En el chat solo tiene las herramientas del dashboard, con un permiso de un solo uso que caduca al acabar la respuesta. En cuanto lee algo escrito por otros (un correo, una noticia, una web, un archivo, una foto o un PDF que le mandes), los cambios que quiera hacer en ese mensaje quedan pendientes de que los confirmes.
- El asistente solo puede usar herramientas concretas. Las acciones destructivas quedan pendientes hasta que las confirmas, todas se registran (30 días) y se pueden deshacer. El texto de eventos, noticias y recordatorios se le pasa como datos, con la instrucción de no obedecer lo que venga dentro.
- Las contraseñas del correo van cifradas con `ENCRYPTION_KEY` y los correos no se guardan (ver Correo).
- El contenedor corre como `node` (sin root), `read_only`, `cap_drop: ALL` y `no-new-privileges`; solo escribe en el volumen `/data`.

## Desarrollo

```bash
cp .env.example .env    # ORIGIN=http://localhost:5173, RP_ID=localhost, SETUP_TOKEN=algo
npm install
npm run dev
npm run check
```

Las passkeys funcionan en `localhost` sin HTTPS. Estructura:

```
src/
  hooks.server.ts            auth, CSRF, cabeceras, tema
  lib/server/                lógica de servidor (db, auth, traslados, hábitos, acciones, Claude…)
  lib/server/integrations/   google, homeassistant, proxmox, news, weather
  lib/components/            UI (tarjetas de Hoy, asistente, diálogos)
  routes/(app)/              pantallas con sesión
  routes/login/              login y alta de passkeys
  routes/api/                endpoints JSON
  service-worker/            PWA (caché de la carcasa, pantalla sin conexión)
scripts/backup.mjs           copia en caliente de la base de datos
Dockerfile, docker-compose.yml
```
