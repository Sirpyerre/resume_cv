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

### Requirement: Sesión de captura de borrador
El bot SHALL acumular, en una sesión siempre abierta por chat, el texto, las fotos (incluidos álbumes) y los enlaces de video que envíe el usuario autorizado, conservando su orden, y SHALL crear un único borrador con todo lo acumulado cuando el usuario escriba /listo.

#### Scenario: Un solo borrador con todo el material
- **WHEN** el usuario envía un texto, un álbum y fotos sueltas en mensajes distintos y luego escribe /listo
- **THEN** el bot crea un único borrador que incluye todo ese material, sin importar cuánto tardó entre mensajes

#### Scenario: El orden define la posición de las fotos
- **WHEN** el usuario envía un texto, una foto y otro texto, y luego /listo
- **THEN** en el borrador la foto queda entre ambos textos

#### Scenario: Confirmación de cada aporte
- **WHEN** el usuario envía texto o fotos a la sesión
- **THEN** el bot confirma lo agregado y cuántos textos y fotos lleva acumulados, sin llamar a la IA

#### Scenario: Sesión nueva tras cerrar
- **WHEN** el bot recibe /listo y empieza a generar el borrador
- **THEN** lo que el usuario envíe después se acumula en una sesión nueva e independiente, aunque el borrador anterior aún se esté generando

#### Scenario: Cerrar sin material
- **WHEN** el usuario escribe /listo sin nada acumulado
- **THEN** el bot responde indicando qué enviar y no crea borrador

#### Scenario: Material insuficiente
- **WHEN** el usuario escribe /listo con solo fotos o con muy poco texto
- **THEN** el bot pide más texto, no llama a la IA y conserva lo acumulado

#### Scenario: Álbum aún llegando
- **WHEN** el usuario escribe /listo mientras un álbum sigue llegando
- **THEN** el bot pide esperar unos segundos y no cierra la sesión

#### Scenario: Cancelar
- **WHEN** el usuario escribe /cancelar
- **THEN** el bot descarta lo acumulado y no crea borrador

#### Scenario: Sesión vencida
- **WHEN** pasan 24 horas sin actividad en la sesión
- **THEN** lo acumulado se descarta y el siguiente mensaje abre una sesión nueva

### Requirement: Mensajes que no son material
El bot SHALL NOT agregar a la sesión saludos ni preguntas al bot, y SHALL ignorar textos de una o dos palabras mientras la sesión esté vacía, respondiendo con la guía de uso.

#### Scenario: Mensaje sin contenido utilizable
- **WHEN** el usuario envía un mensaje sin texto ni fotos
- **THEN** el bot responde indicando qué contenido necesita y no agrega nada a la sesión

#### Scenario: Saludo o pregunta al bot
- **WHEN** el usuario envía un saludo o una pregunta al bot, como "hola" o "¿quién eres?"
- **THEN** el bot responde con la guía de uso y no lo agrega a la sesión

#### Scenario: Texto muy corto con la sesión vacía
- **WHEN** el usuario envía un texto de una o dos palabras, sin comando, con la sesión vacía
- **THEN** el bot responde con la guía de uso y no lo agrega

#### Scenario: Texto corto con la sesión en curso
- **WHEN** la sesión ya tiene material y el usuario envía un texto corto que no es un saludo, como un subtítulo
- **THEN** el bot lo agrega a la sesión

#### Scenario: Mensaje corto forzado con comando
- **WHEN** el usuario antepone /redactar o /editar a un texto corto
- **THEN** el bot lo agrega a la sesión y fija el modo del borrador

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

#### Scenario: Fotos descritas a partir de lo que se ve
- **WHEN** el borrador incluye fotos
- **THEN** la IA recibe las imágenes y propone el texto alternativo de cada una y la etiqueta de portada a partir de lo que se ve, sin identificar personas ni inventar datos

#### Scenario: Indicaciones editoriales del autor
- **WHEN** el material incluye indicaciones para el bot, como "cerraría con..." o "usa la primera imagen como portada"
- **THEN** el bot trata el material como ideas, sigue esas indicaciones y no las publica como texto del artículo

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
