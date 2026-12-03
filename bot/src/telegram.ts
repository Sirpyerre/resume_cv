// Cliente minimo de la Bot API. Los errores nunca incluyen el token ni la URL.

export class TelegramError extends Error {}

export async function sendMessage(
  token: string,
  chatId: number,
  text: string,
  extra: Record<string, unknown> = {},
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  let res: Response
  try {
    res = await fetchImpl(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, text, ...extra }),
    })
  } catch {
    // El mensaje original puede contener la URL con el token: no se propaga.
    throw new TelegramError("No se pudo contactar a Telegram")
  }
  if (!res.ok) throw new TelegramError(`Telegram respondio ${res.status}`)
}

/** Muestra "escribiendo…" en el chat (dura ~5 s). Nunca falla: es solo cosmetico. */
export async function sendChatAction(token: string, chatId: number, action = "typing"): Promise<void> {
  try {
    await fetch(`https://api.telegram.org/bot${token}/sendChatAction`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ chat_id: chatId, action }),
    })
  } catch {
    // ignorado a proposito
  }
}

/** Tope por imagen que se sube al repo. Las fotos de Telegram pesan ~100-800 KB. */
export const MAX_IMAGE_BYTES = 2.5 * 1024 * 1024

const SAFE_FILE_PATH = /^[A-Za-z0-9_./-]+$/

/**
 * Descarga una foto por su file_id (getFile + descarga). Son 2 subrequests.
 * Telegram entrega la foto grande como JPEG recomprimido de ~1280 px, asi que
 * no se vuelve a comprimir. Los errores nunca incluyen el token ni la URL.
 */
export async function downloadPhoto(
  token: string,
  fileId: string,
  fetchImpl: typeof fetch = fetch,
  maxBytes = MAX_IMAGE_BYTES,
): Promise<Uint8Array> {
  let filePath: string
  try {
    const res = await fetchImpl(`https://api.telegram.org/bot${token}/getFile`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ file_id: fileId }),
    })
    if (!res.ok) throw new TelegramError(`Telegram respondio ${res.status} al pedir la foto`)
    const json = (await res.json()) as { result?: { file_path?: string } }
    filePath = json.result?.file_path ?? ""
  } catch (e) {
    if (e instanceof TelegramError) throw e
    throw new TelegramError("No se pudo pedir la foto a Telegram")
  }
  if (!SAFE_FILE_PATH.test(filePath) || filePath.includes("..")) {
    throw new TelegramError("Telegram devolvió una ruta de archivo inesperada")
  }

  let bytes: Uint8Array
  try {
    const res = await fetchImpl(`https://api.telegram.org/file/bot${token}/${filePath}`)
    if (!res.ok) throw new TelegramError(`Telegram respondio ${res.status} al descargar la foto`)
    bytes = new Uint8Array(await res.arrayBuffer())
  } catch (e) {
    if (e instanceof TelegramError) throw e
    throw new TelegramError("No se pudo descargar la foto de Telegram")
  }
  if (bytes.length === 0) throw new TelegramError("La foto descargada está vacía")
  if (bytes.length > maxBytes) {
    throw new TelegramError(`Una foto pesa ${(bytes.length / 1024 / 1024).toFixed(1)} MB y el límite es ${(maxBytes / 1024 / 1024).toFixed(1)} MB`)
  }
  return bytes
}

/** Base64 por bloques: evita construir la cadena byte a byte (CPU). */
export function toBase64(bytes: Uint8Array): string {
  const CHUNK = 0x8000
  let binary = ""
  for (let i = 0; i < bytes.length; i += CHUNK) {
    binary += String.fromCharCode.apply(null, bytes.subarray(i, i + CHUNK) as unknown as number[])
  }
  return btoa(binary)
}

async function tgCall(token: string, method: string, body: unknown, fetchImpl: typeof fetch): Promise<void> {
  let res: Response
  try {
    res = await fetchImpl(`https://api.telegram.org/bot${token}/${method}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    })
  } catch {
    throw new TelegramError("No se pudo contactar a Telegram")
  }
  if (!res.ok) throw new TelegramError(`Telegram respondio ${res.status}`)
}

/** Quita el "cargando" del boton pulsado. Mejor esfuerzo: nunca debe tumbar la accion. */
export async function answerCallbackQuery(
  token: string,
  callbackId: string,
  text?: string,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await tgCall(token, "answerCallbackQuery", { callback_query_id: callbackId, ...(text ? { text } : {}) }, fetchImpl).catch(
    () => {},
  )
}

/** Quita los botones de un mensaje para que no se puedan pulsar dos veces. */
export async function clearKeyboard(
  token: string,
  chatId: number,
  messageId: number,
  fetchImpl: typeof fetch = fetch,
): Promise<void> {
  await tgCall(
    token,
    "editMessageReplyMarkup",
    { chat_id: chatId, message_id: messageId, reply_markup: { inline_keyboard: [] } },
    fetchImpl,
  ).catch(() => {})
}
