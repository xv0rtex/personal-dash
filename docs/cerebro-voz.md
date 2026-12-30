# Cerebro en la voz (repo `voz`): qué cambiar

Pendiente, sin tocar todavía. El dashboard ya hace su parte: la voz le pide `get_context` y las herramientas por MCP, así que mucho llega solo.

## Lo que ya funciona sin tocar `voz`

- **Contexto:** `get_context` incluye ahora `wiki/ahora.md` (y nada más del cerebro, por la latencia). Con el cerebro encendido ya no lleva las notas de la memoria antigua; las últimas llamadas, sí.
- **Herramientas:** la lista del MCP ya ofrece `cerebro_apuntar`, `cerebro_buscar` y `cerebro_leer`, y deja de ofrecer `remember`, `recall`, `update_note` y `forget`. Si una sesión vieja llama a `remember` o `recall`, el dashboard las trata como alias.
- **Inbox:** todo lo que se apunta desde la voz va a `raw/inbox/inbox-tars-AAAA-MM.md` (el MCP lo marca como TARS).
- **Repaso al colgar:** `log_call` dispara la revisión automática, que ahora apunta en el inbox de TARS en vez de en SQLite.

## Lo que hay que cambiar en `voz`

1. **`src/call.ts`, instrucciones de la llamada (línea ~168):** cambiar el párrafo de la memoria. Propuesta:
   > Tu memoria es el cerebro del usuario (su vault de Obsidian). Al empezar te paso lo que tiene entre manos (`ahora.md`) y de qué hablasteis las últimas veces. Si te cuenta algo que convenga recordar (una decisión, un avance, una idea, un dato suyo) o te pide que te acuerdes de algo, apúntalo con `cerebro_apuntar` sin preguntar, una línea autocontenida, y dilo en dos palabras («Apuntado»). Si te pregunta por algo que pudo contarte, búscalo con `cerebro_buscar` (y abre la nota con `cerebro_leer` si hace falta).
2. **`src/call.ts`, frases de espera (líneas ~105-110):** añadir `cerebro_apuntar: 'Apuntándolo'`, `cerebro_buscar: 'Mirando en tu cerebro'`, `cerebro_leer: 'Leyendo tus notas'`. Se pueden dejar `remember` y `recall` por compatibilidad.
3. **`src/assist.ts` (asistente de Home Assistant):** el mismo cambio de instrucciones si menciona la memoria; las frases de espera, igual.
4. **Opcional, para la latencia:** si `ahora.md` crece, cachear en el dashboard un resumen corto de `ahora.md` (por mtime) y mandar ese en `get_context` en vez del archivo recortado a 3.000 caracteres.

Nada de esto toca el vault directamente: la voz nunca lee ni escribe archivos del cerebro, todo pasa por el dashboard.
