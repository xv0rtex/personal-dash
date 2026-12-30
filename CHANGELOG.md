# Registro de cambios

Cómo ha crecido el proyecto, de la primera versión a la publicación. El desarrollo empezó en un repositorio privado, así que aquí está contado por temas y no commit a commit.

## Diciembre de 2026

### 30 dic · Versión pública
- Todo lo personal pasa a ser configuración: nombre, lugares, calendarios y cuentas.
- Las funciones vienen apagadas en una instalación nueva y se eligen en la bienvenida.
- Demo con una persona inventada, publicada como web estática en GitHub Pages.
- Licencia AGPL-3.0 con autoría obligatoria, y crédito visible en la web.
- El servicio de voz se une al repositorio, en `voz/`.
- Auditoría de seguridad: el servidor web y el de voz aguantan conexiones malformadas, y se actualizan las dependencias con avisos.
- Las llamadas de teléfono piden siempre el PIN, también desde tu número.
- En las llamadas, el asistente sabe a qué hora dices cada frase, espera si te quedas a medias y pregunta cuando no te ha entendido.

### 30 dic · Portadas de libros
- Al apuntar un libro basta el título: salen las portadas de Apple Books y Open Library, sin clave, y se elige la edición o se pone una foto propia. Las páginas también se rellenan solas.
- Libros a un lado y pelis al otro, y ahora también se apuntan series.

### 28 – 29 dic · Objetivos y un asistente con criterio
- **Objetivos** sustituye a Hábitos: progreso por semanas, libros y pelis (con datos de TMDB), experiencias y viajes en un mapa.
- **Diario cifrado** que pide la passkey otra vez y que el asistente no puede leer.
- **Organizar los próximos días** en una llamada, que se apunta entera o no se apunta y se puede deshacer.
- El asistente trabaja con herramientas y ve el resultado de cada paso; entiende fotos, capturas y PDF.
- Encuentra patrones, elige el momento para escribir y hace solo lo pequeño, con botón de deshacer.
- **Despertador** con hora recomendada según el día siguiente.
- Entreno: rutina de cada día, estadísticas de fuerza e histórico de openGym.

### 22 – 24 dic · Iniciativa, avisos y entreno
- El asistente **toma la iniciativa**: el día por la mañana, una propuesta y el cierre por la noche.
- Se acuerda de las conversaciones y retoma los temas en la web, Telegram y las llamadas.
- Avisos fiables: se guardan antes de salir, se reintentan y respetan las horas de silencio. **Bandeja** con lo de los últimos 30 días.
- **Entreno**: plan de media maratón, fuerza y carreras desde el reloj.
- Metas por semana, versión mínima y sesiones que buscan hueco en el calendario.
- **Foco** y entreno en la pantalla bloqueada del iPhone.
- **Freno al scroll**: un atajo propone otra cosa al abrir Instagram.
- Los recordatorios viven en el dashboard. El tiempo es el del sitio donde estás.
- Desgaste de los discos, temperaturas y quién escribe más.

### 18 – 20 dic · Notificaciones
- **Web Push** en cada dispositivo, sin depender de Telegram.
- Fechas especiales y modo discreto en Regalos.

### 11 – 14 dic · Revisión de seguridad
- La búsqueda en internet va aparte y no ve tus datos; lo que venga de terceros se confirma.
- Token de Google cifrado, sesiones con tope y revocables, y nada se confirma por voz.
- Taller aislado de la red local de serie y con su propio token.
- El cerebro tiene un único lector, que nunca deja salir lo marcado como privado.
- Noticias como una portada de periódico.

### 2 – 9 dic · Cerebro, fases y regalos
- **Cerebro**: el vault de Obsidian como memoria común, con repaso nocturno.
- Proyectos por fases y acceso desde Claude en el ordenador (MCP).
- **Regalos**: ideas por persona, con foto y precio.
- Vigilancia de otros servidores Linux con un agente propio.

## Noviembre de 2026

- **Funciones** que se encienden y se apagan, bienvenida, **modo demo** e interfaz en **inglés**.
- **Correo**: bandeja unificada (Gmail, Proton, Microsoft 365 e IMAP) clasificada por prioridad.
- **Archivos**: una carpeta en el navegador con editor de Markdown, sincronizada con el ordenador.
- **Gastos**: resumen del mes, categorías, presupuestos y metas.
- Altavoz de casa, impresora de tickets y llamada de buenos días.
- Discos externos del servidor: verlos, apagarlos y encenderlos.
- Memoria que se actualiza sola y límites de uso de Claude a la vista.
- Repaso semanal, diagnóstico de cada servicio y búsqueda global.
- Calendario con vista de horario y subida de `.ics`.
- Llave de seguridad física para entrar.

## Octubre de 2026

- **Primera versión** (7 oct): agenda, traslados, hábitos, noticias, casa y Claude, con acceso por passkey.
- El asistente usa **Claude Code** con la suscripción en vez de la API de pago.
- **Llamadas** desde la web y por teléfono, en las que se le puede interrumpir. También llama él, da recados y hace gestiones en tu nombre.
- Transcripción mientras hablas, voz de respaldo y diagnóstico de cada llamada.
- **Proyectos** con pasos, diario, entregas y calendario propio.
- **Taller**: Claude Code desarrolla ideas en un contenedor aislado.
- Telegram con botones, notas de voz y archivos.
- API con tokens, datos de Salud del iPhone y consumo desglosado.
- Chat limpio, sin datos personales, con historial y archivos.
- Webs vigiladas con aviso si se caen.
