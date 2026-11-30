## Purpose

Permitir que el propietario del sitio cree, revise y publique entradas del blog desde un chat de Telegram, generando un borrador válido con sugerencias SEO y exigiendo su aprobación explícita antes de que algo llegue a producción.

## ADDED Requirements

### Requirement: Acceso restringido al propietario
El bot SHALL procesar únicamente mensajes y acciones de los usuarios de Telegram autorizados en su configuración, y SHALL rechazar toda petición que no incluya el secreto compartido del webhook.

#### Scenario: Usuario no autorizado
- **WHEN** un usuario cuyo identificador no está autorizado envía un mensaje al bot
- **THEN** el bot no genera borrador, no llama a servicios externos y no revela información del sistema

#### Scenario: Petición sin secreto del webhook
- **WHEN** llega una petición al webhook sin el secreto compartido válido
- **THEN** el sistema la descarta sin procesarla

### Requirement: Creación de borrador desde el chat
El bot SHALL crear un borrador de entrada a partir del texto y las fotos enviados por el usuario autorizado, tratando como una sola entrada las fotos enviadas juntas en un álbum, y SHALL confirmar la recepción en el chat.

#### Scenario: Texto con fotos en álbum
- **WHEN** el usuario envía un texto y un álbum de fotos
- **THEN** el bot crea un único borrador que incluye el texto y todas las fotos del álbum

#### Scenario: Mensaje sin contenido utilizable
- **WHEN** el usuario envía un mensaje sin texto ni fotos
- **THEN** el bot responde indicando qué contenido necesita y no crea borrador

#### Scenario: Fotos sin texto
- **WHEN** el usuario envía fotos sin texto
- **THEN** el bot no genera borrador ni llama a la IA, guarda las fotos por un tiempo limitado y pide el texto o las ideas

#### Scenario: Texto después de fotos guardadas
- **WHEN** el usuario envía un texto dentro del tiempo de espera, después de haber enviado fotos sin texto
- **THEN** el borrador incluye esas fotos junto con el texto y las fotos guardadas se eliminan

#### Scenario: Fotos guardadas vencidas
- **WHEN** pasa el tiempo de espera sin que llegue texto
- **THEN** las fotos guardadas se descartan y el siguiente texto crea un borrador sin ellas

#### Scenario: Mensaje corto sin intención de post
- **WHEN** el usuario envía un saludo, una pregunta al bot o un texto de una o dos palabras, sin comando
- **THEN** el bot responde con la guía de uso, no llama a la IA ni crea borrador, y conserva las fotos guardadas

#### Scenario: Mensaje corto forzado con comando
- **WHEN** el usuario antepone /redactar o /editar a un texto corto
- **THEN** el bot lo procesa como material del borrador

### Requirement: Sugerencias SEO editables
El sistema SHALL proponer título, título SEO, descripción, slug, categorías, etiquetas, texto alternativo de imágenes y etiqueta de portada. Si el usuario envía ideas sueltas SHALL redactar el artículo; si envía un texto completo SHALL conservar su redacción.

#### Scenario: Ideas sueltas
- **WHEN** el usuario envía notas o ideas sin un texto completo
- **THEN** el bot anuncia que redactará el artículo y el borrador incluye el texto redactado junto con los metadatos

#### Scenario: Texto del autor ya escrito
- **WHEN** el usuario envía un texto completo
- **THEN** el bot anuncia que lo editará, el borrador conserva ese texto y las sugerencias se limitan a metadatos y a ajustes que el usuario puede aceptar o descartar

#### Scenario: Modo forzado
- **WHEN** el usuario indica explícitamente redactar o editar
- **THEN** el bot usa el modo indicado sin importar la detección automática

#### Scenario: Descripción fuera de rango
- **WHEN** la descripción propuesta excede 160 caracteres
- **THEN** el sistema la ajusta o la regenera antes de presentar el borrador

### Requirement: Sin datos inventados
Al redactar, el sistema SHALL NOT incluir cifras, precios, plazos ni afirmaciones factuales que no estén en el mensaje del usuario, y SHALL marcar cada dato faltante como pendiente de confirmar.

#### Scenario: Dato faltante
- **WHEN** el artículo requiere un precio o un plazo que el usuario no proporcionó
- **THEN** el borrador lo marca como pendiente de confirmar en lugar de inventarlo

#### Scenario: Marcas pendientes
- **WHEN** el borrador conserva marcas pendientes
- **THEN** el PR se abre como borrador, el chat lista los datos por confirmar y Aprobar no publica hasta que se resuelvan

### Requirement: Frontmatter válido contra el schema del blog
El sistema SHALL validar el frontmatter del borrador con el mismo schema que usa el sitio, SHALL elegir categorías solo de la lista permitida y SHALL garantizar que el slug no repita el de una entrada existente.

#### Scenario: Categoría inventada por la IA
- **WHEN** la IA propone una categoría que no está en la lista permitida
- **THEN** el sistema la rechaza o la corrige y no crea el PR con un valor inválido

#### Scenario: Slug duplicado
- **WHEN** el slug propuesto ya existe en el blog
- **THEN** el sistema genera un slug distinto antes de crear el PR

### Requirement: Borrador como pull request con vista previa
El sistema SHALL materializar cada borrador como una rama y un pull request que contenga el archivo de la entrada y sus imágenes, SHALL enviar al usuario el enlace de la vista previa construida y SHALL NOT modificar la rama principal en esta etapa.

#### Scenario: Borrador listo para revisar
- **WHEN** el borrador se genera correctamente
- **THEN** el usuario recibe en el chat el enlace del PR y de la vista previa, con botones Aprobar, Editar y Rechazar

#### Scenario: Falla al crear el PR
- **WHEN** la creación del PR falla
- **THEN** el usuario recibe un mensaje de error en el chat y no queda contenido a medias en la rama principal

### Requirement: Aprobación explícita antes de publicar
El sistema SHALL publicar una entrada únicamente cuando un usuario autorizado pulse Aprobar sobre ese borrador, y SHALL NOT publicar por inactividad, por la IA ni por ninguna otra vía.

#### Scenario: Aprobar
- **WHEN** el usuario autorizado pulsa Aprobar
- **THEN** el PR se fusiona a la rama principal, el sitio se reconstruye y el bot confirma la publicación con la URL final

#### Scenario: Botón de un borrador ya cerrado
- **WHEN** el usuario pulsa un botón de un borrador ya publicado o rechazado
- **THEN** el bot informa que el borrador ya no está activo y no realiza ninguna acción

### Requirement: Edición y rechazo del borrador
El sistema SHALL permitir al usuario pedir cambios en el chat y aplicarlos como un nuevo commit en el mismo PR, y SHALL cerrar el PR sin publicar cuando el usuario pulse Rechazar.

#### Scenario: Editar
- **WHEN** el usuario pulsa Editar y envía el cambio solicitado
- **THEN** el sistema actualiza el mismo PR y envía la vista previa actualizada con los mismos botones

#### Scenario: Rechazar
- **WHEN** el usuario pulsa Rechazar
- **THEN** el PR se cierra sin fusionar y el bot confirma que no se publicó nada

### Requirement: Video por enlace externo
El sistema SHALL incorporar videos únicamente como enlace incrustado de un servicio externo y SHALL NOT guardar archivos de video en el repositorio.

#### Scenario: Enlace de YouTube en el mensaje
- **WHEN** el usuario incluye un enlace de YouTube en el mensaje
- **THEN** el borrador lo inserta como contenido incrustado en la posición indicada

#### Scenario: Archivo de video adjunto
- **WHEN** el usuario adjunta un archivo de video al chat
- **THEN** el bot le indica que debe subirlo a un servicio de video y enviar el enlace, y no lo guarda en el repositorio

### Requirement: Secretos fuera del repositorio
Las credenciales del bot, del webhook, de GitHub y de la IA SHALL residir únicamente en variables de entorno o secretos de la plataforma, y SHALL NOT aparecer en el repositorio, en el HTML publicado ni en los mensajes del chat.

#### Scenario: Revisión del repositorio
- **WHEN** se inspecciona el repositorio y el sitio construido
- **THEN** no contienen ningún token ni clave del bot

#### Scenario: Error con detalle interno
- **WHEN** ocurre un error al llamar a un servicio externo
- **THEN** el mensaje al chat describe la falla sin incluir credenciales ni cabeceras

### Requirement: Límite de gasto y abuso
El sistema SHALL acotar el uso de la IA por borrador y por periodo, y SHALL detener el procesamiento cuando se supere el límite, avisando al usuario.

#### Scenario: Ráfaga de mensajes
- **WHEN** se reciben más borradores de los permitidos en el periodo
- **THEN** el sistema pone en pausa el procesamiento y avisa al usuario en el chat
