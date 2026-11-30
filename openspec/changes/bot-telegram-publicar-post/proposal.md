## Why

Publicar un post hoy es un proceso manual de varios pasos: redactar, armar el frontmatter que exige `content.config.ts`, optimizar la portada, crear rama, abrir PR y revisar el preview. Eso frena la frecuencia de publicación, que es la palanca principal del SEO local del sitio. Un bot de Telegram que reciba texto y fotos, genere un borrador con sugerencias SEO y lo deje como PR con deploy preview reduce el trabajo a revisar y aprobar desde el celular, sin renunciar al control humano sobre lo que se publica.

## What Changes

- Nuevo bot de Telegram que recibe texto y fotos (incluidos álbumes) solo de un usuario autorizado y los convierte en un borrador de post.
- Una IA (API de Anthropic) propone título, `seoTitle`, descripción, slug, categorías (solo del enum existente), tags, `coverLabel` y alt text. El texto del autor no se reescribe a ciegas: las sugerencias son editables.
- El borrador se materializa como una rama y un **PR en GitHub** con el `.md` en `src/content/blog/` y la imagen en `public/images/posts/`. El deploy preview de Netlify da la URL real del post.
- Aprobación desde el chat con botones inline **Aprobar / Editar / Rechazar**. Aprobar hace merge del PR y Netlify reconstruye el sitio. Editar aplica cambios con un nuevo commit al mismo PR. Rechazar cierra el PR.
- El código del bot corre como Worker de Cloudflare con una cola (Queues) para el trabajo largo, en una carpeta `bot/` del mismo repo. Netlify Functions queda documentado como plan B.
- Las categorías y el schema del frontmatter se extraen a un módulo plano compartido para que Astro y el bot validen contra la misma fuente.
- Secretos solo en variables de entorno o secretos de plataforma, nunca en el repo.
- El video no se sube al repo: el usuario pega un enlace de YouTube y el bot inserta el embed.
- **No incluido:** WhatsApp, migración del hosting del sitio a Cloudflare, almacenamiento de objetos (R2), base de datos, publicación directa sin aprobación, generación de la versión en inglés (se puede agregar después).

## Capabilities

### New Capabilities
- `telegram-post-publishing`: recepción autenticada de contenido por Telegram, generación de un borrador validado contra el schema del blog, PR con preview y flujo de aprobación humana previo a la publicación.

### Modified Capabilities

(ninguna)

## Impact

- Nueva carpeta `bot/` con proyecto Worker propio (`package.json` y lockfile de npm; sin `yarn.lock`).
- Refactor menor de `src/content.config.ts` para importar categorías y schema desde un módulo plano compartido. Sin cambios de comportamiento en el sitio.
- Nuevas dependencias solo dentro de `bot/`; el build de Netlify no cambia.
- Sistemas externos nuevos: Cloudflare (Worker, Queue), Telegram Bot API, API de Anthropic y GitHub API (token fine-grained limitado a este repo).
- Requiere protección de rama en `master` y deploy previews por PR activos en Netlify.
