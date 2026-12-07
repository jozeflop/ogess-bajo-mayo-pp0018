# Acceso seguro por correo

El usuario ingresa su correo registrado, completa Cloudflare Turnstile y recibe un código aleatorio de 8 caracteres. El código vence en 10 minutos, se usa una sola vez, permite cinco intentos y requiere 60 segundos entre reenvíos.

## Configuración

1. Ejecuta desde server: npm run schema:auth-otp. La migración es aditiva e idempotente; agrega la tabla de sesiones además de las tablas OTP.
2. Crea un widget de Cloudflare Turnstile para los hosts donde se abrirá la aplicación. Configura TURNSTILE_SITE_KEY y TURNSTILE_SECRET_KEY en server/.env. Mantén la clave secreta solo en el servidor y no la subas al repositorio.
3. Opcionalmente, define TURNSTILE_ALLOWED_HOSTNAMES como lista de hosts permitidos separada por comas. Cloudflare también valida los hosts asignados al widget.
4. Configura SMTP_USER y SMTP_APP_PASSWORD para el correo remitente; no uses la contraseña normal de Gmail.
5. Reinicia la API después de cambiar el entorno.

Sin las dos claves Turnstile, la API rechaza los envíos de códigos. Las claves de prueba de Cloudflare siempre aprueban el desafío y solo sirven para desarrollo; no brindan protección real.

## Sesiones

El JWT de acceso dura 5 minutos y permanece solo en memoria del navegador. El refresh token aleatorio se guarda únicamente como hash en PostgreSQL y viaja en una cookie HttpOnly, SameSite=Lax y Secure cuando la conexión es HTTPS. La sesión se renueva al usar la aplicación, vence tras 15 minutos sin actividad o al cumplir 8 horas desde el inicio. Cerrar sesión revoca la sesión en el servidor.

AUTH_SECRET debe seguir siendo aleatorio, persistente y de al menos 32 bytes. Al cambiarlo se invalidan todos los JWT de acceso; al revocar sesiones en la base se invalida también el refresh.
