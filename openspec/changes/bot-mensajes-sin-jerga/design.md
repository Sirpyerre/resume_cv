# Design

## Context

Los textos están dispersos como literales en `consumer.ts` (la mayoría), `modes.ts` (START, anuncios de modo, rechazos), `webhook.ts` (límite por hora) y `pr-actions.ts`/`github.ts` (errores que llegan al chat vía `knownMessage`). Los tests aserten varios de estos textos.

## Goals / Non-Goals

**Goals:**
- Textos sin jerga, breves y amigables; un solo lugar para mantenerlos.

**Non-Goals:**
- Cambiar flujo, comandos, botones, IA o internacionalización.
- Tocar el cuerpo del PR en GitHub ni logs (los lee quien desarrolla, puede seguir técnico).

## Decisions

- **Centralizar en `bot/src/messages.ts`**: constantes y funciones pequeñas (`draftReady`, `published`, `editApplied`, …). Alternativa: editar in situ; se descarta porque dificulta revisar el tono y evita regresiones de jerga.
- **Mensajes propuestos** (ejemplos de referencia):
  - Recepción: `Recibido (520 palabras, 2 fotos). Preparando tu borrador…`
  - Borrador listo: `¡Borrador listo! Revísalo aquí (tarda 1-2 min en cargar): <url>` + `Título: …` + `Descripción: …`
  - Editar: `Dime qué quieres cambiar y escribe /listo. /cancelar para salir.`
  - Cambios aplicados: `¡Listo, apliqué tus cambios! Míralo aquí (1-2 min): <url>`
  - Publicado: `¡Publicado! En 1-2 min lo verás aquí: <url>`
  - Rechazado: `Descartado. No se publicó nada.`
  - Pendientes: `Falta confirmar antes de publicar:` + lista + `Pulsa Editar y dime el dato correcto.`
  - Errores: `No pude preparar tu borrador. Intenta de nuevo en un rato.`
- **Errores**: `knownMessage` mapea errores conocidos a frases simples; el detalle técnico va a `console.error`, no al chat.
- Los `callback_data` y el número de PR se mantienen internos.

## Risks / Trade-offs

- Perder el número de PR dificulta que quien desarrolla localice el borrador desde el chat → mitigación: el cuerpo del PR y los logs conservan el identificador.
- Tests acoplados a texto exacto → se actualizan; se añade un test que recorre todos los mensajes y falla si aparece jerga prohibida.
- Ocultar categorías/etiquetas quita una revisión rápida → siguen visibles en la vista previa.
