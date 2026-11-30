// Autenticacion del webhook de Telegram: secreto compartido + lista blanca.

export type TelegramUpdate = {
  update_id?: number
  message?: { from?: { id?: number }; chat?: { id?: number } } & Record<string, unknown>
  callback_query?: { from?: { id?: number } } & Record<string, unknown>
} & Record<string, unknown>

const encoder = new TextEncoder()

async function sha256(value: string): Promise<Uint8Array> {
  return new Uint8Array(await crypto.subtle.digest("SHA-256", encoder.encode(value)))
}

/** Comparacion en tiempo constante (compara digests de igual longitud). */
export async function secretsMatch(received: string | null, expected: string): Promise<boolean> {
  if (!received || !expected) return false
  const [a, b] = await Promise.all([sha256(received), sha256(expected)])
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

export function parseAllowedIds(raw: string | undefined): Set<number> {
  const ids = (raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)
    .map(Number)
    .filter((n) => Number.isSafeInteger(n) && n > 0)
  return new Set(ids)
}

/** user_id de quien origino el update (mensaje o pulsacion de boton). */
export function senderId(update: TelegramUpdate): number | undefined {
  return update.message?.from?.id ?? update.callback_query?.from?.id
}

export function isAllowedUser(update: TelegramUpdate, allowed: Set<number>): boolean {
  const id = senderId(update)
  return typeof id === "number" && allowed.has(id)
}
