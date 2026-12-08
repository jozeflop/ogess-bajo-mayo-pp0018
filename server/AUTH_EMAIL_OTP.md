# Acceso con contraseña, activación y recuperación

## Flujo de acceso

- El administrador crea al usuario con correo, rol y estrategias. Si está activo, el sistema envía un enlace de activación; el usuario verifica el correo y elige una contraseña de al menos 15 caracteres.
- El inicio habitual es con usuario y contraseña. Las cuentas existentes que aún no activaron sus credenciales pueden usar el OTP temporal mientras completan la transición.
- Si se olvida la contraseña, el usuario solicita un enlace desde el login. El administrador también puede enviar activación o recuperación desde **Administración > Usuarios**.
- No se envían contraseñas por correo. Los tokens se guardan como hash, se usan una vez y vencen en 24 horas (activación) o 30 minutos (recuperación). Se limitan a cinco envíos por usuario y propósito cada 15 minutos.

## Configuración

1. Ejecuta desde `server`: `npm run schema:auth-otp`. La migración es aditiva e idempotente; incorpora sesiones, OTP de transición, verificación de correo y tokens de activación/recuperación. Las cuentas existentes quedan pendientes de activación y conservan acceso temporal por OTP.
2. Configura `APP_BASE_URL` con el origen público de la aplicación (por ejemplo, `https://supervision.ejemplo.gob.pe`). En desarrollo puede ser `http://localhost:5173`.
3. Configura SMTP con `SMTP_USER` y `SMTP_APP_PASSWORD`; no uses la contraseña normal de Gmail.
4. Configura las claves `TURNSTILE_SITE_KEY` y `TURNSTILE_SECRET_KEY` para proteger login y solicitudes de activación/recuperación. Mantén la clave secreta solo en el servidor.
5. Reinicia la API después de cambiar el entorno.

Las invitaciones fallidas no borran cuentas; el administrador puede reenviar el enlace después de corregir SMTP o `APP_BASE_URL`.

## Sesiones

El JWT de acceso dura 5 minutos y permanece solo en memoria del navegador. El refresh token aleatorio se guarda únicamente como hash en PostgreSQL y viaja en una cookie HttpOnly, SameSite=Lax y Secure cuando la conexión es HTTPS. La sesión se renueva al usar la aplicación, vence tras 15 minutos sin actividad o al cumplir 8 horas desde el inicio. Recuperar la contraseña revoca las sesiones activas.

`AUTH_SECRET` debe seguir siendo aleatorio, persistente y de al menos 32 bytes. Al cambiarlo se invalidan todos los JWT de acceso; al revocar sesiones en la base se invalida también el refresh.
