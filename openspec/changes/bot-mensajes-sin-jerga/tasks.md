# Tasks

## 1. Centralizar mensajes

- [x] 1.1 Crear `bot/src/messages.ts` con los textos nuevos (recepción, borrador listo, editar, cambios aplicados, publicado, rechazado, pendientes, inactivo, límite por hora, ayuda /start, modos, rechazos)
- [x] 1.2 Reemplazar los literales de `consumer.ts`, `modes.ts` y `webhook.ts` por las constantes/funciones nuevas
- [x] 1.3 Simplificar el resumen: solo título, descripción, pendientes, cifras no mencionadas y fotos sin usar

## 2. Errores en lenguaje simple

- [x] 2.1 Mapear en `knownMessage` los errores de `pr-actions.ts`/`github.ts`/`draft.ts` a frases sin jerga; detalle técnico solo a `console.error`
- [x] 2.2 Cambiar "No pude crear el PR" / "GitHub no está configurado" por equivalentes simples

## 3. Pruebas y documentación

- [x] 3.1 Actualizar `consumer.test.ts`, `webhook.test.ts`, `modes.test.ts`, `pr-actions.test.ts`
- [x] 3.2 Añadir test que revise todos los mensajes contra una lista de términos prohibidos (PR, GitHub, Netlify, slug, fusion, merge, commit, deploy)
- [x] 3.3 Actualizar ejemplos en `bot/README.md`
- [x] 3.4 Correr `npm test` en `bot/` (192 pasan); probar en Telegram tras el deploy queda pendiente de ti
