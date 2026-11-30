import { AiError, createAiClient, resolveModels, type AiClient } from "./ai.ts"
import type { TelegramUpdate } from "./auth.ts"
import { buildDraft, todayMx, type Draft } from "./draft.ts"
import { DraftError } from "./finalize.ts"
import { GithubClient, GithubError } from "./github.ts"
import { parseIntake, REJECT_MESSAGES, type Photo } from "./intake.ts"
import { ALBUM_WAIT_SECONDS, MAX_PHOTOS_PER_POST } from "./limits.ts"
import {
  detectMode,
  MODE_ANNOUNCEMENT,
  parseCommand,
  SMALL_TALK_REPLY,
  START_MESSAGE,
  type Mode,
} from "./modes.ts"
import { listExistingSlugs, publishDraft, type PublishDeps, type PublishResult } from "./publish.ts"
import { wordsOf, type Counts, type Op, type OpResult } from "./session.ts"
import { applyEdit, approvePost, loadBotPull, rejectPost, type EditResult } from "./pr-actions.ts"
import { answerCallbackQuery, clearKeyboard, downloadPhoto, sendMessage, TelegramError, toBase64 } from "./telegram.ts"
import { extractYoutubeIds } from "./youtube.ts"

export { ALBUM_WAIT_SECONDS }

export type Job =
  | { kind: "update"; update: TelegramUpdate }
  | { kind: "flush-group"; chatId: number; groupId: string }

/** Una sesion de captura por chat (Durable Object en produccion). */
export type SessionApi = { apply(op: Op): Promise<OpResult> }

export type ConsumerEnv = {
  TELEGRAM_BOT_TOKEN: string
  /** Sin clave de IA el bot no puede generar borradores. */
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
  /** Dominio de produccion, para la URL final al publicar. */
  SITE_URL?: string
  /** Durable Object de sesiones (produccion). */
  SESSION?: { idFromName(name: string): unknown; get(id: any): SessionApi }
  POST_QUEUE: { send(message: unknown, options?: { delaySeconds?: number }): Promise<unknown> }
  /** Inyectables en pruebas. */
  ai?: AiClient
  publishDeps?: PublishDeps
  download?: (fileId: string) => Promise<Uint8Array>
  sessions?: (chatId: number) => SessionApi
}

/** Material ya consolidado (lo que devuelve /listo) para generar un borrador. */
export type DraftInput = {
  chatId: number
  text: string
  photos: Photo[]
  youtubeIds: string[]
  /** Modo fijado con /redactar o /editar durante la sesion. */
  modeOverride?: Mode
  droppedPhotos?: number
}

function sessionFor(env: ConsumerEnv, chatId: number): SessionApi {
  if (env.sessions) return env.sessions(chatId)
  if (!env.SESSION) throw new Error("Falta el binding SESSION (Durable Object)")
  return env.SESSION.get(env.SESSION.idFromName(String(chatId)))
}

export async function handleJob(job: Job, env: ConsumerEnv): Promise<void> {
  if (job.kind === "flush-group") return flushAlbum(job.chatId, job.groupId, env)
  return handleUpdate(job.update, env)
}

const say = (env: ConsumerEnv, chatId: number, text: string, extra?: Record<string, unknown>) =>
  sendMessage(env.TELEGRAM_BOT_TOKEN, chatId, text, extra)

const progress = (c: Counts) => `Llevas ${c.texts} texto(s) y ${c.photos} foto(s).`
const HOW_TO_FINISH = "Escribe /listo cuando termines (o /cancelar para descartar)."
const photoLimitNote = `Solo caben ${MAX_PHOTOS_PER_POST} fotos por post; las demás no se usarán.`

type CallbackQuery = { id?: string; data?: string; message?: { message_id?: number; chat?: { id?: number } } }

async function handleUpdate(update: TelegramUpdate, env: ConsumerEnv): Promise<void> {
  if (update.callback_query) return handleCallback(update.callback_query as CallbackQuery, env)
  const intake = parseIntake(update)
  if (!intake) return // botones y otros updates: se atienden en la etapa de aprobacion

  if (!intake.ok) {
    await say(env, intake.chatId, REJECT_MESSAGES[intake.reason])
    return
  }

  const { chatId } = intake
  const cmd = parseCommand(intake.text)
  const hasPhotos = intake.photos.length > 0

  // Comandos sin material.
  if (!hasPhotos && !intake.mediaGroupId) {
    if (cmd.command === "start" && !cmd.rest) return void (await say(env, chatId, START_MESSAGE))
    if (cmd.command === "listo") return closeSession(chatId, env)
    if (cmd.command === "cancelar") return cancelSession(chatId, env)
  }

  // "/start texto" agrega ese texto; cualquier otro comando lo interpreta la sesion.
  const text = cmd.command === "start" ? cmd.rest : intake.text
  const session = sessionFor(env, chatId)

  if (intake.mediaGroupId) {
    // Un album llega como varios mensajes: se acumulan y un job con retraso lo completa.
    const r = await session.apply({
      type: "album-part",
      id: intake.mediaGroupId,
      photo: intake.photos[0],
      caption: text,
      mid: intake.messageId,
    })
    if (r.kind === "album-part" && r.firstPart) {
      await env.POST_QUEUE.send(
        { kind: "flush-group", chatId, groupId: intake.mediaGroupId } satisfies Job,
        { delaySeconds: ALBUM_WAIT_SECONDS },
      )
    }
    return
  }

  const result = hasPhotos
    ? await session.apply({ type: "photo", photo: intake.photos[0], caption: text, mid: intake.messageId })
    : await session.apply({ type: "text", text, mid: intake.messageId })
  await acknowledge(env, chatId, result)
}

async function acknowledge(env: ConsumerEnv, chatId: number, r: OpResult): Promise<void> {
  switch (r.kind) {
    case "added":
      return void (await say(env, chatId, `Agregado. ${progress(r.counts)} ${r.overPhotoLimit ? photoLimitNote + " " : ""}${HOW_TO_FINISH}`))
    case "mode":
      return void (await say(env, chatId, `Modo para este post: ${r.mode === "writer" ? "redactor" : "editor"}. ${progress(r.counts)} ${HOW_TO_FINISH}`))
    case "album-done":
      if (!r.found) return
      return void (await say(env, chatId, `Agregado: álbum de ${r.albumPhotos} foto(s). ${progress(r.counts)} ${r.overPhotoLimit ? photoLimitNote + " " : ""}${HOW_TO_FINISH}`))
    case "ignored":
      return void (await say(
        env,
        chatId,
        r.reason === "too_long"
          ? "La sesión ya tiene mucho material. Escribe /listo para generar el borrador (o /cancelar)."
          : r.reason === "empty"
            ? REJECT_MESSAGES.empty
            : SMALL_TALK_REPLY,
      ))
    default:
      return
  }
}

async function flushAlbum(chatId: number, groupId: string, env: ConsumerEnv): Promise<void> {
  const r = await sessionFor(env, chatId).apply({ type: "album-done", id: groupId })
  await acknowledge(env, chatId, r)
}

async function cancelSession(chatId: number, env: ConsumerEnv): Promise<void> {
  const r = await sessionFor(env, chatId).apply({ type: "cancel" })
  if (r.kind !== "cancelled") return
  if (r.editPr !== undefined) {
    await say(env, chatId, `Salí del modo edición del PR #${r.editPr}; no cambié nada.`)
    return
  }
  const n = r.counts.texts + r.counts.photos
  await say(
    env,
    chatId,
    n === 0
      ? "No había nada acumulado. Ya puedes empezar un post nuevo."
      : `Descarté ${r.counts.texts} texto(s) y ${r.counts.photos} foto(s). Ya puedes empezar un post nuevo.`,
  )
}

/** /listo: cierra la sesion (queda una nueva y vacia) y genera el borrador. */
async function closeSession(chatId: number, env: ConsumerEnv): Promise<void> {
  if (!env.ANTHROPIC_API_KEY && !env.ai) {
    await say(env, chatId, "Todavía no tengo la IA configurada, así que no puedo generar borradores. Lo acumulado se conserva.")
    return
  }
  const session = sessionFor(env, chatId)
  const r = await session.apply({ type: "close" })

  if (r.kind === "blocked") {
    const msg =
      r.reason === "empty"
        ? "No hay nada acumulado todavía. Envíame tus ideas o un texto (y fotos) y luego escribe /listo."
        : r.reason === "album_pending"
          ? "Aún están llegando las fotos de un álbum. Espera unos segundos y escribe /listo otra vez."
          : `Necesito un poco más de texto para armar el borrador (tienes ${r.counts.words} palabra(s) y ${r.counts.photos} foto(s)). Envíame tus ideas y escribe /listo otra vez.`
    await say(env, chatId, msg)
    return
  }
  if (r.kind !== "closed") return

  const ok =
    r.editPr !== undefined
      ? await runEdit(chatId, env, r.editPr, r.text, r.photos)
      : await createDraft(
    {
      chatId,
      text: r.text,
      photos: r.photos,
      youtubeIds: extractYoutubeIds(r.text),
      modeOverride: r.mode,
      droppedPhotos: r.droppedPhotos,
    },
    env,
  )
  if (ok) return

  // Algo fallo: devolver el material a la sesion para poder reintentar con /listo.
  const back = await session.apply({ type: "restore", ...r.snapshot })
  await say(
    env,
    chatId,
    back.kind === "restored"
      ? "Tu material sigue guardado: escribe /listo para reintentar (o /cancelar para descartarlo)."
      : "No pude restaurar tu material porque ya empezaste otro post. Reenvíalo cuando quieras.",
  )
}

const getDownload = (env: ConsumerEnv) =>
  env.publishDeps?.download ?? env.download ?? ((id: string) => downloadPhoto(env.TELEGRAM_BOT_TOKEN, id))

const siteUrlFor = (env: ConsumerEnv) =>
  env.SITE_URL || (env.NETLIFY_SITE ? `https://${env.NETLIFY_SITE}.netlify.app` : "")

const knownMessage = (e: unknown) =>
  e instanceof AiError || e instanceof DraftError || e instanceof GithubError || e instanceof TelegramError
    ? e.message
    : "Ocurrió un error inesperado."

/** Botones Aprobar / Editar / Rechazar. Solo llegan de usuarios autorizados (lo filtra el webhook). */
async function handleCallback(cq: CallbackQuery, env: ConsumerEnv): Promise<void> {
  const chatId = cq.message?.chat?.id
  const messageId = cq.message?.message_id
  if (typeof chatId !== "number" || !cq.id) return
  const m = /^(approve|edit|reject):(\d+)$/.exec(cq.data ?? "")
  // Responder siempre al boton: quita el "cargando" de Telegram.
  await answerCallbackQuery(env.TELEGRAM_BOT_TOKEN, cq.id, m ? undefined : "Acción no reconocida")
  if (!m) return

  const action = m[1] as "approve" | "edit" | "reject"
  const pr = Number(m[2])
  const verb = { approve: "publicar", edit: "editar", reject: "rechazar" }[action]
  const inactive = "Ese borrador ya no está activo (ya se publicó o se rechazó), así que no hice nada."
  const dropKeyboard = () => (messageId ? clearKeyboard(env.TELEGRAM_BOT_TOKEN, chatId, messageId) : Promise.resolve())

  try {
    const deps = makePublishDeps(env)
    if (!deps) {
      await say(env, chatId, "GitHub no está configurado, así que no puedo gestionar borradores.")
      return
    }

    if (action === "approve") {
      const r = await approvePost(deps.gh, pr, siteUrlFor(env))
      if (r.kind === "inactive") {
        await dropKeyboard()
        await say(env, chatId, inactive)
      } else if (r.kind === "blocked") {
        await say(
          env,
          chatId,
          `No lo publiqué: aún hay ${r.marks.length} dato(s) por confirmar en el borrador:\n${r.marks.slice(0, 10).map((x) => `• ${x}`).join("\n")}\n\nPulsa Editar y dime el dato correcto (o pide quitar esa frase).`,
        )
      } else {
        await dropKeyboard()
        await say(
          env,
          chatId,
          `Publicado: fusioné el PR #${pr}. Netlify está construyendo el sitio (tarda 1-2 min).\n${r.url}\n\n${NEXT_POST}`,
          { link_preview_options: { is_disabled: true } },
        )
      }
      return
    }

    if (action === "reject") {
      const r = await rejectPost(deps.gh, pr)
      await dropKeyboard()
      await say(env, chatId, r.kind === "inactive" ? inactive : `Rechazado: cerré el PR #${pr} y no se publicó nada.`)
      return
    }

    // Editar: la siguiente tanda de mensajes (hasta /listo) son los cambios para este PR.
    if (!(await loadBotPull(deps.gh, pr))) {
      await dropKeyboard()
      await say(env, chatId, inactive)
      return
    }
    const r = await sessionFor(env, chatId).apply({ type: "edit-start", pr })
    await say(
      env,
      chatId,
      r.kind === "edit-blocked"
        ? `Tienes un post en curso (${r.counts.texts} texto(s) y ${r.counts.photos} foto(s)). Termínalo con /listo o descártalo con /cancelar antes de editar.`
        : `Modo edición del PR #${pr}. Dime qué cambiar (texto y, si quieres, fotos nuevas) y escribe /listo para aplicarlo. /cancelar sale sin cambios.`,
    )
  } catch (e) {
    await say(env, chatId, `No pude ${verb}: ${knownMessage(e)}`).catch(() => {})
  }
}

/** /listo en modo edicion: la IA aplica los cambios y se agrega un commit al mismo PR. */
async function runEdit(chatId: number, env: ConsumerEnv, pr: number, text: string, photos: Photo[]): Promise<boolean> {
  try {
    const deps = makePublishDeps(env)
    if (!deps) throw new GithubError("GitHub no está configurado")
    await say(env, chatId, `Recibido. Voy a aplicar tus cambios al PR #${pr}.`)
    const ai = env.ai ?? createAiClient({ ...env, ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY! })
    const r: EditResult = await applyEdit({
      gh: deps.gh,
      pr,
      text,
      photos,
      download: getDownload(env),
      ai,
      models: resolveModels(env),
      netlifySite: deps.netlifySite,
    })
    if (r.kind === "inactive") {
      await say(env, chatId, "Ese borrador ya no está activo (ya se publicó o se rechazó), así que no hice nada.")
    } else if (r.kind === "unchanged") {
      await say(env, chatId, "No encontré cambios que aplicar: el borrador queda igual. Dime con más detalle qué quieres modificar.")
    } else {
      const lines = [
        `Cambios aplicados al PR #${r.prNumber}:`,
        r.prUrl,
        `Vista previa (se reconstruye en 1-2 min): ${r.previewUrl}`,
      ]
      if (r.pendingMarks.length > 0) {
        lines.push("", `Aún hay ${r.pendingMarks.length} dato(s) por confirmar (no podrás aprobar hasta resolverlos):`, ...r.pendingMarks.slice(0, 10).map((x) => `• ${x}`))
      } else {
        lines.push("", "Ya no quedan datos por confirmar: puedes aprobar.")
      }
      if (r.unusedPhotos.length > 0) lines.push("", `Fotos que no usé: ${r.unusedPhotos.join(", ")}`)
      await say(env, chatId, lines.join("\n").slice(0, 3900), {
        reply_markup: prKeyboard(r.prNumber),
        link_preview_options: { is_disabled: true },
      })
    }
    return true
  } catch (e) {
    await say(env, chatId, `No pude aplicar los cambios: ${knownMessage(e)}`).catch(() => {})
    return false
  }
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

const NEXT_POST = "Ya puedes empezar el siguiente post: lo que envíes ahora se acumula en uno nuevo."

/** Resumen cuando no hay GitHub configurado (sin PR). */
export function formatDraftSummary(d: Draft): string {
  return ["Borrador generado (todavía sin PR):", ...summaryDetails(d), "", NEXT_POST].join("\n").slice(0, 3900)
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
  lines.push("", NEXT_POST)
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

const stripMarkers = (s: string) => s.replace(/\{\{foto:\d+\}\}/g, " ")

/**
 * Genera el borrador del material de una sesion cerrada; con token de GitHub
 * lo publica como PR con vista previa. Devuelve true si entrego un resultado.
 */
export async function createDraft(input: DraftInput, env: ConsumerEnv): Promise<boolean> {
  if (!input.text.trim() && input.photos.length === 0) {
    await say(env, input.chatId, REJECT_MESSAGES.empty)
    return false
  }

  const mode: Mode = input.modeOverride ?? detectMode(stripMarkers(input.text))
  const photos = input.photos.slice(0, MAX_PHOTOS_PER_POST)
  const dropped = (input.droppedPhotos ?? 0) + (input.photos.length - photos.length)

  const words = wordsOf(input.text)
  const youtubeIds = extractYoutubeIds(input.text)
  const parts = [
    words > 0 ? `${words} palabras` : "sin texto",
    `${photos.length} foto(s)`,
    `${youtubeIds.length} video(s) de YouTube`,
  ]
  const limitNote = dropped > 0 ? ` Solo uso las primeras ${MAX_PHOTOS_PER_POST} fotos; descarté ${dropped}.` : ""
  await say(env, input.chatId, `Recibido (${parts.join(", ")}). ${MODE_ANNOUNCEMENT[mode]}${limitNote}`)

  if (!env.ANTHROPIC_API_KEY && !env.ai) return false

  let stage: "borrador" | "PR" = "borrador"
  try {
    const ai = env.ai ?? createAiClient({ ...env, ANTHROPIC_API_KEY: env.ANTHROPIC_API_KEY! })
    const deps = makePublishDeps(env)
    const existingSlugs = deps ? await listExistingSlugs(deps.gh) : new Set<string>()

    // Una sola descarga por foto: sirve para que el modelo las vea y para el commit.
    const download =
      env.publishDeps?.download ?? env.download ?? ((id: string) => downloadPhoto(env.TELEGRAM_BOT_TOKEN, id))
    const bytes = await Promise.all(photos.map((p) => download(p.file_id)))
    const images = bytes.map((b) => ({ data: toBase64(b), mediaType: "image/jpeg" as const }))

    const draft = await buildDraft(
      { mode, text: input.text, photoCount: photos.length, images, youtubeIds, existingSlugs, today: todayMx() },
      ai,
      resolveModels(env),
    )
    if (!deps) {
      await say(env, input.chatId, formatDraftSummary(draft))
      return true
    }
    stage = "PR"
    const result = await publishDraft(draft, photos, deps, bytes)
    await say(env, input.chatId, formatPrMessage(draft, result), {
      reply_markup: prKeyboard(result.prNumber),
      link_preview_options: { is_disabled: true },
    })
    return true
  } catch (e) {
    // Sin rethrow: reintentar la cola duplicaria mensajes y gasto de IA.
    const known = e instanceof AiError || e instanceof DraftError || e instanceof GithubError || e instanceof TelegramError
    const msg = known ? e.message : "Ocurrió un error inesperado."
    const prefix = stage === "PR" ? "No pude crear el PR" : "No pude generar el borrador"
    await say(env, input.chatId, `${prefix}: ${msg}`).catch(() => {})
    return false
  }
}
