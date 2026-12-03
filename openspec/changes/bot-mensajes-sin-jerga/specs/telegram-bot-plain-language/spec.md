# Spec Delta

## Purpose
Garantizar que todo mensaje que el bot envía por Telegram sea comprensible para una persona sin conocimientos técnicos, breve y con tono amigable.

## ADDED Requirements

### Requirement: Mensajes sin jerga técnica
Los mensajes visibles para el usuario NO deben contener términos como PR, Pull Request, GitHub, Netlify, deploy, merge/fusionar, slug, frontmatter, commit, rama ni IDs técnicos. Deben usar palabras cotidianas (borrador, vista previa, publicar, cambios).

#### Scenario: Borrador listo
- **WHEN** el bot termina de generar un borrador
- **THEN** el mensaje dice que el borrador está listo, incluye el enlace de vista previa y el título, y no menciona PR, número de PR ni enlace a GitHub

#### Scenario: Publicación aprobada
- **WHEN** el usuario pulsa Aprobar y el post se publica
- **THEN** el mensaje confirma que se publicó, da el enlace final y avisa que tarda 1-2 min en verse, sin mencionar fusión ni Netlify

#### Scenario: Error
- **WHEN** ocurre un fallo al generar, editar, aprobar o rechazar
- **THEN** el mensaje explica en lenguaje simple qué no se pudo hacer y qué hacer después, sin términos técnicos ni detalles internos

### Requirement: Resumen del borrador simplificado
El resumen del borrador SHALL mostrar solo título y descripción, más los datos que requieran atención del usuario (datos por confirmar, cifras no mencionadas, fotos sin usar). No SHALL mostrar slug, conteo de caracteres, categorías ni etiquetas.

#### Scenario: Borrador con datos por confirmar
- **WHEN** el borrador tiene datos pendientes
- **THEN** el mensaje los lista como "Falta confirmar" y explica que debe pulsar Editar antes de aprobar

### Requirement: Mensajes breves y amables
Cada mensaje SHALL ser lo más corto posible (idealmente una a tres líneas, excepto listas de pendientes) y usar tono cercano en español, tuteo.

#### Scenario: Confirmación de recepción
- **WHEN** el usuario envía material y escribe /listo
- **THEN** el bot responde con una confirmación corta (p. ej. conteo de palabras y fotos y "Voy a preparar tu borrador")

### Requirement: Comportamiento intacto
Los cambios de redacción MUST NOT alterar comandos, botones (Aprobar, Editar, Rechazar), límites ni reglas de aprobación.

#### Scenario: Flujo completo
- **WHEN** se recorre captura → /listo → Editar → /listo → Aprobar
- **THEN** el resultado funcional es idéntico al anterior; solo cambia el texto
