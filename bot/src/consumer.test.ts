import { test } from "node:test"
import assert from "node:assert/strict"
import { handleJob, type Job } from "./consumer.ts"
import { REJECT_MESSAGES } from "./intake.ts"

type Sent = { chat_id: number; text: string }

function setup() {
  const store = new Map<string, string>()
  const ttls = new Map<string, number>()
  const sentMessages: Sent[] = []
  const queued: { message: Job; delaySeconds?: number }[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (_url: string, init: RequestInit) => {
    sentMessages.push(JSON.parse(String(init.body)))
    return new Response("{}")
  }) as typeof fetch
  const env = {
    TELEGRAM_BOT_TOKEN: "t",
    STATE: {
      get: async (k: string) => store.get(k) ?? null,
      put: async (k: string, v: string, o?: { expirationTtl?: number }) => {
        store.set(k, v)
        if (o?.expirationTtl) ttls.set(k, o.expirationTtl)
      },
      delete: async (k: string) => void store.delete(k),
    },
    POST_QUEUE: {
      send: async (message: unknown, options?: { delaySeconds?: number }) => {
        queued.push({ message: message as Job, delaySeconds: options?.delaySeconds })
      },
    },
  }
  return { env, store, ttls, sentMessages, queued, restore: () => (globalThis.fetch = real) }
}

const msg = (extra: Record<string, unknown>): Job => ({
  kind: "update",
  update: { message: { from: { id: 1 }, chat: { id: 42 }, ...extra } },
})

const photo = (id: string, size = 1000) => [
  { file_id: `${id}-small`, file_size: 100 },
  { file_id: id, file_size: size },
]

test("texto simple: un borrador y una confirmacion con el conteo", async () => {
  const t = setup()
  await handleJob(msg({ text: "ideas para un post sobre google maps" }), t.env)
  t.restore()
  assert.equal(t.sentMessages.length, 1)
  assert.match(t.sentMessages[0].text, /7 palabras/)
  assert.match(t.sentMessages[0].text, /0 foto/)
})

test("album de 3 fotos: un unico borrador con las 3 fotos y el texto del pie", async () => {
  const t = setup()
  const gid = "album-1"
  await handleJob(msg({ photo: photo("p1"), media_group_id: gid, caption: "mi texto del post" }), t.env)
  await handleJob(msg({ photo: photo("p2"), media_group_id: gid }), t.env)
  await handleJob(msg({ photo: photo("p3"), media_group_id: gid }), t.env)

  // Mientras llegan las partes no se responde nada y solo se agenda un flush.
  assert.equal(t.sentMessages.length, 0)
  assert.equal(t.queued.length, 1)
  assert.equal(t.queued[0].message.kind, "flush-group")
  assert.ok((t.queued[0].delaySeconds ?? 0) > 0)

  await handleJob(t.queued[0].message, t.env)
  t.restore()
  assert.equal(t.sentMessages.length, 1, "un unico borrador")
  assert.match(t.sentMessages[0].text, /3 foto/)
  assert.match(t.sentMessages[0].text, /4 palabras/)
  assert.equal(t.store.size, 0, "el buffer se limpia")
})

test("flush repetido no duplica el borrador", async () => {
  const t = setup()
  await handleJob(msg({ photo: photo("p1"), media_group_id: "g" }), t.env)
  await handleJob(t.queued[0].message, t.env)
  await handleJob(t.queued[0].message, t.env)
  t.restore()
  assert.equal(t.sentMessages.length, 1)
})

test("dos albumes distintos no se mezclan", async () => {
  const t = setup()
  await handleJob(msg({ photo: photo("a1"), media_group_id: "A", caption: "texto del album A" }), t.env)
  await handleJob(msg({ photo: photo("b1"), media_group_id: "B", caption: "texto del album B" }), t.env)
  await handleJob(msg({ photo: photo("b2"), media_group_id: "B" }), t.env)
  for (const q of t.queued) await handleJob(q.message, t.env)
  t.restore()
  const texts = t.sentMessages.map((m) => m.text).sort()
  assert.match(texts[0], /1 foto/)
  assert.match(texts[1], /2 foto/)
})

test("mensaje vacio: pide contenido y no crea borrador", async () => {
  const t = setup()
  await handleJob(msg({}), t.env)
  t.restore()
  assert.equal(t.sentMessages[0].text, REJECT_MESSAGES.empty)
})

test("video adjunto: indica subirlo a YouTube", async () => {
  const t = setup()
  await handleJob(msg({ video: { file_id: "v", file_size: 5000 } }), t.env)
  t.restore()
  assert.equal(t.sentMessages[0].text, REJECT_MESSAGES.video)
  assert.match(t.sentMessages[0].text, /YouTube/)
})

test("video pesado tambien se redirige a YouTube", async () => {
  const t = setup()
  await handleJob(msg({ video: { file_id: "v", file_size: 90 * 1024 * 1024 } }), t.env)
  t.restore()
  assert.equal(t.sentMessages[0].text, REJECT_MESSAGES.video)
})

test("foto de mas de 20 MB: se rechaza con mensaje claro", async () => {
  const t = setup()
  await handleJob(msg({ photo: photo("big", 25 * 1024 * 1024) }), t.env)
  t.restore()
  assert.equal(t.sentMessages[0].text, REJECT_MESSAGES.too_large)
})

test("documento o sticker: tipo no soportado", async () => {
  const t = setup()
  await handleJob(msg({ document: { file_id: "d" } }), t.env)
  await handleJob(msg({ sticker: { file_id: "s" } }), t.env)
  t.restore()
  assert.equal(t.sentMessages[0].text, REJECT_MESSAGES.unsupported)
  assert.equal(t.sentMessages[1].text, REJECT_MESSAGES.unsupported)
})

test("enlace de YouTube en el texto se cuenta como video", async () => {
  const t = setup()
  await handleJob(msg({ text: "mira https://youtu.be/dQw4w9WgXcQ y listo" }), t.env)
  t.restore()
  assert.match(t.sentMessages[0].text, /1 video/)
})

test("botones (callback_query) se ignoran por ahora", async () => {
  const t = setup()
  await handleJob({ kind: "update", update: { callback_query: { from: { id: 1 } } } }, t.env)
  t.restore()
  assert.equal(t.sentMessages.length, 0)
})

// ---------- modo, /start e IA (tareas 5.x) ----------
import type { AiClient } from "./ai.ts"
import { AiError } from "./ai.ts"
import { START_MESSAGE } from "./modes.ts"
import { TelegramError } from "./telegram.ts"

const okMeta = {
  title: "Titulo de prueba",
  seoTitle: "Titulo SEO",
  description: "Descripcion corta.",
  slug: "titulo-de-prueba",
  categories: ["PyMEs"],
  tags: ["a", "b"],
  coverPhoto: null,
  coverLabel: "",
  photoAlts: [],
  body: "Cuerpo con [CONFIRMAR: precio].",
}
const fakeAi = (impl: () => unknown): AiClient => ({ generate: async () => impl() as any })

test("/start responde con la guia de uso y no crea borrador", async () => {
  const t = setup()
  await handleJob(msg({ text: "/start" }), t.env)
  t.restore()
  assert.equal(t.sentMessages.length, 1)
  assert.equal(t.sentMessages[0].text, START_MESSAGE)
})

test("ideas sueltas: se anuncia el modo redactor", async () => {
  const t = setup()
  await handleJob(msg({ text: "ideas para un post sobre google maps" }), t.env)
  t.restore()
  assert.match(t.sentMessages[0].text, /redactar el artículo/)
})

test("texto largo y estructurado: se anuncia el modo editor", async () => {
  const t = setup()
  const parrafo = Array.from({ length: 60 }, (_, i) => `palabra${i}`).join(" ")
  await handleJob(msg({ text: [parrafo, parrafo, parrafo, parrafo].join("\n\n") }), t.env)
  t.restore()
  assert.match(t.sentMessages[0].text, /conservar tu texto/)
})

test("/editar fuerza el modo editor y /redactar el redactor", async () => {
  const t = setup()
  await handleJob(msg({ text: "/editar nota corta" }), t.env)
  await handleJob(msg({ text: "/redactar " + Array.from({ length: 300 }, () => "x").join(" ") }), t.env)
  t.restore()
  assert.match(t.sentMessages[0].text, /conservar tu texto/)
  assert.match(t.sentMessages[1].text, /redactar el artículo/)
})

test("comando sin contenido: pide el material y no llama a la IA", async () => {
  const t = setup()
  let aiCalls = 0
  await handleJob(msg({ text: "/redactar" }), { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)) })
  t.restore()
  assert.equal(t.sentMessages[0].text, REJECT_MESSAGES.empty)
  assert.equal(aiCalls, 0)
})

test("sin clave de IA solo confirma la recepcion", async () => {
  const t = setup()
  await handleJob(msg({ text: "ideas para un post" }), t.env)
  t.restore()
  assert.equal(t.sentMessages.length, 1)
})

test("con IA: manda el resumen con las marcas por confirmar", async () => {
  const t = setup()
  await handleJob(msg({ text: "ideas para un post" }), { ...t.env, ai: fakeAi(() => okMeta) })
  t.restore()
  assert.equal(t.sentMessages.length, 2)
  assert.match(t.sentMessages[1].text, /Borrador generado/)
  assert.match(t.sentMessages[1].text, /titulo-de-prueba/)
  assert.match(t.sentMessages[1].text, /\[CONFIRMAR: precio\]/)
})

test("fallo de IA: mensaje claro, sin credenciales y sin reintentos", async () => {
  const t = setup()
  const failing = fakeAi(() => {
    throw new AiError("La API de IA respondió con el código 529")
  })
  await handleJob(msg({ text: "ideas para un post" }), { ...t.env, ai: failing })
  t.restore()
  assert.match(t.sentMessages[1].text, /No pude generar el borrador/)
  assert.match(t.sentMessages[1].text, /529/)
})

test("error inesperado: mensaje generico que no expone el detalle", async () => {
  const t = setup()
  const boom = fakeAi(() => {
    throw new Error("secreto interno sk-ant-api03-ABCDEF")
  })
  await handleJob(msg({ text: "ideas para un post" }), { ...t.env, ai: boom })
  t.restore()
  assert.match(t.sentMessages[1].text, /error inesperado/)
  assert.ok(!t.sentMessages[1].text.includes("sk-ant"))
})

// ---------- 4.5: fotos sin texto ----------
const countingAi = () => {
  const requests: { user: string }[] = []
  const ai: AiClient = {
    generate: async (r: any) => {
      requests.push({ user: r.user })
      return okMeta as any
    },
  }
  return { ai, requests }
}

test("foto sola: se guarda, no llama a la IA y pide el texto", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  await handleJob(msg({ photo: photo("p1") }), { ...t.env, ai })
  t.restore()
  assert.equal(requests.length, 0)
  assert.equal(t.sentMessages.length, 1)
  assert.match(t.sentMessages[0].text, /Guardé 1 foto/)
  assert.ok(t.store.has("pending:42"))
  assert.equal(t.ttls.get("pending:42"), 15 * 60, "vence a los 15 minutos")
})

test("foto y luego texto: el borrador incluye la foto y se limpia lo guardado", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  const env = { ...t.env, ai }
  await handleJob(msg({ photo: photo("p1") }), env)
  await handleJob(msg({ text: "ideas para un post sobre excel" }), env)
  t.restore()
  assert.match(t.sentMessages[1].text, /1 foto\(s\)/)
  assert.equal(requests.length, 1)
  assert.match(requests[0].user, /Fotos adjuntas: 1/)
  assert.equal(t.store.has("pending:42"), false)
})

test("dos fotos sueltas y luego texto: se unen las dos", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  const env = { ...t.env, ai }
  await handleJob(msg({ photo: photo("p1") }), env)
  await handleJob(msg({ photo: photo("p2") }), env)
  assert.match(t.sentMessages[1].text, /Guardé 2 foto/)
  await handleJob(msg({ text: "ideas para un post sobre excel" }), env)
  t.restore()
  assert.match(requests[0].user, /Fotos adjuntas: 2/)
})

test("album sin pie y luego texto: las fotos del album se unen al texto", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  const env = { ...t.env, ai }
  for (const id of ["a", "b", "c"]) await handleJob(msg({ photo: photo(id), media_group_id: "G" }), env)
  await handleJob(t.queued[0].message, env)
  assert.match(t.sentMessages[0].text, /Guardé 3 foto/)
  await handleJob(msg({ text: "ideas del post" }), env)
  t.restore()
  assert.match(requests[0].user, /Fotos adjuntas: 3/)
})

test("comando sin contenido no consume las fotos guardadas", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  const env = { ...t.env, ai }
  await handleJob(msg({ photo: photo("p1") }), env)
  await handleJob(msg({ text: "/redactar" }), env)
  assert.equal(t.sentMessages[1].text, REJECT_MESSAGES.empty)
  assert.ok(t.store.has("pending:42"), "la foto sigue en espera")
  await handleJob(msg({ text: "/redactar ideas del post" }), env)
  t.restore()
  assert.match(requests[0].user, /Fotos adjuntas: 1/)
})

test("foto con pie de texto: borrador inmediato", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  await handleJob(msg({ photo: photo("p1"), caption: "mi texto sobre el proceso con excel" }), { ...t.env, ai })
  t.restore()
  assert.equal(requests.length, 1)
  assert.equal(t.store.has("pending:42"), false)
})

test("texto sin fotos guardadas (o ya vencidas): borrador sin fotos", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  await handleJob(msg({ text: "ideas para un post sobre excel" }), { ...t.env, ai })
  t.restore()
  assert.match(requests[0].user, /Fotos adjuntas: 0/)
})

test("las fotos en espera no se mezclan entre chats", async () => {
  const t = setup()
  const { ai, requests } = countingAi()
  const env = { ...t.env, ai }
  await handleJob(msg({ photo: photo("p1") }), env)
  await handleJob({ kind: "update", update: { message: { from: { id: 1 }, chat: { id: 99 }, text: "ideas para un post sobre excel" } } }, env)
  t.restore()
  assert.match(requests[0].user, /Fotos adjuntas: 0/)
  assert.ok(t.store.has("pending:42"))
})

test("hay un tope de fotos en espera", async () => {
  const t = setup()
  for (let i = 0; i < 12; i++) await handleJob(msg({ photo: photo(`p${i}`) }), t.env)
  t.restore()
  assert.equal(JSON.parse(t.store.get("pending:42")!).length, 8)
})

// ---------- 6.x: PR con vista previa ----------
import { fakeGithub, FAKE_TOKEN } from "./fake-github.ts"
import { GithubClient } from "./github.ts"
import type { PublishDeps } from "./publish.ts"

function withGithub(fail?: Parameters<typeof fakeGithub>[0]) {
  const g = fakeGithub(fail)
  let downloads = 0
  const publishDeps: PublishDeps = {
    gh: g.gh,
    download: async () => (downloads++, new Uint8Array([1, 2, 3])),
    netlifySite: "mi-sitio",
  }
  return { ...g, publishDeps, downloads: () => downloads }
}

test("con GitHub: crea el PR y manda enlaces, vista previa y botones", async () => {
  const t = setup()
  const g = withGithub()
  await handleJob(msg({ text: "ideas para un post" }), { ...t.env, ai: fakeAi(() => okMeta), publishDeps: g.publishDeps })
  t.restore()
  const last: any = t.sentMessages.at(-1)
  assert.match(last.text, /Borrador listo para revisar/)
  assert.match(last.text, /https:\/\/github\.com\/o\/r\/pull\/42/)
  assert.match(last.text, /deploy-preview-42--mi-sitio\.netlify\.app\/blog\/titulo-de-prueba\//)
  const buttons = last.reply_markup.inline_keyboard[0].map((b: any) => [b.text, b.callback_data])
  assert.deepEqual(buttons, [
    ["Aprobar", "approve:42"],
    ["Editar", "edit:42"],
    ["Rechazar", "reject:42"],
  ])
  assert.ok(g.calls.some((c) => c.path === "/pulls"))
})

test("con datos por confirmar el PR queda como borrador y el chat lo dice", async () => {
  const t = setup()
  const g = withGithub()
  await handleJob(msg({ text: "ideas para un post sobre excel" }), { ...t.env, ai: fakeAi(() => okMeta), publishDeps: g.publishDeps })
  t.restore()
  assert.equal(g.calls.find((c) => c.path === "/pulls")!.body.draft, true)
  assert.match((t.sentMessages.at(-1) as any).text, /quedó como borrador/)
})

test("slug repetido con un archivo o una rama pendiente: se genera uno distinto", async () => {
  const t = setup()
  const g = withGithub()
  const dup = { ...okMeta, slug: "pendiente", body: "Cuerpo." }
  await handleJob(msg({ text: "ideas para un post sobre excel" }), { ...t.env, ai: fakeAi(() => dup), publishDeps: g.publishDeps })
  t.restore()
  assert.equal(g.calls.find((c) => c.path === "/pulls")!.body.head, "post/pendiente-2")
})

test("foto guardada y luego texto: la imagen viaja en el commit", async () => {
  const t = setup()
  const g = withGithub()
  const env = { ...t.env, ai: fakeAi(() => ({ ...okMeta, coverPhoto: 1, coverLabel: "Portada", photoAlts: ["Foto"], body: "Cuerpo." })), publishDeps: g.publishDeps }
  await handleJob(msg({ photo: photo("p1") }), env)
  await handleJob(msg({ text: "ideas del post" }), env)
  t.restore()
  const tree = g.calls.find((c) => c.path === "/git/trees")!.body
  assert.ok(tree.tree.some((e: any) => e.path === "public/images/posts/titulo-de-prueba-1.jpg"))
  assert.equal(g.downloads(), 1)
})

test("mas de 8 fotos: se usan 8, se avisa y no se descargan mas", async () => {
  const t = setup()
  const g = withGithub()
  const alts = Array(8).fill("alt")
  const body = alts.map((_, i) => `{{foto:${i + 1}}}`).join("\n\n")
  const env = { ...t.env, ai: fakeAi(() => ({ ...okMeta, body, coverPhoto: 1, coverLabel: "c", photoAlts: alts })), publishDeps: g.publishDeps }
  const photos12 = Array.from({ length: 12 }, (_, i) => ({ file_id: `f${i}`, file_size: 100 }))
  const { createDraft } = await import("./consumer.ts")
  await createDraft({ chatId: 42, text: "ideas para un post sobre excel", photos: photos12, youtubeIds: [] }, env)
  t.restore()
  assert.match(t.sentMessages[0].text, /primeras 8 fotos; descarté 4/)
  assert.equal(g.downloads(), 8)
})

test("falla de GitHub: mensaje claro, sin token y sin rama huerfana", async () => {
  const t = setup()
  const g = withGithub((m, p) => (p === "/pulls" ? { status: 500, message: "boom" } : undefined))
  await handleJob(msg({ text: "ideas para un post sobre excel" }), { ...t.env, ai: fakeAi(() => okMeta), publishDeps: g.publishDeps })
  t.restore()
  const last = (t.sentMessages.at(-1) as any).text
  assert.match(last, /No pude crear el PR/)
  assert.ok(!last.includes(FAKE_TOKEN))
  assert.ok(g.calls.some((c) => c.method === "DELETE"), "la rama se limpia")
})

test("falla de descarga de foto: se avisa y no se escribe nada en GitHub", async () => {
  const t = setup()
  const g = withGithub()
  const deps: PublishDeps = { ...g.publishDeps, download: async () => { throw new TelegramError("No se pudo descargar la foto de Telegram") } }
  await handleJob(msg({ photo: photo("p1"), caption: "ideas para un post sobre excel" }), { ...t.env, ai: fakeAi(() => ({ ...okMeta, coverPhoto: 1, coverLabel: "c", photoAlts: ["a"] })), publishDeps: deps })
  t.restore()
  assert.match((t.sentMessages.at(-1) as any).text, /No pude crear el PR: No se pudo descargar la foto/)
  assert.ok(!g.calls.some((c) => c.method !== "GET"), "ninguna escritura")
})

test("falla de la IA con GitHub configurado: no se crea PR ni rama", async () => {
  const t = setup()
  const g = withGithub()
  const failing = fakeAi(() => { throw new AiError("La API de IA respondió con el código 529") })
  await handleJob(msg({ text: "ideas para un post sobre excel" }), { ...t.env, ai: failing, publishDeps: g.publishDeps })
  t.restore()
  assert.match((t.sentMessages.at(-1) as any).text, /No pude generar el borrador/)
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

test("token de GitHub sin repo o sitio: error de configuracion claro", async () => {
  const t = setup()
  await handleJob(msg({ text: "ideas para un post sobre excel" }), { ...t.env, ai: fakeAi(() => okMeta), GITHUB_TOKEN: "x" })
  t.restore()
  assert.match((t.sentMessages.at(-1) as any).text, /GITHUB_REPO o NETLIFY_SITE/)
})

// ---------- 4.6: mensajes cortos ----------
import { SMALL_TALK_REPLY } from "./modes.ts"

test("saludo: responde la guia, no llama a la IA ni crea borrador", async () => {
  const t = setup()
  const g = withGithub()
  let aiCalls = 0
  await handleJob(msg({ text: "hola" }), { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)), publishDeps: g.publishDeps })
  t.restore()
  assert.equal(t.sentMessages.length, 1)
  assert.equal(t.sentMessages[0].text, SMALL_TALK_REPLY)
  assert.equal(aiCalls, 0)
  assert.equal(g.calls.length, 0)
})

test("pregunta al bot (con acento y signos): misma guia, sin IA", async () => {
  const t = setup()
  let aiCalls = 0
  for (const text of ["¿Quién eres?", "Quien eres?", "¿Qué haces?", "gracias!", "ok"]) {
    await handleJob(msg({ text }), { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)) })
  }
  t.restore()
  assert.equal(aiCalls, 0)
  assert.ok(t.sentMessages.every((m) => m.text === SMALL_TALK_REPLY))
  assert.equal(t.sentMessages.length, 5)
})

test("texto corto con fotos en espera: no consume las fotos", async () => {
  const t = setup()
  let aiCalls = 0
  const env = { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)) }
  await handleJob(msg({ photo: photo("p1") }), env)
  await handleJob(msg({ text: "hola" }), env)
  assert.equal(t.sentMessages[1].text, SMALL_TALK_REPLY)
  assert.ok(t.store.has("pending:42"), "la foto sigue en espera")
  assert.equal(aiCalls, 0)
  t.restore()
})

test("foto con pie corto ('hola'): se trata como foto sola y espera su texto", async () => {
  const t = setup()
  let aiCalls = 0
  await handleJob(msg({ photo: photo("p1"), caption: "hola" }), { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)) })
  t.restore()
  assert.match(t.sentMessages[0].text, /Guardé 1 foto/)
  assert.equal(aiCalls, 0)
})

test("una idea corta pero real (3+ palabras) si genera borrador", async () => {
  const t = setup()
  let aiCalls = 0
  await handleJob(msg({ text: "post sobre google maps" }), { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)) })
  t.restore()
  assert.equal(aiCalls, 1)
})

test("texto corto con /redactar si se procesa como material", async () => {
  const t = setup()
  let aiCalls = 0
  await handleJob(msg({ text: "/redactar hola" }), { ...t.env, ai: fakeAi(() => (aiCalls++, okMeta)) })
  t.restore()
  assert.equal(aiCalls, 1)
})
