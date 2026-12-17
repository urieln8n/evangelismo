# Escuela de Evangelismo

Una app de clases en vídeo y audio: los alumnos entran con un PIN personal, y el líder cobra por Bizum o transferencia, da los accesos y sube los vídeos.

- **Alumnos** → `https://tu-dominio/`: entran con su PIN de 6 números, ven los módulos y las clases, y la app guarda por dónde iban y qué clases han terminado.
- **Líder** → `https://tu-dominio/admin`: entra con su contraseña.
  - **Clases**: crear módulos y clases, subir un vídeo o un audio (MP3, M4A de notas de voz, WAV…), también desde el móvil, publicar u ocultar y cambiar el orden.
  - **Alumnos y pagos**: registrar el pago (Bizum, transferencia o efectivo), que genera el PIN y deja preparado el mensaje de WhatsApp. También puede pausar el acceso, generar un PIN nuevo, añadir más pagos y ver el avance de cada alumno.
  - **Ajustes**: nombre de la escuela, precio, número de Bizum, IBAN, titular y WhatsApp.

Funciona en Cloudflare: Worker + D1 (base de datos) + R2 (vídeos). Con R2 la salida de datos es gratis, así que ver los vídeos no tiene coste por tráfico.

## Seguridad incluida
- Los vídeos solo se pueden ver con una sesión válida, y no hay enlaces públicos.
- Los PIN se guardan cifrados (HMAC), así que nadie puede leerlos desde la base de datos.
- Tras 8 intentos fallidos se bloquea el acceso durante 15 minutos, para que no se puedan adivinar PIN ni la contraseña.
- Al pausar a un alumno o darle un PIN nuevo, se cierran sus sesiones abiertas.

## Puesta en marcha (Windows)

Ya está creada la base de datos `evangelismo-db` con sus tablas, y el subdominio `evangelismo.andresrendon.com` está configurado en `wrangler.toml`.

1. **Activa R2** en https://dash.cloudflare.com, en el menú **R2 Object Storage**, pulsando *Enable*. Te pedirá una tarjeta, pero los primeros 10 GB son gratis.
2. Haz doble clic en **`instalar-primera-vez.bat`**. Instala, te abre el navegador para entrar en Cloudflare, crea el almacén de archivos, publica la app, genera la clave secreta y te pide la contraseña del líder.
3. Listo: los alumnos entran en `https://evangelismo.andresrendon.com` y el líder en `https://evangelismo.andresrendon.com/admin`.

Cuando cambies el código, usa **`actualizar.bat`**. No vuelvas a ejecutar el instalador: cambiaría la clave secreta y todos los PIN dejarían de funcionar.

## Probar en local
```bash
cp .dev.vars.example .dev.vars   # y rellénalo
npm run db:local
npm run dev                      # http://localhost:8787  y  http://localhost:8787/admin
```

## Flujo del día a día
1. El alumno ve en la portada el precio, el Bizum y el IBAN, paga y avisa por WhatsApp con el botón.
2. El líder entra en **/admin → Alumnos y pagos**, rellena el nombre, el teléfono y el importe, y pulsa **Guardar y generar PIN**.
3. Pulsa **Enviar por WhatsApp**: el mensaje ya lleva el enlace y el PIN.
4. Para publicar una clase nueva: **Clases → Añadir clase → Subir vídeo → Publicar**.

## Subir desde el móvil
- El líder entra en `/admin` desde el navegador del móvil, pulsa **Subir vídeo o audio** y elige el archivo (notas de voz, grabaciones, vídeos de la galería…).
- En iPhone, las notas de voz se pueden elegir desde **Archivos**. Si no aparecen, en la app Notas de voz usa *Compartir → Guardar en Archivos*.
- Mientras sube, la pantalla se mantiene encendida sola. No hay que cambiar de app ni bloquear el móvil hasta que diga *Archivo subido ✓*.

## Consejos sobre los vídeos
- Mejor en **MP4 (H.264)**. Los .mov del iPhone en HEVC pueden no verse en Chrome o Android; conviértelos con HandBrake (preset "Fast 1080p30").
- Una clase de 1 hora en 1080p suele ocupar entre 0,7 y 1,5 GB. R2 incluye 10 GB gratis y después cuesta unos 0,015 $ por GB al mes.
- Mientras se sube un vídeo no hay que cerrar la página. Si se corta la conexión, la app reintenta cada parte sola.
