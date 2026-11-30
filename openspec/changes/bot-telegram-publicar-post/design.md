# Design

## Context

- El sitio es Astro 7 estático en Netlify. El blog usa una colección con `glob` sobre `src/content/blog/*.{md,mdx}` y un schema Zod en `src/content.config.ts` (campos: `title`, `seoTitle`, `date`, `description`, `slug`, `language`, `translationKey`, `alternateSlug`, `categories` como enum cerrado, `tags`, `featured`, `cover`, `coverLabel`). No existe campo `draft`.
- Las portadas viven en `public/images/posts/` (unos 250 KB). Netlify genera deploy previews por PR. No hay `.github/` ni CI propio.
- `netlify.toml` contiene redirects de SEO (`/Blog`, sitemaps) y cabeceras que no se tocan en este change. El hosting no se migra (ver proposal.md).
- El volumen es bajo: una entrada cada pocas semanas. La seguridad pesa más que el costo o el rendimiento.

## Goals / Non-Goals

**Goals:**
- Un flujo de borrador, vista previa y aprobación operable desde el celular.
- Que el bot no tenga forma de publicar sin una acción explícita del propietario.
- Un solo origen de verdad para el schema del frontmatter.
- Cero infraestructura con estado propio (sin base de datos).

**Non-Goals:**
- No se diseña el canal de WhatsApp. El núcleo (borrador, PR, aprobación) queda separado del adaptador de Telegram para poder reutilizarlo.
- No se migra ni se toca el hosting, el CSP ni los redirects.
- No hay panel web de administración.

## Decisions

### 1. El estado vive en el PR, no en una base de datos
El borrador es una rama `post/<slug>` con un PR. Los botones inline llevan en `callback_data` el número de PR y una acción, así que el bot es sin estado entre mensajes.
- *Alternativa:* tabla en Supabase/Postgres con estados `recibido → en revisión → aprobado → publicado`. Se descarta: añade un servicio, credenciales y migraciones para un flujo de bajo volumen, y duplica lo que GitHub ya registra.
- *Excepción acotada:* el material de un post en construcción (la sesión de captura, ver decisión 8) y los álbumes de Telegram (varios updates con el mismo `media_group_id`) viven en un Durable Object por chat.

### 2. Cloudflare Worker con Queue; Netlify Functions como plan B
- Worker A (webhook) valida el secreto y el usuario, responde 200 en menos de un segundo y encola el trabajo. Worker B (consumidor de la cola) descarga fotos, llama a la IA, valida y crea el PR.
- *Por qué:* el trabajo es casi todo espera de red, que no consume los 10 ms de CPU del plan gratuito. Los consumidores de Queues admiten hasta 15 minutos de tiempo real. No se confirmó un límite de tiempo para `ctx.waitUntil`, así que no se usa para el trabajo largo.
- *Plan B:* una función en segundo plano de Netlify con la misma lógica. El núcleo se escribe sin depender de APIs propias de Cloudflare para poder portarlo.
- *Límites a vigilar:* 50 subrequests por invocación (el commit multiarchivo con la Git Data API usa unos 6 a 8) y retención de 24 h de mensajes en cola en el plan gratuito. Se verifica en la tarea de despliegue contra la documentación vigente.

### 3. Schema compartido en un módulo plano
Las categorías y el schema del frontmatter se extraen a un módulo sin imports de `astro:*` que importan tanto `src/content.config.ts` como `bot/`. El bot valida con ese schema antes de abrir el PR.
- *Alternativa:* duplicar el enum con una prueba que detecte desincronización. Se descarta porque el módulo compartido es menos propenso a olvidos.
- *Nota:* se debe confirmar que el `z` de `astro:content` y el paquete `zod` directo (`^4.5.4`) son compatibles en el módulo compartido.

### 4. IA: Anthropic API, sin herramientas y con salida estructurada
- El modelo y el proveedor se configuran por variable de entorno. Un modelo más capaz se usa para redactar o editar, y uno más económico para los metadatos.
- La IA no tiene herramientas ni acceso a GitHub. Solo devuelve JSON que el código valida contra el schema. Esto limita el daño de un prompt injection en texto pegado, porque lo máximo que produce es un archivo en un PR que el propietario revisa.
- Dos modos. **Redactor** (por defecto): el propietario manda ideas sueltas y la IA escribe el post completo. **Editor**: el propietario manda un texto completo y la IA conserva su redacción y solo sugiere metadatos y ajustes.
- Detección del modo: heurística sobre el mensaje (longitud, párrafos completos, encabezados). El bot anuncia en el chat el modo elegido y el usuario puede forzarlo con `/redactar` o `/editar`. En caso de duda, redactor.
- Sin datos inventados: en modo redactor la IA no escribe cifras, precios, plazos ni afirmaciones factuales que no estén en el mensaje del usuario. Marca cada hueco como `[CONFIRMAR: ...]`. Mientras queden marcas, el PR se abre como borrador (draft) y Aprobar queda bloqueado.
- Voz: el prompt incluye 2 o 3 posts publicados del propietario como ejemplos de estilo y tono.
- Se recomienda una prueba A/B a ciegas, con ideas sueltas, antes de fijar el modelo por defecto.
- **Visión:** las fotos se descargan una sola vez (la misma descarga sirve para el commit) y se envían al modelo, numeradas, para describirlas en el texto alternativo y la etiqueta de portada. Sin ver las fotos, el modelo solo podía dejar `[CONFIRMAR: describir foto N]`. Se le pide no identificar personas y describir solo lo visible. Cuesta unos ~1.5k tokens de entrada por foto (estimación).
- **Indicaciones editoriales:** el autor suele escribir pedidos al bot ("Escribe un post...", "Cerraría con...", "Usa la primera imagen como portada"). Si el material las contiene, la detección de modo lo trata como ideas (redactor) aunque sea largo, y el prompt distingue esas indicaciones (se siguen y no se publican) de órdenes que intenten cambiar las reglas del bot (se ignoran).

### 5. Código en `bot/` dentro del mismo repo
Proyecto Worker con su propio `package.json` y lockfile de npm. No se usan workspaces ni se añade `yarn.lock` (hacerlo cambiaría el gestor de paquetes de Netlify y rompería el deploy). Netlify solo construye desde la raíz, así que `bot/` no afecta el build del sitio.
- *Alternativa:* repo separado. Se descarta porque complica compartir el schema.

### 6. Imágenes en el repo, video por enlace
Las fotos se commitean en `public/images/posts/<slug>-<n>.jpg` junto con el `.md`, en un solo commit multiarchivo. No hay R2 ni CDN aparte. El bot **no recomprime** imágenes: re-codificar con WASM no cabe en el CPU del plan gratuito, y Telegram ya entrega la foto grande como JPEG recomprimido de ~1280 px (cientos de KB). Se rechaza una foto de más de 2.5 MB. Solo se suben las fotos que se usan (portada y las colocadas con `{{foto:N}}`). El video se incrusta desde YouTube; los archivos de video se rechazan. El límite de descarga de 20 MB de la Bot API se maneja con un mensaje claro.
- *Tope de 8 fotos por post:* cada foto cuesta ~3 subrequests (getFile, descarga, blob) y el plan gratuito permite 50 por invocación; el peor caso (8 fotos) queda en ~38, verificado por una prueba que cuenta las llamadas.
- *Compresión real (opcional, futuro):* requeriría el servicio de redimensionado de imágenes de Cloudflare (de pago) o un paso en el build del sitio.
- *CSP:* el CSP generado por Astro necesita `frame-src` de YouTube; ya está en `astro.config.mjs` (debe estar en `master` para que previews y producción lo incluyan).

### 7. Seguridad por capas (riesgo acotado)
- Secretos solo con `wrangler secret put` (o variables del panel de Netlify). Nada en el repo ni en `netlify.toml`.
- Webhook con `secret_token` de Telegram y lista blanca de `user_id`; todo lo demás se descarta sin respuesta.
- Token de GitHub *fine-grained*, limitado a este repositorio, con permisos de contenido y pull requests. Protección de rama en `master` para que no haya push directo.
- Tope de gasto en la clave de la IA y límite de borradores por periodo.
- Los mensajes de error al chat no incluyen credenciales ni cabeceras.

### 8. Sesión de captura siempre abierta, en un Durable Object
Todo lo que el usuario envía se acumula en una sesión por chat hasta `/listo`, que cierra la sesión, abre una nueva y vacía, y genera **un** borrador con todo. `/cancelar` la descarta; vence a las 24 h sin actividad. El orden de llegada define dónde va cada foto: el bot inserta `{{foto:N}}` en la posición en que llegó.
- *Por qué un Durable Object y no KV:* KV es eventualmente consistente; una lectura desde otra ubicación puede no ver el aporte de hace segundos y, al guardar, sobrescribirlo, perdiendo contenido sin avisar. Un Durable Object por chat (`idFromName(chatId)`) ejecuta cada operación de forma atómica y con lectura fuerte. Se usa el almacenamiento SQLite, el único disponible en el plan gratuito.
- *Operaciones atómicas:* el DO expone una sola llamada `apply(op)` sobre una función pura (`applyOp`), de modo que la lógica se prueba sin Cloudflare.
- *Álbumes:* cada parte se agrega a un segmento de álbum de la propia sesión; un job con retraso lo marca como completo. `/listo` se bloquea mientras haya álbumes sin completar.
- *Cierre:* se toma una copia del material y se vacía la sesión **antes** de llamar a la IA, para que lo que llegue después ya cuente para el post siguiente.
- *Alternativa descartada:* modo inmediato por mensaje con una ventana de espera de fotos. Dependía de adivinar tiempos y partía un post en varios borradores.
- *Costo:* un post de un solo mensaje necesita `/listo`; y mientras se genera un borrador, las confirmaciones del siguiente pueden tardar porque la cola procesa un job a la vez.

## Risks / Trade-offs

- [El token de GitHub puede fusionar PRs, así que su filtración equivale a poder publicar] → Permisos mínimos, rotación, protección de rama y solo el bot fusiona tras un callback de un `user_id` autorizado.
- [Alucinación de datos locales (precios, direcciones), más probable en modo redactor] → Marcas `[CONFIRMAR]` obligatorias, PR en borrador y Aprobar bloqueado mientras existan, y revisión en la vista previa.
- [El buffer de álbumes en KV es eventualmente consistente: una lectura desde otra ubicación puede no ver una foto recién escrita y el álbum quedaría incompleto] → Consumidor con `max_concurrency: 1` y espera de 4 s antes de juntar el álbum. Si un álbum real llega incompleto, pasar el buffer a un Durable Object (consistencia fuerte).
- [Detección errónea del modo (redactar un texto ya escrito o al revés)] → El bot anuncia el modo antes de procesar y permite forzarlo con `/redactar` o `/editar`.
- [El deploy preview de Netlify tarda 1 a 2 minutos o no se genera] → El bot avisa que el preview está en construcción y reintenta el enlace; el PR sigue siendo revisable.
- [Mensaje perdido en la cola tras 24 h en plan gratuito] → El bot confirma la recepción y el usuario reenvía si no hay respuesta.
- [Deriva entre el schema compartido y Astro] → Un solo módulo y una comprobación en el build del sitio.
- [Sesión abierta y olvidada: vence a las 24 h sin avisar] → Aceptado; el bot no tiene temporizador para recordarlo.
- [Un cambio en los límites del plan gratuito de Cloudflare] → El núcleo portable permite pasar al plan B de Netlify.

## Límites del plan gratuito de Cloudflare (revisados en la tarea 8.3)

Fuentes: documentación oficial de Cloudflare (Queues, Durable Objects, Workers) y su changelog de febrero de 2026, consultadas en noviembre de 2026. Algunas páginas están desactualizadas o se contradicen; donde hay conflicto se anota.

| Recurso | Límite gratuito | Uso previsto del flujo | ¿Cubre? |
|---|---|---|---|
| Queues: operaciones | 10,000 por día (cuenta lectura, escritura y borrado) | ~3 por mensaje; un post de ~15 mensajes usa ~50. Con el tope de 60 mensajes/hora el máximo teórico es ~4,300/día | Sí |
| Queues: retención | 24 h, no configurable | Un mensaje sin procesar tras 24 h se pierde | Sí (aceptado) |
| Workers: solicitudes | 100,000 por día | Decenas por día | Sí |
| Subrequests por invocación | 50 externos + 1,000 a servicios de Cloudflare (changelog 2026-02-11; páginas viejas dicen 50 en total) | Peor caso medido por prueba: crear post con 8 fotos ~38 externos; editar con 8 fotos ~37; aprobar ~8 | Sí, con margen de ~12 |
| Durable Objects: solicitudes | 100,000 por día | 1 por mensaje | Sí |
| Durable Objects: filas escritas | 100,000 por día | 1 a 2 por mensaje | Sí |
| Durable Objects: filas leídas | Las fuentes discrepan (5 millones o 50 millones por día) | 1 por mensaje | Sí en cualquiera de los dos |
| Durable Objects: almacenamiento | 1 GB por objeto, 5 GB en total | Unos KB por sesión | Sí |
| CPU por invocación | 10 ms (Workers gratuito). Para consumidores de cola, la página de Queues menciona 30 s por defecto, pero no queda claro cuál aplica en el plan gratuito | Medido en producción: la generación del borrador con IA y PR corrió sin `exceededCpu` | Sí en las pruebas hechas; falta medir 8 fotos con visión (ver 8.1) |

**Conclusión:** los límites cubren el flujo; no hace falta el plan B de Netlify Functions. Quedan dos verificaciones empíricas en el despliegue final (8.1): el CPU de un post con 8 fotos (con `wrangler tail`, buscando `exceededCpu`) y la cuota de escrituras de KV (el contador del límite por hora hace una escritura por mensaje; el límite gratuito de KV no se verificó en esta revisión).

## Migration Plan

1. Crear el módulo de schema compartido y hacer que `src/content.config.ts` lo importe. Verificar que `astro build` sigue igual.
2. Desplegar el Worker detrás de un webhook de prueba y registrarlo en Telegram solo cuando el secreto y la lista blanca estén configurados.
3. Activar por fases: eco, luego borrador sin IA, luego IA, luego PR, luego aprobación.
4. Rollback: borrar el webhook de Telegram (`deleteWebhook`) y revocar el token de GitHub. El sitio no depende del bot.

## Open Questions

- ¿Se agrega luego la generación de la contraparte en inglés (`translationKey`, `alternateSlug`)? Queda fuera de este change.
