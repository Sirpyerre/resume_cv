// Modo redactor (ideas sueltas) vs modo editor (texto ya escrito).

export type Mode = "writer" | "editor"
export type Command = "start" | "redactar" | "editar" | "listo" | "cancelar"

const COMMAND_RE = /^\/(start|redactar|editar|listo|cancelar)(?:@\w+)?(?:\s+([\s\S]*))?$/i

/** Separa un comando al inicio del mensaje, si lo hay. */
export function parseCommand(text: string): { command: Command | null; rest: string } {
  const m = text.trim().match(COMMAND_RE)
  if (!m) return { command: null, rest: text.trim() }
  return { command: m[1].toLowerCase() as Command, rest: (m[2] ?? "").trim() }
}

const wordCount = (s: string) => s.split(/\s+/).filter(Boolean).length
const BULLET_RE = /^\s*(?:[-*•]|\d+[.)])\s+/

/**
 * Heuristica. Es texto "completo" (editor) si tiene extension y parrafos, o
 * encabezados markdown. Listas de ideas o notas cortas son redactor.
 * En caso de duda, redactor.
 */
export function detectMode(text: string): Mode {
  // Un pedido al bot ("Escribe un post...", "Cerraria con...") son ideas, aunque sea largo.
  if (hasEditorialDirections(text)) return "writer"
  const words = wordCount(text)
  const lines = text.split("\n").filter((l) => l.trim())
  const bulletRatio = lines.length ? lines.filter((l) => BULLET_RE.test(l)).length / lines.length : 0
  if (bulletRatio > 0.5) return "writer"

  const paragraphs = text.split(/\n\s*\n/).filter((p) => p.trim()).length
  const hasHeading = /^#{1,3}\s+\S/m.test(text)

  if (words >= 200 && paragraphs >= 3) return "editor"
  if (words >= 120 && (hasHeading || paragraphs >= 4)) return "editor"
  return "writer"
}

export type ModeDecision = { mode: Mode; text: string; forced: boolean }

/** Decide el modo: un comando explicito manda sobre la deteccion automatica. */
export function resolveMode(raw: string): ModeDecision & { command: Command | null } {
  const { command, rest } = parseCommand(raw)
  if (command === "redactar") return { mode: "writer", text: rest, forced: true, command }
  if (command === "editar") return { mode: "editor", text: rest, forced: true, command }
  return { mode: detectMode(rest), text: rest, forced: false, command }
}

export const MODE_ANNOUNCEMENT: Record<Mode, string> = {
  writer: "Voy a redactar el artículo a partir de tus ideas. (Si ya es un texto final, usa /editar.)",
  editor: "Voy a conservar tu texto tal cual y solo sugerir título, descripción, etiquetas y ajustes. (Para que lo redacte yo, usa /redactar.)",
}

export const START_MESSAGE =
  "Hola. Así funciona:\n\n" +
  "• Envíame tus ideas o un texto, y fotos, álbumes o enlaces de YouTube. Todo se acumula en el mismo post, en el orden en que lo mandes.\n" +
  "• Cuando termines, escribe /listo y preparo el borrador.\n" +
  "• /cancelar descarta lo acumulado.\n" +
  "• /redactar → yo escribo el artículo a partir de tus ideas. /editar → conservo tu texto y solo sugiero metadatos.\n" +
  "• Tras /listo puedes empezar el siguiente post de inmediato.\n\n" +
  "Nada se publica sin que apruebes el borrador."

const normalize = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9ñ\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim()

const SMALL_TALK_PATTERNS = [
  /^(hola|holi|hey|buenas|buenos dias|buenas tardes|buenas noches|gracias|ok|vale|listo|ayuda|help|menu)\b/,
  /\b(quien eres|que eres|que haces|como funcionas|como te uso|para que sirves|que puedes hacer|eres un bot)\b/,
]

/**
 * Saludos, preguntas al bot o textos de una o dos palabras: no son material
 * para un post y no deben gastar una llamada de IA. Un comando explicito
 * (/redactar, /editar) manda sobre esta regla.
 */
export function isBotChatter(text: string): boolean {
  const norm = normalize(text)
  if (!norm) return false
  return norm.split(" ").length <= 8 && SMALL_TALK_PATTERNS.some((re) => re.test(norm))
}

/** Una o dos palabras: con la sesion vacia no alcanzan para ser una idea. */
export function isTooShort(text: string): boolean {
  const norm = normalize(text)
  return norm.length > 0 && norm.split(" ").length <= 2
}

export function isSmallTalk(text: string): boolean {
  const rest = parseCommand(text).rest
  return isBotChatter(rest) || isTooShort(rest)
}

export const SMALL_TALK_REPLY =
  "Eso no lo agrego al post. Envíame tus ideas o un texto (y fotos) y, cuando termines, escribe /listo. " +
  "Si es una idea corta, escribe /redactar seguido de la idea. /start explica cómo usarme."


const DIRECTION_PATTERNS = [
  /(^| )(escribe|crea|redacta|genera|haz|arma|prepara)( me)? (un|una|el|la) (post|articulo|entrada|texto|publicacion)\b/,
  /\b(cerraria|terminaria) con\b|\b(cierra|termina) el articulo con\b|\bcierralo con\b/,
  /\busa (la |el |esta |este )?(primera |segunda |tercera |ultima )?(imagen|foto)\b.*\bportada\b/,
]

/**
 * Pedidos dirigidos al bot, no texto para el lector. Si el material los trae,
 * se trata como ideas (modo redactor) en lugar de publicarlo tal cual.
 */
export function hasEditorialDirections(text: string): boolean {
  const norm = normalize(text)
  return DIRECTION_PATTERNS.some((re) => re.test(norm))
}
