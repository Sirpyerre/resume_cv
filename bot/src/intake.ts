// Interpreta un mensaje de Telegram como material para un borrador.

import type { TelegramUpdate } from "./auth.ts"

/** Limite de descarga de la Bot API (getFile): 20 MB. */
export const MAX_FILE_BYTES = 20 * 1024 * 1024

export type Photo = { file_id: string; file_size?: number }

export type RejectReason = "empty" | "video" | "too_large" | "unsupported"

export type IntakeResult =
  | { ok: true; chatId: number; messageId?: number; text: string; photos: Photo[]; mediaGroupId?: string }
  | { ok: false; chatId: number; reason: RejectReason }

type TgMessage = {
  message_id?: number
  chat?: { id?: number }
  text?: string
  caption?: string
  media_group_id?: string
  photo?: Photo[]
  video?: { file_size?: number }
  video_note?: unknown
  animation?: unknown
  [key: string]: unknown
}

const VIDEO_KEYS = ["video", "video_note", "animation"]
// Medios que el bot no usa: se avisa en lugar de ignorarlos en silencio.
const OTHER_MEDIA_KEYS = ["document", "audio", "voice", "sticker", "contact", "location", "poll"]

/** Devuelve null si el update no es un mensaje (por ejemplo, un boton). */
export function parseIntake(update: TelegramUpdate): IntakeResult | null {
  const msg = update.message as TgMessage | undefined
  const chatId = msg?.chat?.id
  if (!msg || typeof chatId !== "number") return null

  if (VIDEO_KEYS.some((k) => msg[k] !== undefined)) return { ok: false, chatId, reason: "video" }

  const photos: Photo[] = []
  if (Array.isArray(msg.photo) && msg.photo.length > 0) {
    // Telegram envia varias resoluciones de la misma foto; la ultima es la mayor.
    const best = msg.photo[msg.photo.length - 1]
    if (typeof best.file_size === "number" && best.file_size > MAX_FILE_BYTES) {
      return { ok: false, chatId, reason: "too_large" }
    }
    photos.push({ file_id: best.file_id, file_size: best.file_size })
  }

  const text = (msg.text ?? msg.caption ?? "").trim()

  if (!text && photos.length === 0) {
    const reason = OTHER_MEDIA_KEYS.some((k) => msg[k] !== undefined) ? "unsupported" : "empty"
    return { ok: false, chatId, reason }
  }

  return { ok: true, chatId, messageId: msg.message_id, text, photos, mediaGroupId: msg.media_group_id }
}

export const REJECT_MESSAGES: Record<RejectReason, string> = {
  empty: "Necesito texto o fotos para armar el borrador. Envíame tus ideas o un texto, y si quieres, fotos.",
  video:
    "No guardo videos en el sitio. Súbelo a YouTube y envíame el enlace en el mensaje; lo inserto como video incrustado.",
  too_large: "Esa foto pesa más de 20 MB y Telegram no me deja descargarla. Envíala más ligera o como foto normal.",
  unsupported: "Ese tipo de archivo no lo uso. Envíame texto y fotos (como foto, no como archivo).",
}
