# Tasks

## 1. Schema compartido

- [x] 1.1 Extraer categorías y schema del frontmatter a un módulo plano sin imports de `astro:*`, hacer que `src/content.config.ts` lo importe y verificar que `npm run build` produce las mismas rutas de blog que antes
- [x] 1.2 Confirmar que el `z` usado por Astro y el paquete `zod` directo son compatibles en ese módulo, con una prueba que valide un post existente y rechace una categoría inventada

## 2. Andamiaje del bot

- [x] 2.1 Crear `bot/` con `package.json`, lockfile de npm y configuración de Worker (webhook y consumidor de cola); verificar que `npm install` en `bot/` no crea `yarn.lock` ni altera el build de la raíz
- [x] 2.2 Documentar en `bot/README.md` cómo crear el bot con BotFather y cargar secretos con `wrangler secret put`, y verificar que los comandos documentados corren tal cual

## 3. Seguridad de entrada

- [x] 3.1 Implementar la validación del secreto del webhook y la lista blanca de `user_id`, con pruebas para petición sin secreto y usuario no autorizado que verifiquen que no hay llamadas externas
- [x] 3.2 Añadir límite de borradores por periodo y aviso en el chat, y verificar con una prueba de ráfaga que el procesamiento se pausa
- [x] 3.3 Verificar que ningún token aparece en el repo ni en `dist/` (búsqueda de patrones) y que los errores al chat omiten credenciales

## 4. Recepción de contenido

- [x] 4.1 Responder 200 en menos de un segundo, encolar el mensaje y confirmar la recepción en el chat; verificar con un mensaje real de prueba
- [x] 4.2 Agrupar álbumes por `media_group_id` en un único borrador y verificar con un álbum de 3 fotos
- [x] 4.3 Rechazar mensajes vacíos, videos adjuntos y archivos de más de 20 MB con mensajes claros, con pruebas por caso
- [x] 4.4 Insertar enlaces de YouTube como embed y verificar que el CSP generado permite `frame-src` y que el video se muestra en el preview
- [x] 4.5 (Reemplazada por la sesión de captura, tarea 4.7) Guardar 15 minutos las fotos enviadas sin texto e incluirlas en el siguiente mensaje de texto del chat
- [x] 4.6 Responder con la guía de uso, sin llamar a la IA, a saludos, preguntas al bot y textos de una o dos palabras (sin comando); con la sesión de captura (4.7), los saludos nunca se agregan y los textos de 1-2 palabras solo se ignoran con la sesión vacía
- [x] 4.7 Sesión de captura siempre abierta por chat, guardada en un Durable Object (consistencia fuerte): acumular texto, fotos y álbumes en orden hasta `/listo` (un solo borrador; el orden define la posición de las fotos), `/cancelar`, sesión nueva automática al cerrar, vencimiento de 24 h, bloqueo con álbum pendiente o material insuficiente, y `/start` con texto agrega ese texto; verificar con pruebas de orden, posts consecutivos, cancelar, álbum pendiente, vencimiento y que dos aportes seguidos no se pisan

## 5. IA y sugerencias SEO

- [x] 5.1 Implementar el cliente de la API de Anthropic con modelo y proveedor por variable de entorno, sin herramientas, y salida JSON; verificar con una prueba que usa una respuesta simulada
- [x] 5.2 Escribir el prompt de modo redactor (por defecto; usa 2 o 3 posts publicados como ejemplo de voz y marca los datos faltantes como `[CONFIRMAR: ...]`) y el de modo editor (conserva el texto); verificar con ideas sueltas que no aparecen cifras ajenas al mensaje y con un post real que el modo editor no cambia el texto
- [x] 5.3 Validar la respuesta contra el schema compartido, corregir o regenerar descripción fuera de rango, categoría inválida y slug duplicado, con una prueba por caso
- [x] 5.4 Implementar la detección de modo (heurística), el aviso del modo elegido en el chat y los comandos `/redactar` y `/editar`; verificar con pruebas de ideas sueltas, texto completo y modo forzado
- [ ] 5.5 Ejecutar la prueba A/B a ciegas con ideas sueltas, registrar el resultado en este change y fijar el modelo por defecto
- [x] 5.6 Enviar las fotos al modelo (descargadas una sola vez y reutilizadas en el commit) para generar el texto alternativo y la etiqueta de portada a partir de lo que se ve, sin identificar personas; deduplicar las marcas pendientes; verificar con pruebas de imágenes en la petición, descarga única y marcas sin repetir
- [x] 5.7 Tratar como ideas (modo redactor) el material con indicaciones al bot ("cerraría con...", "usa la primera imagen como portada") y hacer que el redactor las siga sin publicarlas; verificar con pruebas de detección de modo y de prompt

## 6. Borrador como PR

- [x] 6.1 Usar la foto grande que entrega Telegram (JPEG recomprimido de ~1280 px; el Worker no recodifica imágenes) y crear en un solo commit el `.md` en `src/content/blog/` y las imágenes usadas en `public/images/posts/` en la rama `post/<slug>`, con tope de 8 fotos por post; verificar que un archivo generado por el bot pasa `astro build`
- [ ] 6.2 Abrir el PR con el token fine-grained y enviar al chat el enlace del PR y del deploy preview con botones Aprobar, Editar y Rechazar; verificar de punta a punta con un post de prueba
- [x] 6.3 Manejar fallos de GitHub y de la IA sin dejar contenido a medias en `master`, verificando con fallos simulados que el usuario recibe el error en el chat

## 7. Aprobación, edición y rechazo

- [ ] 7.1 Implementar Aprobar (merge del PR, confirmación con la URL final) solo desde un `user_id` autorizado, y verificar que un callback ajeno o de un borrador cerrado no hace nada
- [ ] 7.2 Implementar Editar (nuevo commit en el mismo PR y preview actualizado) y Rechazar (cierre del PR sin merge), con pruebas por flujo
- [ ] 7.3 Configurar protección de rama en `master` y verificar que el token del bot no puede hacer push directo
- [ ] 7.4 Abrir el PR como borrador y bloquear Aprobar mientras el archivo contenga marcas `[CONFIRMAR`, listando los datos pendientes en el chat; verificar que Aprobar no fusiona con marcas y sí lo hace al resolverlas con Editar

## 8. Despliegue y verificación integral

- [ ] 8.1 Desplegar el Worker, registrar el webhook de Telegram y probar el flujo completo con un post real publicado y verificado en `/blog/<slug>/`, sitemap incluido
- [ ] 8.2 Verificar el rollback: ejecutar `deleteWebhook`, revocar el token de prueba y confirmar que el sitio sigue funcionando
- [ ] 8.3 Revisar que los límites vigentes del plan gratuito de Cloudflare (cola, subrequests, retención) cubren el flujo, o documentar el cambio al plan B de Netlify Functions

## Workflow follow-up

- Archivar el change cuando se cumplan los requisitos de revisión del proyecto.
- Verificar el resultado archivado.
