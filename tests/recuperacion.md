# Recuperación local del chat

El código anterior a los cambios de administración es 528cc7b. La referencia de raíz ES ↔ PT-BR es 77735de. La entrada directa al chat en móvil procede de acb69d0. La ruta usada habitualmente por el titular no se puede identificar por Git. La comparación con ca4749f se hizo en el mismo navegador de prueba, sin sesiones privadas.

| Comprobación | Resultado local | Evidencia y límites |
|---|---|---|
| Arranque móvil histórico | 77735de y 528cc7b muestran redacción y dos botones de llamada | recovery.cjs lee los ficheros desde Git |
| Regresión de ca4749f | Con sesión antigua aparece el listado. Con la sesión de propietario separada y sin parámetro admin no aparece el chat | Capturas ca4749f-legacy.png y ca4749f-saved.png |
| Recuperación | Sesiones antigua y separada reconocidas en la raíz. Se abre la primera sala activa vinculada o, si no hay ninguna, la primera del listado | work-legacy.png y work-saved.png. Sesiones simuladas, sin credenciales reales |
| Invitado | Puede ver sus controles de llamada y redactar. Sin panel administrativo | work-guest.png y room-admin.cjs |
| Entrada, historial y globos | Mensaje de prueba desde ambas sesiones ES, traducción visible y apertura del original. Historial conservado al cambiar idioma | room-admin.cjs y recovery.cjs |
| Nota de voz | Grabación con MediaRecorder y avance de reproducción en Chromium | Micrófono sintético. No prueba hardware |
| Voz y vídeo | Llamada de voz desde el titular y videollamada desde el invitado. Cada receptor acepta y cada emisor cuelga. Micrófono y cámara probados también desde los controles | peer-call.cjs usa dos procesos Chromium, WebRTC real sin STUN externo, señalización en memoria y dispositivos sintéticos. Audio recibido en ambos sentidos (9 y 35 paquetes al muestrear). Vídeo recibido en ambos sentidos (8 y 15 fotogramas decodificados). No prueba dos redes físicas |
| Escritorio | En ca4749f la sesión antigua mostraba el campo sin llamadas habilitadas. En la recuperación se abre el chat con dos controles de llamada. El selector admite vídeo y avanza la reproducción | pc-ca4749f-legacy.png y pc-work-saved.png. WebM sintético capturado desde un lienzo en Chromium |
| Foto adjunta | Selector, subida simulada, imagen y audio visibles tras refresco | El refresco de 77735de perdía el adjunto. Corregido en la raíz |
| Permisos, invitaciones y administración | Acceso incorrecto denegado, aislamiento RLS, rotación, caducidad, uso único, cierre, seis operaciones MCP | room-admin.cjs usa PostgreSQL local PGlite, autenticación simulada |
| Lenguas y proveedor | ES, EN, TR, AR y PT-BR, RTL, selector de proveedor. 32 combinaciones simuladas. ES ↔ ES sin invocar traducción | translation.mjs y room-admin.cjs. Sin proveedor externo |
| Actualización PWA | Service worker real de Chromium, v10 a v12, recarga sin clave, conservación de almacenamiento sintético y caché independiente | pwa.cjs usa HTTP local. Sin GitHub Pages, instalación móvil física ni actualización con una conversación abierta |
| Arranque sin red | En b008bad fallaron los cuatro módulos al cortar la red. Con v12 responden los cuatro, se recupera la última revisión descargada y se muestra Reintentar si falta Supabase. Tras reconectar se abre la sala sin volver a identificar al titular | pwa.cjs detiene el acceso de red y corta las respuestas del servidor local. Se comprueba que la dependencia externa simulada no está en la caché. Sin lectura ni envío de mensajes offline |
| Ruta árabe intacta | Opciones, presencia, alta y baja de avisos y globo de mensaje. Audio decodificado e iniciado | alerts.cjs carga la interfaz existente con bienvenida sintética y push simulado. No acredita notificaciones en la raíz |
| Borrado de mensajes | Sin evidencia en las versiones comparadas de la raíz privada | No se añadió ni se ejecutó borrado |

## Referencia histórica de Tejedor

Entrega 18ac2964f5ef, fuente.json, «Arquitectura actual del chat», diez nodos. SHA-256 0410FCBFF725A4006331C97FF0BC00B529936F4E16264C108687CB02EBF99052. Identifica WebRTC y medios en el multichat y presencia y avisos en el chat de pareja. Se conserva la separación de ambos. No se ha generado otra arquitectura.

## Traducción externa

La prueba opcional node tests/translation-live.mjs deepl --live quedó bloqueada antes de enviar peticiones por falta de configuración local del proveedor. Emplea el adaptador del producto con dos frases sintéticas en memoria. No comprueba una sala desplegada. Requiere acceso autorizado al proveedor y se ejecuta por separado.

## Reproducción

Desde la raíz, con temporales y cachés en D: y las dependencias locales de node_modules/br-qa. Los comandos no usan cuentas ni salas reales.

~~~powershell
node tests/recovery.cjs
node tests/recovery.cjs --desktop
node tests/room-admin.cjs
node tests/translation.mjs
node tests/pwa.cjs
node tests/alerts.cjs
node tests/peer-call.cjs
~~~

Las capturas se guardan en node_modules/br-qa con los nombres de revisión y tipo de sesión. El prefijo pc- identifica escritorio. La prueba usa 390 × 844 y 1280 × 840. El listado de 24 funciones no consta como documento verificable. Esta matriz solo recoge lo observado. No constituye autorización de publicación.
