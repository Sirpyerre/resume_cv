/** Textos que el bot envia al chat: lenguaje simple, breve y amigable (sin jerga tecnica). */

export const MSG = {
  inactive: "Ese borrador ya no está activo (ya se publicó o se descartó), así que no hice nada.",
  noAi: "Todavía no tengo la IA configurada, así que no puedo preparar borradores. Lo que enviaste se conserva.",
  noGithub: "Aún no está configurada la publicación, así que no puedo manejar borradores.",
  genericError: "Algo salió mal. Inténtalo de nuevo en un rato.",
  restored: "Tu material sigue guardado: escribe /listo para reintentar (o /cancelar para descartarlo).",
  notRestored: "No pude recuperar tu material porque ya empezaste otro post. Reenvíalo cuando quieras.",
  nextPost: "Ya puedes empezar el siguiente post: lo que envíes ahora se acumula en uno nuevo.",
  unchanged: "No encontré cambios que aplicar y el borrador queda igual. Cuéntame con más detalle qué quieres cambiar.",
  noMaterial: "Todavía no hay nada. Envíame tus ideas o un texto (y fotos) y luego escribe /listo.",
  albumPending: "Aún están llegando las fotos de un álbum. Espera unos segundos y escribe /listo otra vez.",
  tooLong: "Ya tengo mucho material. Escribe /listo para preparar el borrador (o /cancelar).",
}

export const rateLimited = (limit: number) =>
  `Llegaste al límite de ${limit} mensajes por hora. Intenta de nuevo en un rato.`
export const editCancelled = () => "Listo, salí de la edición. No cambié nada."
export const nothingToDiscard = () => "No había nada acumulado. Ya puedes empezar un post nuevo."
export const discarded = (texts: number, photos: number) =>
  `Descarté ${texts} texto(s) y ${photos} foto(s). Ya puedes empezar un post nuevo.`
export const tooLittleText = (words: number, photos: number) =>
  `Necesito un poco más de texto para armar el borrador (tienes ${words} palabra(s) y ${photos} foto(s)). Envíame tus ideas y escribe /listo otra vez.`
export const editBlocked = (texts: number, photos: number) =>
  `Tienes un post en curso (${texts} texto(s) y ${photos} foto(s)). Termínalo con /listo o descártalo con /cancelar antes de editar.`
export const editMode = () =>
  "Dime qué quieres cambiar (texto y, si quieres, fotos nuevas) y escribe /listo. /cancelar para salir."
export const editReceived = () => "Recibido. Aplicando tus cambios…"
export const published = (url: string) => `¡Publicado! En 1-2 min lo verás aquí:\n${url}\n\n${MSG.nextPost}`
export const rejected = () => "Descartado. No se publicó nada."
export const blockedByMarks = (marks: readonly string[]) =>
  `Aún no lo publico: falta confirmar ${marks.length} dato(s):\n${marks.slice(0, 10).map((x) => `• ${x}`).join("\n")}\n\nPulsa Editar y dime el dato correcto (o pide quitar esa frase).`
export const failed = (verb: string) => `No pude ${verb}. Inténtalo de nuevo en un rato.`
export const received = (parts: string[], announcement: string, limitNote: string) =>
  `Recibido (${parts.join(", ")}). ${announcement}${limitNote}`

export function editApplied(previewUrl: string, pendingMarks: readonly string[], unusedPhotos: readonly (string | number)[]): string {
  const lines = [`¡Listo, apliqué tus cambios! Míralos aquí (tarda 1-2 min): ${previewUrl}`]
  if (pendingMarks.length > 0) {
    lines.push("", `Falta confirmar ${pendingMarks.length} dato(s) antes de publicar:`, ...pendingMarks.slice(0, 10).map((x) => `• ${x}`))
  } else {
    lines.push("", "No falta nada por confirmar: ya puedes aprobar.")
  }
  if (unusedPhotos.length > 0) lines.push("", `Fotos que no usé: ${unusedPhotos.join(", ")}`)
  return lines.join("\n")
}

export function draftReady(previewUrl: string, hasPending: boolean): string[] {
  const lines = ["¡Borrador listo! Revísalo aquí (tarda 1-2 min en cargar):", previewUrl]
  if (hasPending) lines.push("Todavía falta confirmar algunos datos antes de publicar.")
  return lines
}
