# Gestor de capítulos y usuarios (Supabase)

Paquete completo: migración SQL, Edge Function `inyector` y frontend estático sin dependencias.

## Orden de despliegue

1. **Base de datos (`supabase/migracion.sql`):**
   Ejecútalo en **Supabase -> SQL Editor**. Es idempotente: corrige el reinicio del bloqueo en `registrar_fallo_login`, permite `auditoria.usuario_id NULL` (`ON DELETE SET NULL`), añade índices y cierra accesos de `anon` / `authenticated`.
2. **Storage (`scripts`):**
   Verifica que el bucket `scripts` esté marcado como **Private** (no público).
3. **Secrets de la Edge Function (`Settings -> Edge Functions -> Secrets`):**
   - `ADMIN_MASTER_KEY`: tu clave maestra (opcional, si la usas).
   - `TOKEN_SECRET`: cadena aleatoria larga (ej. 32+ caracteres) para firmar tokens de sesión HMAC.
   - `ALLOWED_ORIGINS`: origen exacto donde alojes el frontend (ej. `https://tu-usuario.github.io`), o `*` solo durante pruebas locales.
4. **Edge Function (`supabase/functions/inyector/`):**
   Reemplaza los 6 archivos `.ts` y pulsa **Deploy updates**.
5. **Frontend (`panel-web/`):**
   Revisa `js/config.js` y sube la carpeta a tu hosting estático (o abre `index.html`).
