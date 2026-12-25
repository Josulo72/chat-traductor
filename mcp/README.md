# Administración de conversaciones

El panel abre con `?admin` y la clave privada del propietario. El botón **+** permite crear una conversación y copiar su enlace de un uso. **Editar chat** cambia nombre, idioma y proveedor para mensajes nuevos. Una invitación ya aceptada no se puede reasignar. Cerrar el acceso invalida las invitaciones pendientes. Reabrir conserva el historial y la identidad vinculada.

El propietario escribe en español. Los códigos de invitado son `es`, `en`, `tr`, `ar` y `pt-BR`. La interfaz y el MCP usan la función `chat_v2_manage` para modificar salas. Las salas anteriores se mantienen en `pt-BR` con DeepL. La aplicación independiente en `turco/` queda fuera de esta administración.

## Servidor

Aplicar `migrations/chat_v2_languages_admin.sql` después de la migración de invitaciones, las columnas de medios y las políticas de voz. Publicar `chat-translate-v2` con `index.ts` y `providers.ts`, verificación JWT activada. Configurar únicamente en los secretos de las funciones de Supabase.

| Referencia | Secreto | Ajuste opcional del modelo |
|---|---|---|
| deepl | DEEPL_API_KEY | DEEPL_API_URL para el endpoint oficial |
| openai | OPENAI_API_KEY | OPENAI_TRANSLATION_MODEL |
| gemini | GEMINI_API_KEY | GEMINI_TRANSLATION_MODEL |
| claude | ANTHROPIC_API_KEY | CLAUDE_TRANSLATION_MODEL |

La comprobación de configuración solo confirma presencia de la variable. Una clave puede estar caducada o carecer de acceso al modelo. En caso de fallo se conserva el original. No se envía el mensaje a un segundo proveedor. Con `es` el proveedor es `null` y no se llama a traducción. No se traducen adjuntos.

## MCP local

Ejecutar `node mcp/chat-admin.mjs` por stdio desde este proyecto con Node 22 o superior. El servidor utiliza la URL fija de producción. No permite consultar mensajes ni ejecutar SQL, ni usa la sesión del propietario. El cliente necesita acceso local al archivo protegido `privado-brasil/mcp-admin.key` con una credencial aleatoria independiente. En la tabla protegida `chat_v2_mcp_grant` solo se guarda la huella SHA-256 de los 64 caracteres hexadecimales, el propietario y la caducidad. La rotación reemplaza la huella. Para revocar el permiso, el administrador de la base de datos puede fijar `expires_at=now()` en la fila única. Nunca registrar la clave en Git o en el cliente MCP.

| Herramienta | Entradas |
|---|---|
| chat_list | Sin parámetros |
| chat_create | name, language, provider |
| chat_edit | id, name, language, provider |
| chat_active | id, active (booleano) |
| chat_invite | id de una sala pendiente |
| chat_revoke | id de una sala pendiente |

Al crear o regenerar, el enlace se guarda en `privado-brasil/`. El MCP solo devuelve el nombre de archivo. Compartirlo exclusivamente con la persona destinataria. La carpeta debe ser privada, estar excluida de Git y quedar fuera de cualquier servidor web local.

## Pruebas sin cuentas reales

- `node tests/translation.mjs` usa Node 24 o superior y respuestas de proveedores simuladas.
- `node tests/room-admin.cjs` usa PGlite 0.3.14 y playwright-core 1.56.1 en `node_modules/br-qa`, con Chromium Headless en esa carpeta o mediante `CHAT_QA_BROWSER`. Ejecutar desde la raíz con rutas de temporales y cachés en D:. La prueba carga las migraciones locales en memoria con identidades simuladas. El navegador intercepta las solicitudes y no conecta con la base de producción.
