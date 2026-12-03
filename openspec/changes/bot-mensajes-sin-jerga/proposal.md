# Proposal

## Why

Los mensajes del bot de Telegram usan jerga técnica (PR, slug, fusioné, Netlify, GitHub, frontmatter) que una persona no técnica no entiende. El bot lo va a usar gente que solo quiere publicar un post, no entender el flujo de desarrollo.

## What Changes

- Reescribir todos los textos que el bot envía al chat con lenguaje cotidiano, tono amigable y lo más breve posible.
- Sustituir términos: "PR #53" → "borrador"; "Vista previa" se conserva pero sin tiempos técnicos; "fusioné / Netlify está construyendo" → "ya lo publiqué, aparecerá en tu sitio en 1-2 min"; "Slug", "Categorías", "Etiquetas", "Descripción (141 car.)" → etiquetas simples o se omiten del resumen.
- Quitar el número de PR y la URL de GitHub de los mensajes al usuario (el número sigue en el botón/callback internamente).
- Reescribir mensajes de error y de estado ("No pude crear el PR", "GitHub no está configurado", "datos por confirmar", "modo edición del PR").
- Sin cambios de comportamiento, comandos, botones ni flujo de aprobación.

## Capabilities

### New Capabilities
- `telegram-bot-plain-language`: reglas de redacción de los mensajes del bot para usuarios no técnicos (sin jerga, breves, amigables).

### Modified Capabilities
<!-- Ninguna: el spec de telegram-post-publishing vive en otro change activo y no cambia su comportamiento. -->

## Impact

- `bot/src/consumer.ts`, `bot/src/modes.ts`, `bot/src/webhook.ts`, `bot/src/pr-actions.ts` (mensajes de error) y sus tests (`consumer.test.ts`, `webhook.test.ts`, `modes.test.ts`, `pr-actions.test.ts`).
- `bot/README.md`: actualizar ejemplos de mensajes.
- Sin cambios de API, dependencias ni despliegue más allá del redeploy del Worker.
