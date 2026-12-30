# TARS en Home Assistant (altavoz de casa)

Habla con el asistente del dashboard desde cualquier altavoz de Home Assistant Assist (un Echo Show 5
liberado, un Voice PE, la app del móvil o el Apple Watch), igual que en las llamadas: con su memoria,
tu calendario, recordatorios, casa, homelab, correo, gastos…

```
Altavoz (palabra de activación)  →  Home Assistant: voz a texto (OpenAI)
                                     │
                                     ▼  integración TARS (esta carpeta)
                               dashboard  POST /api/v1/assist  (token con permiso «Altavoz de casa»)
                                     │
                                     ▼
                               voz  /assist: una sesión de Claude Code por conversación, con las
                                     herramientas del dashboard (la misma que las llamadas)
                                     │  la respuesta vuelve en streaming, frase a frase
                                     ▼
                               Home Assistant: texto a voz (ElevenLabs, la voz de las llamadas)
```

- **Rápido:** Claude Code no arranca en cada frase: la conversación sigue abierta unos minutos y la
  respuesta empieza a sonar mientras Claude todavía escribe.
- **Recuerda lo hablado** en esa conversación. Tras 5 minutos sin hablar se cierra, se guarda en el
  dashboard (lo repasa la memoria) y lo gastado sale en Ajustes › Consumo como «Altavoz de casa».
- **Si te pregunta algo**, el altavoz se queda escuchando sin que repitas la palabra de activación.
- **Lo que borra pide confirmación de palabra**, como en las llamadas.

## 1. Dashboard y voz

Actualiza los dos (`git pull && docker compose up -d --build`). No hay que tocar ningún `.env`: usa
el `VOICE_URL` y `VOICE_SECRET` que ya tienes.

En el dashboard, **Ajustes › Apps y tokens**: crea un token llamado «Home Assistant» con solo el
permiso **Altavoz de casa** y cópialo (solo se enseña una vez).

## 2. La integración en Home Assistant

1. Copia la carpeta `custom_components/tars` a la carpeta `config/custom_components/` de Home Assistant
   (con el complemento Samba, File editor o `scp`). Debe quedar `config/custom_components/tars/manifest.json`.
2. Reinicia Home Assistant.
3. **Ajustes › Dispositivos y servicios › Añadir integración › TARS**:
   - Dirección del dashboard: la de tu red (`http://192.168.1.14:3003`, más rápida) o la pública.
   - Token: el del paso 1.

## 3. El asistente de voz

**Ajustes › Asistentes de voz › Añadir asistente**, llámalo TARS:

- **Agente de conversación:** TARS.
- **Preferir gestionar los comandos localmente:** actívalo. «Enciende la luz del salón» lo hace Home
  Assistant al momento y solo lo demás va a TARS.
- **Voz a texto:** OpenAI (integración «OpenAI», con tu clave) o Whisper local. Idioma: español.
- **Texto a voz:** ElevenLabs (integración «ElevenLabs», con tu clave) y la voz de las llamadas
  (Charlie), o la que quieras.

Para probarlo sin altavoz: en la app de Home Assistant del móvil, el botón de Assist, eligiendo TARS.

## 4. El Echo Show 5 (2.ª generación) como altavoz

Se le quita Alexa con [TECHO5](https://github.com/HuskerMinion/techo5/wiki): queda un Linux pequeño que
Home Assistant ve como un altavoz ESPHome, con la palabra de activación en el propio aparato.

1. **Desbloquearlo** con amonet para el Show 5 de 2.ª generación («cronos»), siguiendo el hilo de XDA
   («[UNLOCK][ROOT][TWRP][UNBRICK] Amazon Echo Show 5 2nd Gen - 2021 (cronos)»). Cable micro-USB y
   un ordenador con Linux o Windows; no hay que abrirlo.
2. **Instalar la LineageOS 18.1 que pide TECHO5** (para el cronos, la v0.4; la v0.5 aún no vale).
3. **Instalar TECHO5:**
   ```bash
   git clone https://github.com/HuskerMinion/techo5
   cd techo5 && python3 tools/install-show.py
   ```
4. En Home Assistant aparece solo (ESPHome): añádelo y en su página elige el asistente **TARS** y la
   palabra de activación.

Ojo: el desbloqueo puede dejarlo inservible si te equivocas de archivo, y el micro capta algo peor que
con Alexa (TECHO5 no usa el chip de voz de Amazon).
