// Enlaces de YouTube -> video incrustado. Los videos nunca se guardan en el repo.

const YT_URL =
  /https?:\/\/(?:www\.|m\.)?(?:youtube\.com\/(?:watch\?(?:[^\s&]*&)*v=|shorts\/|embed\/)|youtu\.be\/)([A-Za-z0-9_-]{11})[^\s]*/g

/** Identificadores de video de YouTube encontrados en el texto, sin repetir. */
export function extractYoutubeIds(text: string): string[] {
  const ids = new Set<string>()
  for (const m of text.matchAll(YT_URL)) ids.add(m[1])
  return [...ids]
}

/**
 * Embed con youtube-nocookie. Usa clases de Tailwind y atributos en lugar de
 * style="": el CSP del sitio no permite estilos inline en atributos.
 * El id esta validado por la expresion regular, asi que es seguro interpolarlo.
 */
export function embedHtml(id: string): string {
  return (
    `<div class="video-embed my-6"><iframe class="w-full aspect-video" ` +
    `src="https://www.youtube-nocookie.com/embed/${id}" title="Video de YouTube" ` +
    `loading="lazy" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>`
  )
}

/** Reemplaza cada enlace de YouTube por su embed, en la misma posicion. */
export function embedYoutube(text: string): string {
  return text.replace(YT_URL, (_url, id: string) => `\n\n${embedHtml(id)}\n\n`)
}
