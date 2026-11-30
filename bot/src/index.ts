import { handleJob, type Job } from "./consumer.ts"
import { handleWebhook } from "./webhook.ts"

export interface Env {
  TELEGRAM_BOT_TOKEN: string
  TELEGRAM_WEBHOOK_SECRET: string
  GITHUB_TOKEN: string
  ANTHROPIC_API_KEY: string
  ALLOWED_USER_IDS: string
  RATE_LIMIT_PER_HOUR?: string
  GITHUB_REPO: string
  GITHUB_BASE_BRANCH: string
  AI_MODEL_WRITE: string
  AI_MODEL_META: string
  STATE: KVNamespace
  POST_QUEUE: Queue<unknown>
}

export default {
  // Worker A: webhook de Telegram. Responde rapido y encola el trabajo.
  async fetch(request: Request, env: Env): Promise<Response> {
    return handleWebhook(request, env)
  },
  // Worker B: consumidor de la cola. Trabajo largo (IA, GitHub).
  async queue(batch: MessageBatch<unknown>, env: Env): Promise<void> {
    for (const msg of batch.messages) {
      await handleJob(msg.body as Job, env)
      msg.ack()
    }
  },
} satisfies ExportedHandler<Env>
