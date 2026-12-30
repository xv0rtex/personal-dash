# Proton Mail Bridge (para la bandeja de correo del dashboard)

Proton cifra tu correo de extremo a extremo y no tiene IMAP propio. **Bridge** es su programa
oficial: inicia sesión en tu cuenta, descifra el correo y lo ofrece por IMAP. Este contenedor lo
ejecuta sin pantalla y solo lo ve el dashboard (no publica ningún puerto).

Necesitas un plan de pago de Proton (Bridge no funciona con el gratuito).

## Ponerlo en marcha

1. En el `.env`, activa el contenedor (si ya usas otros perfiles, sepáralos con comas):

   ```
   COMPOSE_PROFILES=proton
   ```

2. Construye la imagen e inicia sesión **una vez**:

   ```
   docker compose build proton-bridge
   docker compose run --rm proton-bridge init
   ```

   En la consola de Bridge:

   ```
   >>> login        (tu correo de Proton, contraseña y el código 2FA)
   >>> info         (apunta el «Username» y la «Password» de IMAP)
   >>> exit
   ```

3. Arráncalo:

   ```
   docker compose up -d proton-bridge
   ```

4. En el dashboard, **Ajustes › Correo › Proton**: el correo y la contraseña que te dio `info`
   (no es la de tu cuenta de Proton). El dashboard se conecta a `proton-bridge:1144`.

Si tienes direcciones de `tu-dominio.com` y de `proton.me` en la misma cuenta, Bridge las junta
en una sola bandeja (modo combinado), que es lo que quieres aquí.

## Seguridad

- La sesión de Bridge y sus claves viven en el volumen `proton-bridge-data`, en un llavero `pass`
  con una clave GPG propia **sin contraseña** (no hay nadie que la teclee al arrancar). Es decir:
  quien tenga ese volumen puede leer tu correo de Proton. Trátalo como trataría tu `.env`.
- El contenedor no publica puertos; el IMAP solo es accesible desde la red interna del compose.
- La conexión dashboard → Bridge va por STARTTLS con el certificado propio de Bridge (dentro de
  esa red interna).
- Para cortar el acceso: `docker compose run --rm proton-bridge init` → `logout`, o cierra la
  sesión «Bridge» desde la web de Proton (Ajustes › Seguridad › Sesiones).

## Actualizar Bridge

Cambia `BRIDGE_VERSION` en el `Dockerfile` (o pásala con `--build-arg`) y:

```
docker compose build --pull proton-bridge && docker compose up -d proton-bridge
```

## Si no funciona

- `docker compose logs --tail 80 proton-bridge`
- «No encuentro el servidor» en el dashboard: el contenedor no está arrancado (¿falta `COMPOSE_PROFILES=proton`?).
- «Usuario o contraseña incorrectos»: usa los de `info`, no los de tu cuenta.
- Bridge pide volver a iniciar sesión (por ejemplo, si cambiaste la contraseña de Proton): repite el paso 2.
