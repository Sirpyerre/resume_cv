import { isAllowedUser, parseAllowedIds, secretsMatch, senderId, type TelegramUpdate } from "./auth.ts"
import { checkRateLimit, parseLimit, type KvLike } from "./ratelimit.ts"
import { sendMessage } from "./telegram.ts"

export type WebhookEnv = {
  TELEGRAM_WEBHOOK_SECRET: string
  ALLOWED_USER_IDS: string
  TELEGRAM_BOT_TOKEN: string
  RATE_LIMIT_PER_HOUR?: string
  STATE: KvLike
  POST_QUEUE: { send(message: unknown): Promise<unknown> }
}

const EMPTY_OK = () => new Response(null, { status: 200 })

/**
 * Webhook de Telegram. Orden deliberado:
 *  1. Sin secreto valido -> 401, nada mas se ejecuta.
 *  2. Usuario no autorizado -> 200 vacio (Telegram no reintenta), sin llamadas
 *     externas y sin revelar informacion.
 *  3. Autorizado y dentro del limite por hora -> se encola y se responde rapido.
 *     Al superar el limite se pausa el procesamiento y se avisa una sola vez.
 *     Las pulsaciones de boton no cuentan para el limite.
 */
export async function handleWebhook(request: Request, env: WebhookEnv): Promise<Response> {
  if (request.method !== "POST") return new Response(null, { status: 405 })

  const header = request.headers.get("X-Telegram-Bot-Api-Secret-Token")
  if (!(await secretsMatch(header, env.TELEGRAM_WEBHOOK_SECRET))) {
    return new Response(null, { status: 401 })
  }

  let update: TelegramUpdate
  try {
    update = (await request.json()) as TelegramUpdate
  } catch {
    return EMPTY_OK()
  }

  if (!isAllowedUser(update, parseAllowedIds(env.ALLOWED_USER_IDS))) return EMPTY_OK()

  const chatId = update.message?.chat?.id
  if (update.message && typeof chatId === "number") {
    const rate = await checkRateLimit(env.STATE, senderId(update)!, parseLimit(env.RATE_LIMIT_PER_HOUR))
    if (!rate.allowed) {
      if (rate.count === rate.limit + 1) {
        await sendMessage(
          env.TELEGRAM_BOT_TOKEN,
          chatId,
          `Llegaste al limite de ${rate.limit} mensajes por hora. Pauso el procesamiento; intenta de nuevo en un rato.`,
        ).catch(() => {})
      }
      return EMPTY_OK()
    }
  }

  await env.POST_QUEUE.send({ kind: "update", update })
  return EMPTY_OK()
}
