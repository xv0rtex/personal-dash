# voz — llamar a Claude

Servidor de voz para hablar con tu asistente como en una llamada: hablas, Claude contesta en voz alta y puede tocar tu calendario, recordatorios, hábitos, proyectos y casa a través del dashboard. Se puede llamar desde la web del dashboard o, con Twilio, desde un teléfono normal.

```
Navegador (pantalla de llamada del dashboard)
  │  micro → detección de voz → frases en PCM 16 kHz
  ▼
dashboard (wss://tu-dominio/voz/call, hace de puente)
  ▼
voz (este servicio, WebSocket, solo en tu red)
  ├─ OpenAI: voz → texto
  ├─ Claude Code: una sesión abierta durante toda la llamada (tu suscripción)
  │     └─ MCP del dashboard: las mismas herramientas que el asistente de la web
  └─ ElevenLabs: texto → voz, frase a frase en streaming (PCM 24 kHz)
  ▲
  └─ audio de vuelta al navegador
```

- **Manos libres**: detecta solo cuándo terminas de hablar.
- **Interrupciones**: si hablas mientras te contesta, se calla y te escucha.
- **Rápido**: Claude Code no arranca en cada frase. La primera frase de la respuesta empieza a sonar mientras Claude sigue escribiendo, y antes de usar una herramienta dice algo corto («Vale, lo miro»).
- **Seguro**:
  - No se expone a internet: solo se llega a través del dashboard.
  - La llamada solo se abre con un billete de un minuto firmado por el dashboard, que solo te da si has entrado con tu passkey.
  - Claude Code no tiene terminal ni ficheros, solo las herramientas del dashboard.
  - Lo que borra pide confirmación de palabra.
- **Colgar**: con el botón o diciéndole que cuelgue.

## Puesta en marcha

1. **Secreto compartido.** Genera uno con `openssl rand -hex 32` y ponlo en `VOICE_SECRET` en los dos `.env`: el de este servicio y el del dashboard.
2. **Este servicio:**
   ```bash
   git clone https://github.com/xv0rtex/personal-dash.git && cd personal-dash/voz
   cp .env.example .env   # rellénalo
   docker compose up -d --build
   ```
3. **Dashboard:** en su `.env`, pon la dirección **interna** de este servicio y el secreto, y haz `git pull && docker compose up -d --build`:
   ```
   VOICE_URL=http://192.168.1.50:8790
   VOICE_SECRET=el-mismo-secreto
   ```
   Aparece un botón de teléfono arriba, al lado de Claude.

**No hace falta publicarlo en internet.** El navegador se conecta al dashboard (`wss://tu-dominio/voz/call`, por el mismo túnel de siempre) y el dashboard lo pasa por dentro a `VOICE_URL`. Este servicio solo tiene que ser accesible desde el dashboard, y a su vez llega al dashboard por la red de Docker `dash-voz`. La crea el dashboard, así que arráncalo antes.

| Variable | Qué es |
| --- | --- |
| `VOICE_SECRET` | Secreto compartido con el dashboard (mín. 24 caracteres) |
| `ALLOWED_ORIGIN` | Origen exacto del dashboard, p. ej. `https://dash.example.com` |
| `DASH_MCP_URL` | MCP del dashboard. Con Docker lo pone `docker-compose.yml` (`http://vida:3000/api/mcp`) |
| `CLAUDE_CODE_OAUTH_TOKEN` | El mismo token de `claude setup-token` del dashboard |
| `CLAUDE_MODEL` | `haiku` (por defecto, más rápido) o `sonnet` (más listo, más lento) |
| `CLAUDE_AGENT_MODEL` | modelo de las llamadas en tu nombre a otros (por defecto `sonnet`) |
| `OPENAI_API_KEY` | Para pasar tu voz a texto |
| `ELEVENLABS_API_KEY` | Para la voz de Claude |
| `ELEVENLABS_VOICE_ID` | Opcional. Por defecto, Charlie (`IKne3meq5aSn9XLyUdCD`). La voz es fija: solo se cambia aquí |
| `TWILIO_*` | Opcional, para llamar por teléfono (ver abajo) |

**Por turnos (opcional, `VOICE_TURNS=on`, como claude-phone):** en vez de conversación normal, suena un pitido subiendo → hablas → al callarte 1,3 s (o pulsar **#**) suena un pitido bajando y contesta Claude, sin escucharte mientras habla (así el eco o el ruido de la calle no le cortan). Para cortarle, **\***. En la web, el círculo hace de # y de \* (o la barra espaciadora). Las llamadas en tu nombre a otros van sin pitidos. Por defecto (`VOICE_TURNS=off`) es una conversación normal en la que le interrumpes hablando. `TURN_END_SILENCE_MS` cambia el silencio que cierra tu frase.

Durante una llamada tuya puedes cambiar de modelo sin cortar la conversación: tecla **1** Haiku, **2** Sonnet, **3** Opus (en la web, con el selector bajo «Claude» o las mismas teclas). Siempre empieza con `CLAUDE_MODEL`.

**Tecla 9: organizar los próximos días.** Claude mira tu calendario, te propone qué días hacer gym y lo que te falte y, cuando le dices que sí, lo apunta todo de una vez. También puede llamarte él para eso, desde *Calendario › Organizar* en el dashboard, y en la web hay un botón. El guion y los datos los da el dashboard (`get_plan_days` y `save_plan`), así que hacen falta los dos al día.

Si el dashboard y este servicio están en la misma máquina, en `docker-compose.yml` puedes dejar el puerto solo para la LAN (`"192.168.1.50:8790:8790"`) o quitarlo y usar en el dashboard `VOICE_URL=http://voz:8790`, por la red que ya comparten. Si están en máquinas distintas, quita de ahí la red `dash` y `DASH_MCP_URL`, ponla en el `.env` con la IP del dashboard y arranca el dashboard con `DASH_BIND=0.0.0.0`.

## Teléfono (Twilio)

Llamas a un número de Twilio y te contesta Claude. **Siempre pide un PIN** con el teclado, también desde tu número, porque el número que muestra quien llama se puede falsificar. Hay 3 intentos por llamada y, tras 5 fallos en una hora, no se admite el PIN hasta que pase. Los fallos desde tu número se cuentan aparte, para que nadie te deje fuera, y cada fallo te llega como aviso. Sin `TWILIO_PIN` no puedes llamar tú, pero Claude a ti sí. Los avisos («Marca el PIN») también suenan con Charlie.

```
Tu móvil ──► Twilio ──► https://voz.tu-dominio/twilio/… (túnel de Cloudflare) ──► voz :8791
```

Es lo único que se publica en internet, y va en **otro puerto (8791)** que solo responde a `/twilio/…`; el 8790 sigue solo en tu red. Cada petición de Twilio se comprueba con su firma (`X-Twilio-Signature`) y el audio solo se acepta con un billete de un solo uso que va en la respuesta firmada.

1. **Twilio:** crea la cuenta y compra un número con voz (los españoles piden documentación). Apunta el *Account SID* y el *Auth Token* (consola › Account Info).
2. **Cloudflare:** en tu túnel, *Public Hostname* nuevo: `voz.example.com` → `http://IP-del-servidor:8791`.
3. **`.env` de voz:**
   ```
   TWILIO_PUBLIC_URL=https://voz.example.com
   TWILIO_ACCOUNT_SID=AC…
   TWILIO_AUTH_TOKEN=…
   TWILIO_OWNER_NUMBERS=+34600111222
   TWILIO_PIN=123456
   ```
   y `docker compose up -d --build`. En los logs tiene que salir `[teléfono] escuchando en …:8791`.
4. **Twilio › Phone Numbers › Active numbers › tu número › Voice configuration:** *A call comes in* → **Webhook** `https://voz.example.com/twilio/voice`, **HTTP POST**. Guarda.
5. Llama.

Si no va:
- `docker compose logs -f voz` dice qué pasa con cada llamada («sin firma válida» = `TWILIO_PUBLIC_URL` o `TWILIO_AUTH_TOKEN` no coinciden con lo que usa Twilio).
- Si en los logs de voz no aparece nada, mira en Twilio › Monitor › Logs › Errors (p. ej. 11200: no llega a tu URL) y que Cloudflare no esté bloqueando a Twilio (*Security › Events*, *Bot Fight Mode*).
- Con la cuenta de prueba solo pueden llamar números verificados y suena un aviso en inglés al principio.

### Claude te llama

Con `TWILIO_NUMBER` (tu número de Twilio), Claude puede llamarte:
- **Cuando se lo pides**, en el chat, en Telegram o en una llamada: «llámame mañana a las 7:30 para despertarme», «llámame a las 18 para recordarme lo del taller», «llámame ahora».
- **Cada mañana**, si lo activas en el dashboard (*Ajustes › Llamadas*): te cuenta tu día.

Al descolgar, Claude empieza diciendo por qué llama. Si no lo coges, o salta el buzón (lo detecta Twilio y cuelga), te llega el motivo como aviso por Telegram o Home Assistant.

Para que solo puedas recibir llamadas tú:
- Solo llama al primer número de `TWILIO_OWNER_NUMBERS`.
- Las pide el dashboard por la red local (`POST /outbound` en el 8790, firmado con `VOICE_SECRET`).
- Hay un tope de llamadas por hora: se elige en *Ajustes › Llamadas* (6, 12, 20 o sin límite); sin elegir, `OUTBOUND_PER_HOUR` (6; 0 = sin tope).

Las llamadas salientes a móviles tienen su propia tarifa por minuto en Twilio: mírala en la consola.

Cuando te llama Claude no hay PIN: marca él tu número, así que contesta quien tenga tu móvil.

El audio del teléfono es de 8 kHz: se entiende algo peor que en la web y la transcripción falla un poco más.

## Altavoz de casa (Home Assistant)

Con la integración de `home-assistant/` puedes hablar con el asistente desde cualquier altavoz de Home Assistant Assist (un Echo Show 5 liberado, un Voice PE, la app del móvil…). Home Assistant hace la voz a texto y el texto a voz; este servicio lleva la conversación con Claude (una sesión por conversación, que se cierra sola tras 5 minutos sin hablar) y el dashboard hace de puente con un token. Cómo montarlo: [home-assistant/README.md](home-assistant/README.md).

## Notas

- Cada frase tuya le llega a Claude con la hora a la que la dices. Si se queda a medias («y tranquilo, pues…»), espera 1,3 s por si sigues y lo junta todo en una sola.
- Si dice que ha apuntado algo sin haber usado ninguna herramienta, queda en los registros («ha dicho que lo apuntaba…»).
- Una llamada a la vez (web o teléfono). Si llamas desde otro sitio, la anterior se corta.
- Se cuelga sola tras `IDLE_MINUTES` sin hablar o al llegar a `MAX_CALL_MINUTES`.
- **Grabaciones.** Cada llamada (web, teléfono y en tu nombre) se graba mezclada en un WAV mono en `DATA_DIR/recordings` (unos 2 MB por minuto desde la web, 1 MB por teléfono) y se escucha en el dashboard, en *Ajustes › Consumo*. Cuánto se guardan (o no grabar) se elige en *Ajustes › Llamadas*; sin elegir, `RECORDINGS_DAYS` (30; 0 = no grabar, -1 = siempre).
- La pantalla tiene que estar encendida (iOS corta el micro de la web si la bloqueas). La página pide al móvil que no apague la pantalla durante la llamada.
- Arriba a la derecha se ve cuánto ha tardado la última respuesta en empezar a sonar.
- Si ElevenLabs falla (sin créditos, clave, saturado), la llamada no se queda muda: esa frase, o el resto de la llamada si no tiene arreglo, va con la voz de OpenAI (`OPENAI_TTS_VOICE`, por defecto `onyx`), y el log dice exactamente qué ha pasado.
- Gasta de tu suscripción de Claude, de los créditos de ElevenLabs (por caracteres) y muy poco de OpenAI. Por teléfono, además, Twilio: el número al mes, la llamada entrante por minuto y Media Streams (0,0044 $/min).

## Desarrollo

```bash
npm install
cp .env.example .env
npm run dev        # compila y arranca en :8790
npm run check
```
