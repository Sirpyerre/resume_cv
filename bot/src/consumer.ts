import { AiError, createAiClient, resolveModels, type AiClient } from "./ai.ts"
import type { TelegramUpdate } from "./auth.ts"
import { buildDraft, todayMx, type Draft } from "./draft.ts"
import { DraftError } from "./finalize.ts"
import { parseIntake, REJECT_MESSAGES, type Photo } from "./intake.ts"
import { GithubClient, GithubError } from "./github.ts"
import { isSmallTalk, MODE_ANNOUNCEMENT, parseCommand, resolveMode, SMALL_TALK_REPLY, START_MESSAGE } from "./modes.ts"
import {
  listExistingSlugs,
  MAX_PHOTOS_PER_POST,
  publishDraft,
  type PublishDeps,
  type PublishResult,
} from "./publish.ts"
import type { KvLike } from "./ratelimit.ts"
import { downloadPhoto, sendMessage, TelegramError } from "./telegram.ts"
import { extractYoutubeIds } from "./youtube.ts"

export type Job =
  | { kind: "update"; update: TelegramUpdate }
  | { kind: "flush-group"; chatId: number; groupId: string }

export type ConsumerEnv = {
  TELEGRAM_BOT_TOKEN: string
  /** Sin clave de IA el bot solo confirma la recepcion. */
  ANTHROPIC_API_KEY?: string
  AI_PROVIDER?: string
  AI_MODEL_WRITE?: string
  AI_MODEL_META?: string
  /** Sin token de GitHub el bot solo manda el resumen al chat (sin PR). */
  GITHUB_TOKEN?: string
  GITHUB_REPO?: string
  GITHUB_BASE_BRANCH?: string
  /** Subdominio de Netlify para armar la URL de la vista previa. */
  NETLIFY_SITE?: string
  /** Inyectables en pruebas. */
  ai?: AiClient
  publishDeps?: PublishDeps
  STATE: KvLike
  POST_QUEUE: { send(message: unknown, options?: { delaySeconds?: number }): Promise<unknown> }
}

/** Material ya consolidado para generar un borrador. */
export type DraftInput = { chatId: number; text: string; photos: Photo[]; youtubeIds: string[] }

type GroupBuffer = { chatId: number; text: string; photos: Photo[] }

// Telegram entrega un album como varios mensajes con el mismo media_group_id.
// Se acumulan en KV y un job con retraso los junta en un unico borrador.
export const ALBUM_WAIT_SECONDS = 4
const ALBUM_TTL_SECONDS = 300
const groupKey = (chatId: number, groupId: string) => `mg:${chatId}:${groupId}`

export async function handleJob(job: Job, env: ConsumerEnv): Promise<void> {
  if (job.kind === "flush-group") return flushGroup(job.chatId, job.groupId, env)
  return handleUpdate(job.update, env)
}

async function handleUpdate(update: TelegramUpdate, env: ConsumerEnv): Promise<void> {
  const intake = parseIntake(update)
  if (!intake) return // botones y otros updates: se atienden en tareas posteriores

  if (!intake.ok) {
    await sendMessage(env.TELEGRAM_BOT_TOKEN, intake.chatId, REJECT_MESSAGES[intake.reason])
    return
  }

  if (!intake.mediaGroupId && parseCommand(intake.text).command === "start" && intake.photos.length === 0) {
    await sendMessage(env.TELEGRAM_BOT_TOKEN, intake.chatId, START_MESSAGE)
    return
  }

  if (intake.mediaGroupId) {
    const key = groupKey(intake.chatId, intake.mediaGroupId)
    const raw = await env.STATE.get(key)
    const buffer: GroupBuffer = raw ? JSON.parse(raw) : { chatId: intake.chatId, text: "", photos: [] }
    buffer.photos.push(...intake.photos)
    if (!buffer.text && intake.text) buffer.text = intake.text
    await env.STATE.put(key, JSON.stringify(buffer), { expirationTtl: ALBUM_TTL_SECONDS })
    if (!raw) {
      await env.POST_QUEUE.send(
        { kind: "flush-group", chatId: intake.chatId, groupId: intake.mediaGroupId } satisfies Job,
        { delaySeconds: ALBUM_WAIT_SECONDS },
      )
    }
    return
  }

  await routeMaterial(
    { chatId: intake.chatId, text: intake.text, photos: intake.photos, youtubeIds: extractYoutubeIds(intake.text) },
    env,
  )
}

async function flushGroup(chatId: number, groupId: string, env: ConsumerEnv): Promise<void> {
  const key = groupKey(chatId, groupId)
  const raw = await env.STATE.get(key)
  if (!raw) return // ya procesado
  await env.STATE.delete(key)
  const buffer = JSON.parse(raw) as GroupBuffer
  await routeMaterial(
    { chatId, text: buffer.text, photos: buffer.photos, youtubeIds: extractYoutubeIds(buffer.text) },
    env,
  )
}

// Fotos enviadas sin texto: se guardan un rato y se unen al siguiente texto.
export const PENDING_PHOTOS_TTL_SECONDS = 15 * 60
const pendingKey = (chatId: number) => `pending:${chatId}`

async function readPending(chatId: number, env: ConsumerEnv): Promise<Photo[]> {
  const raw = await env.STATE.get(pendingKey(chatId))
  return raw ? (JSON.parse(raw) as Photo[]) : []
}

/**
 * Decide si el material ya es un borrador o si son fotos esperando su texto.
 *  - Con texto (despues de quitar un comando): une las fotos en espera y crea el borrador.
 *  - Solo fotos: las guarda, no llama a la IA y pide el texto.
 *  - Sin texto ni fotos (p. ej. "/redactar" solo): createDraft pide el material y
 *    las fotos en espera se conservan.
 */
async function routeMaterial(input: DraftInput, env: ConsumerEnv): Promise<void> {
  // Saludos y preguntas al bot: no son material. Sin fotos se responde la guia;
  // con fotos se tratan como "solo fotos" (esperan su texto). Un comando manda.
  if (parseCommand(input.text).command === null && isSmallTalk(input.text)) {
    if (input.photos.length === 0) {
      await sendMessage(env.TELEGRAM_BOT_TOKEN, input.chatId, SMALL_TALK_REPLY)
      return
    }
    input = { ...input, text: "" }
  }
  const hasText = parseCommand(input.text).rest.length > 0

  if (!hasText && input.photos.length > 0) {
    const held = [...(await readPending(input.chatId, env)), ...input.photos].slice(-MAX_PHOTOS_PER_POST)
    await env.STATE.put(pendingKey(input.chatId), JSON.stringify(held), {
      expirationTtl: PENDING_PHOTOS_TTL_SECONDS,
    })
    await sendMessage(
      env.TELEGRAM_BOT_TOKEN,
      input.chatId,
      `Guardé ${held.length} foto(s). Envíame el texto o tus ideas y las incluyo en el borrador (las conservo ${PENDING_PHOTOS_TTL_SECONDS / 60} minutos).`,
    )
    return
  }

  if (hasText) {
    const pending = await readPending(input.chatId, env)
    if (pending.length > 0) {
      await env.STATE.delete(pendingKey(input.chatId))
      await createDraft({ ...input, photos: [...pending, ...input.photos] }, env)
      return
    }
  }

  await createDraft(input, env)
}

function summaryDetails(d: Draft): string[] {
  const fm = d.frontmatter
  const lines = [
    `Título: ${fm.title}`,
    `Slug: ${fm.slug}`,
    `Descripción (${fm.description.length} car.): ${fm.description}`,
    `Categorías: ${fm.categories.join(", ")}`,
    `Etiquetas: ${fm.tags.join(", ")}`,
  ]
  if (d.pendingMarks.length > 0) {
    lines.push("", `Datos por confirmar (${d.pendingMarks.length}):`, ...d.pendingMarks.slice(0, 10).map((m) => `• ${m}`))
  }
  if (d.foreignFigures.length > 0) {
    lines.push("", `Cifras que no estaban en tu mensaje (revísalas): ${d.foreignFigures.slice(0, 10).join(", ")}`)
  }
  if (d.suggestions.length > 0) {
    lines.push("", "Sugerencias:", ...d.suggestions.slice(0, 8).map((x) => `• ${x}`))
  }
  return lines
}

/** Resumen cuando no hay GitHub configurado (sin PR). */
export function formatDraftSummary(d: Draft): string {
  return ["Borrador generado (todavía sin PR):", ...summaryDetails(d)].join("\n").slice(0, 3900)
}

/** Mensaje con los enlaces del PR y la vista previa. */
export function formatPrMessage(d: Draft, r: PublishResult): string {
  const lines = [
    "Borrador listo para revisar:",
    `PR #${r.prNumber}: ${r.prUrl}`,
    `Vista previa (tarda 1-2 min en construirse): ${r.previewUrl}`,
  ]
  if (r.isDraftPr) lines.push("El PR quedó como borrador porque hay datos por confirmar.")
  lines.push("", ...summaryDetails(d))
  if (r.unusedPhotos.length > 0) {
    lines.push("", `Fotos que no usé (sin portada ni lugar en el texto): ${r.unusedPhotos.join(", ")}`)
  }
  return lines.join("\n").slice(0, 3900)
}

export const prKeyboard = (pr: number) => ({
  inline_keyboard: [
    [
      { text: "Aprobar", callback_data: `approve:${pr}` },
      { text: "Editar", callback_data: `edit:${pr}` },
      { text: "Rechazar", callback_data: `reject:${pr}` },
    ],
  ],
})

function makePublishDeps(env: ConsumerEnv): PublishDeps | null {
  if (env.publishDeps) return env.publishDeps
  if (!env.GITHUB_TOKEN) return null
  if (!env.GITHUB_REPO || !env.NETLIFY_SITE) {
    throw new GithubError("Falta configurar GITHUB_REPO o NETLIFY_SITE")
  }
  return {
    gh: new GithubClient({
      token: env.GITHUB_TOKEN,
      repo: env.GITHUB_REPO,
      baseBranch: env.GITHUB_BASE_BRANCH || "master",
    }),
    download: (fileId) => downloadPhoto(env.TELEGRAM_BOT_TOKEN, fileId),
    netlifySite: env.NETLIFY_SITE,
  }
}

/**
 * Punto de union: confirma lo recibido, anuncia el modo y, si hay clave de IA,
 * genera el borrador; con token de GitHub lo publica como PR con vista previa.
 */
export async function createDraft(input: DraftInput, env: ConsumerEnv): Promise<void> {
  const decision = resolveMode(input.text)

  if (!decision.text && input.photos.length === 0) {
    await sendMessage(env.TELEGRAM_BOT_TOKEN, input.chatId, REJECT_MESSAGES.empty)
    return
  }

  // Limite de fotos por post: cada una cuesta ~3 llamadas externas.
  const photos = input.photos.slice(0, MAX_PHOTOS_PER_POST)
  const dropped = input.photos.length - photos.length

  const words = decision.text.split(/\s+/).filter(Boolean).length
  const youtubeIds = extractYoutubeIds(decision.text)
  const parts = [
    words > 0 ? `${words} palabras` : "sin texto",
    `${photos.length} foto(s)`,
    `${youtubeIds.length} video(s) de YouTube`,
  ]
  const limitNote = dropped > 0 ? ` Solo uso las primeras ${MAX_PHOTOS_PER_POST} fotos; descarté ${dropped}.` : ""
  await sendMessage(
    env.TELEGRAM_BOT_TOKEN,
    input.chatId,
    `Recibido (${parts.join(", ")}). ${MODE_ANNOUNCEMENT[decision.mode]}${limitNote}`,
  )

  if (!env.ANTHROPIC_API_KEY && !env.ai) return // IA aun no configurada

  let stage: "borrador" | "PR" = "borrador"
  try {
    const ai = env.ai ?? createAiClient({ ...env, ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY! })
    const deps = makePublishDeps(env)
    const existingSlugs = deps ? await listExistingSlugs(deps.gh) : new Set<string>()
    const draft = await buildDraft(
      {
        mode: decision.mode,
        text: decision.text,
        photoCount: photos.length,
        youtubeIds,
        existingSlugs,
        today: todayMx(),
      },
      ai,
      resolveModels(env),
    )
    if (!deps) {
      await sendMessage(env.TELEGRAM_BOT_TOKEN, input.chatId, formatDraftSummary(draft))
      return
    }
    stage = "PR"
    const result = await publishDraft(draft, photos, deps)
    await sendMessage(env.TELEGRAM_BOT_TOKEN, input.chatId, formatPrMessage(draft, result), {
      reply_markup: prKeyboard(result.prNumber),
      link_preview_options: { is_disabled: true },
    })
  } catch (e) {
    // Sin rethrow: reintentar la cola duplicaria mensajes y gasto de IA.
    const known = e instanceof AiError || e instanceof DraftError || e instanceof GithubError || e instanceof TelegramError
    const msg = known ? e.message : "Ocurrió un error inesperado."
    const prefix = stage === "PR" ? "No pude crear el PR" : "No pude generar el borrador"
    await sendMessage(env.TELEGRAM_BOT_TOKEN, input.chatId, `${prefix}: ${msg}`).catch(() => {})
  }
}
