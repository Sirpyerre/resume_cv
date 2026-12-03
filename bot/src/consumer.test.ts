import { test } from "node:test"
import assert from "node:assert/strict"
import type { AiClient } from "./ai.ts"
import { AiError } from "./ai.ts"
import { createDraft, handleJob, prKeyboard, type ConsumerEnv, type Job, type SessionApi } from "./consumer.ts"
import { fakeGithub, FAKE_TOKEN } from "./fake-github.ts"
import { REJECT_MESSAGES } from "./intake.ts"
import { MAX_PHOTOS_PER_POST } from "./limits.ts"
import { SMALL_TALK_REPLY, START_MESSAGE } from "./modes.ts"
import type { PublishDeps } from "./publish.ts"
import { applyOp, type Session } from "./session.ts"
import { TelegramError } from "./telegram.ts"

// ---------------------------------------------------------------- infraestructura de prueba
type Sent = { chat_id: number; text: string; reply_markup?: any }

function setup() {
  const sessionStore = new Map<number, Session | null>()
  let now = 1_000_000
  const sessions = (chatId: number): SessionApi => ({
    apply: async (op) => {
      const r = applyOp(sessionStore.get(chatId) ?? null, op, now)
      sessionStore.set(chatId, r.session)
      return r.result
    },
  })
  const sent: Sent[] = []
  const queued: { message: Job; delaySeconds?: number }[] = []
  const other: { method: string; body: any }[] = []
  const actions: any[] = []
  const real = globalThis.fetch
  globalThis.fetch = (async (url: string, init: RequestInit) => {
    const body = JSON.parse(String(init.body))
    if (String(url).endsWith("/sendChatAction")) actions.push(body)
    else if (String(url).endsWith("/sendMessage")) sent.push(body)
    else other.push({ method: String(url).split("/").pop()!, body })
    return new Response("{}")
  }) as typeof fetch
  let downloads = 0
  const env: ConsumerEnv = {
    TELEGRAM_BOT_TOKEN: "t",
    download: async () => (downloads++, new Uint8Array([1, 2, 3])),
    sessions,
    POST_QUEUE: {
      send: async (message: unknown, options?: { delaySeconds?: number }) => {
        queued.push({ message: message as Job, delaySeconds: options?.delaySeconds })
      },
    },
  }
  return {
    actions,
    env,
    sent,
    other,
    queued,
    sessionStore,
    downloads: () => downloads,
    tick: (ms: number) => (now += ms),
    restore: () => (globalThis.fetch = real),
    last: () => sent.at(-1)!,
  }
}
type T = ReturnType<typeof setup>

const CHAT = 42
const upd = (extra: Record<string, unknown>, chat = CHAT): Job => ({
  kind: "update",
  update: { message: { from: { id: 1 }, chat: { id: chat }, ...extra } },
})
const photo = (id: string, size = 1000) => [
  { file_id: `${id}-small`, file_size: 100 },
  { file_id: id, file_size: size },
]
const IDEAS = "ideas para un post sobre excel y reportes"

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
  body: "Cuerpo del post.",
}

/** IA simulada que registra cada peticion. */
function fakeAi(impl: (r: any) => unknown = () => okMeta) {
  const requests: any[] = []
  const ai: AiClient = {
    generate: async (r: any) => {
      requests.push(r)
      return impl(r) as any
    },
  }
  return { ai, requests }
}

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

async function send(t: T, env: ConsumerEnv, ...extras: Record<string, unknown>[]) {
  for (const e of extras) await handleJob(upd(e), env)
}
const say = (text: string) => ({ text })

// ---------------------------------------------------------------- rechazos de entrada
test("mensaje vacio, video, foto de mas de 20 MB y documentos: mensajes claros", async () => {
  const t = setup()
  await send(
    t,
    t.env,
    {},
    { video: { file_id: "v", file_size: 90 * 1024 * 1024 } },
    { photo: photo("big", 25 * 1024 * 1024) },
    { document: { file_id: "d" } },
  )
  t.restore()
  assert.deepEqual(
    t.sent.map((m) => m.text),
    [REJECT_MESSAGES.empty, REJECT_MESSAGES.video, REJECT_MESSAGES.too_large, REJECT_MESSAGES.unsupported],
  )
  assert.equal(t.sessionStore.size, 0, "nada se agrega a la sesion")
})

test("los botones (callback_query) se ignoran por ahora", async () => {
  const t = setup()
  await handleJob({ kind: "update", update: { callback_query: { from: { id: 1 } } } }, t.env)
  t.restore()
  assert.equal(t.sent.length, 0)
})

// ---------------------------------------------------------------- /start y filtros
test("/start responde la guia y no toca la sesion", async () => {
  const t = setup()
  await send(t, t.env, say("/start"))
  t.restore()
  assert.equal(t.sent[0].text, START_MESSAGE)
  assert.match(START_MESSAGE, /\/listo/)
  assert.equal(t.sessionStore.size, 0)
})

test("/start seguido de texto agrega ese texto en lugar de mostrar la guia", async () => {
  const t = setup()
  await send(t, t.env, say(`/start ${IDEAS}`))
  t.restore()
  assert.match(t.sent[0].text, /^Agregado\. Llevas 1 texto\(s\) y 0 foto\(s\)\./)
  assert.notEqual(t.sent[0].text, START_MESSAGE)
})

test("saludos y preguntas al bot reciben la guia y no se agregan", async () => {
  const t = setup()
  await send(t, t.env, say("hola"), say("¿Quién eres?"), say("gracias"), say("prueba"))
  t.restore()
  assert.ok(t.sent.every((m) => m.text === SMALL_TALK_REPLY))
  assert.equal(t.sessionStore.get(CHAT) ?? null, null)
})

// ---------------------------------------------------------------- acumulacion
test("cada aporte se confirma con los conteos y NO llama a la IA", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  await send(t, env, say(IDEAS), { photo: photo("p1") }, say("Otro parrafo con mas detalles del post."))
  t.restore()
  assert.match(t.sent[0].text, /Llevas 1 texto\(s\) y 0 foto\(s\)/)
  assert.match(t.sent[1].text, /Llevas 1 texto\(s\) y 1 foto\(s\)/)
  assert.match(t.sent[2].text, /Llevas 2 texto\(s\) y 1 foto\(s\)/)
  assert.match(t.sent[2].text, /\/listo/)
  assert.equal(requests.length, 0)
})

test("/listo: un unico borrador con todo, en orden, con las fotos en su lugar", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  await send(t, { ...t.env, ai }, say("Primer parrafo con las ideas del post."), { photo: photo("p1") }, say("Segundo parrafo despues de la foto."), say("/listo"))
  t.restore()
  assert.equal(requests.length, 1)
  assert.match(requests[0].user, /Primer parrafo[\s\S]*\{\{foto:1\}\}[\s\S]*Segundo parrafo/)
  assert.match(requests[0].user, /Fotos adjuntas: 1/)
})

test("texto primero y foto mucho despues (tu caso): mismo borrador sin importar el tiempo", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  await send(t, env, say(IDEAS))
  t.tick(2 * 60 * 60 * 1000) // 2 horas
  await send(t, env, { photo: photo("p1") }, say("/listo"))
  t.restore()
  assert.equal(requests.length, 1)
  assert.match(requests[0].user, /Fotos adjuntas: 1/)
})

test("foto con pie: la foto va primero y el pie queda como texto a continuacion", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  await send(t, { ...t.env, ai }, { photo: photo("p1"), caption: "Automatizando reportes de excel hoy" }, say("/listo"))
  t.restore()
  assert.match(requests[0].user, /\{\{foto:1\}\}\n\nAutomatizando reportes de excel hoy/)
})

test("album: no responde mientras llega, agenda un solo cierre y /listo espera", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  await send(t, env, say(IDEAS))
  t.sent.length = 0
  for (const id of ["a", "b", "c"]) await handleJob(upd({ photo: photo(id), media_group_id: "G" }), env)
  assert.equal(t.sent.length, 0)
  assert.equal(t.queued.length, 1)
  assert.equal(t.queued[0].message.kind, "flush-group")
  assert.ok((t.queued[0].delaySeconds ?? 0) > 0)

  await send(t, env, say("/listo"))
  assert.match(t.last().text, /llegando las fotos de un álbum/)
  assert.equal(requests.length, 0, "no se genero nada")

  await handleJob(t.queued[0].message, env)
  assert.match(t.last().text, /Agregado: álbum de 3 foto\(s\)/)
  await send(t, env, say("/listo"))
  t.restore()
  assert.match(requests[0].user, /Fotos adjuntas: 3/)
})

test("/cancelar descarta lo acumulado", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  await send(t, env, say(IDEAS), { photo: photo("p1") }, say("/cancelar"))
  assert.match(t.last().text, /Descarté 1 texto\(s\) y 1 foto\(s\)/)
  await send(t, env, say("/listo"))
  t.restore()
  assert.match(t.last().text, /Todavía no hay nada|No había nada acumulado/)
  assert.equal(requests.length, 0)
})

test("/listo sin material o con poco texto: avisa y conserva lo acumulado", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  await send(t, env, say("/listo"))
  assert.match(t.last().text, /Todavía no hay nada|No había nada acumulado/)
  await send(t, env, { photo: photo("p1") }, say("/listo"))
  assert.match(t.last().text, /Necesito un poco más de texto/)
  assert.equal(requests.length, 0)
  await send(t, env, say(IDEAS), say("/listo"))
  t.restore()
  assert.equal(requests.length, 1, "la foto acumulada antes no se perdio")
  assert.match(requests[0].user, /Fotos adjuntas: 1/)
})

test("sin IA configurada: /listo avisa y NO cierra la sesion", async () => {
  const t = setup()
  await send(t, t.env, say(IDEAS), say("/listo"))
  t.restore()
  assert.match(t.last().text, /no tengo la IA configurada/)
  assert.equal(t.sessionStore.get(CHAT)?.segments.length, 1)
})

// ---------------------------------------------------------------- posts consecutivos
test("tras /listo se puede escribir otro post de inmediato, sin mezclar contenido", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  await send(t, env, say("Primer post sobre excel y sus reportes mensuales."), { photo: photo("p1") }, say("/listo"))
  assert.match(t.last().text, /Ya puedes empezar el siguiente post/)
  await send(t, env, say("Segundo post sobre sitios web para dentistas."), say("/listo"))
  t.restore()
  assert.equal(requests.length, 2)
  assert.ok(!requests[1].user.includes("excel"), "el segundo post no arrastra el primero")
  assert.match(requests[1].user, /Fotos adjuntas: 0/)
})

// ---------------------------------------------------------------- modo
test("/editar fija el modo editor; /redactar el redactor", async () => {
  const t = setup()
  const a = fakeAi(() => ({ ...okMeta, suggestions: [] }))
  await send(t, { ...t.env, ai: a.ai }, say("/editar"), say("Texto completo del autor que debe conservarse tal cual."), say("/listo"))
  assert.match(t.sent.find((m) => m.text.startsWith("Recibido"))!.text, /conservar tu texto/)
  assert.equal(a.requests[0].model, "claude-haiku-5-5", "el editor usa el modelo economico")

  const t2 = setup()
  const b = fakeAi()
  await send(t2, { ...t2.env, ai: b.ai }, say("/redactar " + IDEAS), say("/listo"))
  t.restore()
  t2.restore()
  assert.match(t2.sent.find((m) => m.text.startsWith("Recibido"))!.text, /redactar el artículo/)
  assert.equal(b.requests[0].model, "claude-sonnet-5-5")
})

test("sin comando: texto largo y estructurado -> editor", async () => {
  const t = setup()
  const a = fakeAi(() => ({ ...okMeta, suggestions: [] }))
  const parrafo = Array.from({ length: 60 }, (_, i) => `palabra${i}`).join(" ")
  await send(t, { ...t.env, ai: a.ai }, say(`${parrafo}\n\n${parrafo}\n\n${parrafo}\n\n${parrafo}`), say("/listo"))
  t.restore()
  assert.match(t.sent.find((m) => m.text.startsWith("Recibido"))!.text, /conservar tu texto/)
})

test("las fotos no cuentan como parrafos al detectar el modo", async () => {
  const t = setup()
  const a = fakeAi()
  const env = { ...t.env, ai: a.ai }
  await send(t, env, say(IDEAS), { photo: photo("a") }, { photo: photo("b") }, { photo: photo("c") }, { photo: photo("d") }, say("/listo"))
  t.restore()
  assert.match(t.sent.find((m) => m.text.startsWith("Recibido"))!.text, /redactar el artículo/)
})

// ---------------------------------------------------------------- tope de fotos
test("mas de 8 fotos: se avisa al agregar, se usan 8 y no se descargan mas", async () => {
  const t = setup()
  const g = withGithub()
  const alts = Array(MAX_PHOTOS_PER_POST).fill("alt")
  const body = alts.map((_, i) => `{{foto:${i + 1}}}`).join("\n\n")
  const { ai } = fakeAi(() => ({ ...okMeta, body, coverPhoto: 1, coverLabel: "c", photoAlts: alts }))
  const env = { ...t.env, ai, publishDeps: g.publishDeps }
  await send(t, env, say(IDEAS))
  for (let i = 0; i < MAX_PHOTOS_PER_POST + 2; i++) await send(t, env, { photo: photo(`p${i}`) })
  assert.match(t.last().text, /Solo caben 8 fotos/)
  await send(t, env, say("/listo"))
  t.restore()
  assert.match(t.sent.find((m) => m.text.startsWith("Recibido"))!.text, /descarté 2/)
  assert.equal(g.downloads(), MAX_PHOTOS_PER_POST)
})

// ---------------------------------------------------------------- PR
test("con GitHub: crea el PR y manda enlaces, vista previa y botones", async () => {
  const t = setup()
  const g = withGithub()
  const { ai } = fakeAi()
  await send(t, { ...t.env, ai, publishDeps: g.publishDeps }, say(IDEAS), say("/listo"))
  t.restore()
  const last = t.last()
  assert.match(last.text, /Borrador listo/)
  assert.doesNotMatch(last.text, /github|PR #/i)
  assert.match(last.text, /deploy-preview-42--mi-sitio\.netlify\.app\/blog\/titulo-de-prueba\//)
  assert.deepEqual(last.reply_markup, prKeyboard(42))
  assert.deepEqual(
    last.reply_markup.inline_keyboard[0].map((b: any) => b.callback_data),
    ["approve:42", "edit:42", "reject:42"],
  )
})

test("con datos por confirmar el PR queda como borrador y el chat lo dice", async () => {
  const t = setup()
  const g = withGithub()
  const { ai } = fakeAi(() => ({ ...okMeta, body: "Cuesta [CONFIRMAR: precio]." }))
  await send(t, { ...t.env, ai, publishDeps: g.publishDeps }, say(IDEAS), say("/listo"))
  t.restore()
  assert.equal(g.calls.find((c) => c.path === "/pulls")!.body.draft, true)
  assert.match(t.last().text, /falta confirmar/i)
})

test("slug repetido con un archivo o una rama pendiente: se genera uno distinto", async () => {
  const t = setup()
  const g = withGithub()
  const { ai } = fakeAi(() => ({ ...okMeta, slug: "pendiente" }))
  await send(t, { ...t.env, ai, publishDeps: g.publishDeps }, say(IDEAS), say("/listo"))
  t.restore()
  assert.equal(g.calls.find((c) => c.path === "/pulls")!.body.head, "post/pendiente-2")
})

test("las fotos viajan en el commit", async () => {
  const t = setup()
  const g = withGithub()
  const { ai } = fakeAi(() => ({
    ...okMeta,
    coverPhoto: 1,
    coverLabel: "Portada",
    photoAlts: ["Portada", "Detalle"],
    body: "Intro.\n\n{{foto:2}}\n\nFin.",
  }))
  await send(t, { ...t.env, ai, publishDeps: g.publishDeps }, say(IDEAS), { photo: photo("p1") }, say("Texto entre las dos fotos del post."), { photo: photo("p2") }, say("/listo"))
  t.restore()
  const tree = g.calls.find((c) => c.path === "/git/trees")!.body
  const paths = tree.tree.map((e: any) => e.path)
  assert.ok(paths.includes("public/images/posts/titulo-de-prueba-1.jpg"))
  assert.ok(paths.includes("public/images/posts/titulo-de-prueba-2.jpg"))
  assert.equal(g.downloads(), 2)
})

// ---------------------------------------------------------------- fallos y restauracion
test("falla de la IA: se avisa, no se crea PR y el material vuelve a la sesion", async () => {
  const t = setup()
  const g = withGithub()
  let fail = true
  const { ai } = fakeAi(() => {
    if (fail) throw new AiError("La API de IA respondió con el código 529")
    return okMeta
  })
  const env = { ...t.env, ai, publishDeps: g.publishDeps }
  await send(t, env, say(IDEAS), { photo: photo("p1") }, say("/listo"))
  const texts = t.sent.map((m) => m.text)
  assert.ok(texts.some((x) => /No pude preparar el borrador/.test(x)))
  assert.match(t.last().text, /sigue guardado/)
  assert.ok(!g.calls.some((c) => c.method !== "GET"), "ninguna escritura en GitHub")

  fail = false
  await send(t, env, say("/listo"))
  t.restore()
  assert.match(t.last().text, /Borrador listo/)
})

test("falla de GitHub: mensaje claro, sin token, rama limpiada y material restaurado", async () => {
  const t = setup()
  const g = withGithub((m, p) => (p === "/pulls" ? { status: 500, message: "boom" } : undefined))
  const { ai } = fakeAi()
  await send(t, { ...t.env, ai, publishDeps: g.publishDeps }, say(IDEAS), say("/listo"))
  t.restore()
  const all = t.sent.map((m) => m.text).join("\n")
  assert.match(all, /No pude guardar el borrador/)
  assert.ok(!all.includes(FAKE_TOKEN))
  assert.ok(g.calls.some((c) => c.method === "DELETE"), "la rama se limpia")
  assert.match(t.last().text, /sigue guardado/)
})

test("falla de descarga de foto: se avisa y no se escribe nada en GitHub", async () => {
  const t = setup()
  const g = withGithub()
  const deps: PublishDeps = {
    ...g.publishDeps,
    download: async () => {
      throw new TelegramError("No se pudo descargar la foto de Telegram")
    },
  }
  const { ai } = fakeAi(() => ({ ...okMeta, coverPhoto: 1, coverLabel: "c", photoAlts: ["a"] }))
  await send(t, { ...t.env, ai, publishDeps: deps }, say(IDEAS), { photo: photo("p1") }, say("/listo"))
  t.restore()
  // La descarga ocurre antes de llamar a la IA: si falla, no se gasta IA ni se escribe en GitHub.
  assert.ok(t.sent.some((m) => /No pude preparar el borrador/.test(m.text)))
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

test("si ya empezaste otro post mientras fallaba el anterior, no se mezclan: aviso claro", async () => {
  const t = setup()
  const { ai } = fakeAi(() => {
    // Mientras la IA "tarda", llega el primer mensaje del post siguiente.
    t.sessionStore.set(CHAT, { segments: [{ t: "text", text: "post nuevo ya empezado" }], updatedAt: 1_000_000 })
    throw new AiError("La API de IA respondió con el código 529")
  })
  await send(t, { ...t.env, ai }, say(IDEAS), say("/listo"))
  t.restore()
  assert.match(t.last().text, /No pude recuperar tu material/)
  assert.equal(t.sessionStore.get(CHAT)?.segments.length, 1, "el post nuevo queda intacto")
})

test("error inesperado: mensaje generico que no expone el detalle", async () => {
  const t = setup()
  const { ai } = fakeAi(() => {
    throw new Error("secreto interno sk-ant-api03-ABCDEF")
  })
  await send(t, { ...t.env, ai }, say(IDEAS), say("/listo"))
  t.restore()
  const all = t.sent.map((m) => m.text).join("\n")
  assert.match(all, /No pude preparar el borrador/)
  assert.ok(!all.includes("sk-ant"))
})

test("token de GitHub sin repo o sitio: error de configuracion claro y material conservado", async () => {
  const t = setup()
  const { ai } = fakeAi()
  await send(t, { ...t.env, ai, GITHUB_TOKEN: "x" }, say(IDEAS), say("/listo"))
  t.restore()
  assert.ok(t.sent.some((m) => /No pude preparar el borrador/.test(m.text)))
  assert.match(t.last().text, /sigue guardado/)
})

test("createDraft sin texto ni fotos devuelve false", async () => {
  const t = setup()
  const ok = await createDraft({ chatId: CHAT, text: "  ", photos: [], youtubeIds: [] }, t.env)
  t.restore()
  assert.equal(ok, false)
})

// ---------------------------------------------------------------- reintentos de la cola
test("si la cola reintenta un mensaje (fallo despues de guardarlo), no se duplica el aporte", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  const env = { ...t.env, ai }
  const job = upd({ message_id: 77, text: IDEAS })
  await handleJob(job, env)
  await handleJob(job, env) // reintento
  await handleJob(job, env) // otro reintento
  await send(t, env, say("/listo"))
  t.restore()
  assert.equal(requests.length, 1)
  assert.equal(requests[0].user.split(IDEAS).length - 1, 1, "el texto aparece una sola vez")
  // Cada reintento vuelve a confirmar (la confirmacion anterior pudo no llegar).
  assert.equal(t.sent.filter((m) => m.text.startsWith("Agregado")).length, 3)
})

// ---------------------------------------------------------------- fotos para el modelo
test("las fotos se descargan UNA sola vez: van al modelo y se reutilizan en el commit", async () => {
  const t = setup()
  const g = withGithub()
  const { ai, requests } = fakeAi(() => ({
    ...okMeta,
    coverPhoto: 1,
    coverLabel: "Un escritorio con una laptop",
    photoAlts: ["Laptop con una hoja de calculo", "Tablet con un inventario"],
    body: "Intro.\n\n{{foto:2}}\n\nFin.",
  }))
  const env = { ...t.env, ai, publishDeps: g.publishDeps }
  await send(t, env, say(IDEAS), { photo: photo("p1") }, { photo: photo("p2") }, say("/listo"))
  t.restore()
  assert.equal(g.downloads(), 2, "dos fotos, dos descargas (no cuatro)")
  assert.equal(requests[0].images.length, 2)
  assert.equal(requests[0].images[0].mediaType, "image/jpeg")
  assert.ok(requests[0].images[0].data.length > 0)
  const blobs = g.calls.filter((c) => c.path === "/git/blobs")
  assert.equal(blobs.length, 2)
  assert.ok(!t.sent.map((m) => m.text).join("\n").includes("describir foto"), "ya no quedan marcas de foto")
})

test("sin fotos no se descarga nada ni se mandan imagenes al modelo", async () => {
  const t = setup()
  const { ai, requests } = fakeAi()
  await send(t, { ...t.env, ai }, say(IDEAS), say("/listo"))
  t.restore()
  assert.equal(t.downloads(), 0)
  assert.equal(requests[0].images?.length ?? 0, 0)
})

test("tu texto real, con pedidos al bot, se trata como ideas (redactor) y no como texto final", async () => {
  const t = setup()
  const { ai } = fakeAi()
  const parrafo = "Una tarea que consistia basicamente en comparar dos archivos de excel para dar el resultado. ".repeat(3)
  const texto = `Escribe un post acerca pasar de excel a un proceso automatizado.\n\n${parrafo}\n\n${parrafo}\n\nCerraría con un llamado ligado al problema del artículo.`
  await send(t, { ...t.env, ai }, say(texto), { photo: photo("p1"), caption: "Usa la primera imagen como portada" }, say("/listo"))
  t.restore()
  assert.match(t.sent.find((m) => m.text.startsWith("Recibido"))!.text, /redactar el artículo/)
})

// ---------------------------------------------------------------- botones Aprobar / Editar / Rechazar
import { serializeFrontmatter } from "./post-file.ts"

const POST_PATH = "src/content/blog/mi-post.md"
const postMd = (body: string) =>
  `${serializeFrontmatter({
    title: "Titulo del post",
    seoTitle: "SEO",
    date: "2026-11-30",
    description: "Desc corta.",
    slug: "mi-post",
    language: "es",
    categories: ["PyMEs"],
    tags: ["a"],
    featured: false,
  })}\n\n${body}\n`

function withPr(body: string, pull: Record<string, unknown> = {}) {
  const files: Record<string, string> = { [POST_PATH]: postMd(body) }
  const g = fakeGithub(undefined, { pulls: { 7: { head: "post/mi-post", ...pull } }, files })
  const publishDeps: PublishDeps = { gh: g.gh, download: async () => new Uint8Array([1, 2, 3]), netlifySite: "mi-sitio" }
  return { ...g, files, publishDeps }
}
const cb = (data: string, id = "cb1"): Job => ({
  kind: "update",
  update: { callback_query: { id, from: { id: 1 }, data, message: { message_id: 500, chat: { id: CHAT } } } },
})
const SITE = "https://pedrorojas.lat"
const revisionMeta = (over: Record<string, unknown> = {}) => ({
  title: "Titulo del post",
  seoTitle: "SEO",
  description: "Desc corta.",
  categories: ["PyMEs"],
  tags: ["a"],
  coverPhoto: null,
  coverLabel: "",
  photoAlts: [],
  body: "Cuerpo revisado.",
  ...over,
})

test("Aprobar: fusiona, confirma con la URL final, quita los botones y responde al boton", async () => {
  const t = setup()
  const g = withPr("Cuerpo limpio.")
  await handleJob(cb("approve:7"), { ...t.env, publishDeps: g.publishDeps, SITE_URL: SITE })
  t.restore()
  assert.match(t.last().text, /¡Publicado!/)
  assert.match(t.last().text, /https:\/\/pedrorojas\.lat\/blog\/mi-post\//)
  assert.ok(g.calls.some((c) => c.method === "PUT" && c.path === "/pulls/7/merge"))
  assert.deepEqual(t.other.map((o) => o.method), ["answerCallbackQuery", "editMessageReplyMarkup"])
  assert.equal(t.other[0].body.callback_query_id, "cb1")
  assert.deepEqual(t.other[1].body.reply_markup, { inline_keyboard: [] })
  assert.ok(t.actions.length >= 1 && t.actions[0].action === "typing", "muestra 'escribiendo…' mientras publica")
})

test("Aprobar con datos por confirmar: no publica, los lista y deja los botones", async () => {
  const t = setup()
  const g = withPr("Cuesta [CONFIRMAR: precio].", { draft: true })
  await handleJob(cb("approve:7"), { ...t.env, publishDeps: g.publishDeps, SITE_URL: SITE })
  t.restore()
  assert.match(t.last().text, /falta confirmar 1 dato/)
  assert.match(t.last().text, /\[CONFIRMAR: precio\]/)
  assert.match(t.last().text, /Editar/)
  assert.ok(!g.calls.some((c) => c.method === "PUT"))
  assert.ok(!t.other.some((o) => o.method === "editMessageReplyMarkup"), "los botones siguen disponibles")
})

test("Aprobar o Rechazar un borrador ya cerrado: avisa que ya no esta activo y no hace nada", async () => {
  const t = setup()
  const g = withPr("x", { state: "closed" })
  const env = { ...t.env, publishDeps: g.publishDeps, SITE_URL: SITE }
  await handleJob(cb("approve:7"), env)
  await handleJob(cb("reject:7"), env)
  t.restore()
  const msgs = t.sent.map((m) => m.text)
  assert.equal(msgs.length, 2)
  assert.ok(msgs.every((m) => /ya no está activo/.test(m)))
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

test("pulsar dos veces Aprobar: la segunda ya no hace nada (el PR quedo fusionado)", async () => {
  const t = setup()
  const g = withPr("Cuerpo limpio.")
  const env = { ...t.env, publishDeps: g.publishDeps, SITE_URL: SITE }
  await handleJob(cb("approve:7"), env)
  // Simula el estado real de GitHub tras la fusion.
  const g2 = fakeGithub(undefined, { pulls: { 7: { head: "post/mi-post", merged: true, state: "closed" } }, files: g.files })
  await handleJob(cb("approve:7", "cb2"), { ...env, publishDeps: { ...g.publishDeps, gh: g2.gh } })
  t.restore()
  assert.match(t.last().text, /ya no está activo/)
  assert.ok(!g2.calls.some((c) => c.method !== "GET"))
})

test("Rechazar: cierra el PR, borra la rama y no publica nada", async () => {
  const t = setup()
  const g = withPr("x")
  await handleJob(cb("reject:7"), { ...t.env, publishDeps: g.publishDeps })
  t.restore()
  assert.match(t.last().text, /Descartado\. No se publicó nada/)
  assert.ok(g.calls.some((c) => c.method === "PATCH" && c.body?.state === "closed"))
  assert.ok(!g.calls.some((c) => c.method === "PUT"))
})

test("boton desconocido o sin PR numerico: se responde y no se toca GitHub", async () => {
  const t = setup()
  const g = withPr("x")
  const env = { ...t.env, publishDeps: g.publishDeps }
  await handleJob(cb("borrar-todo:7"), env)
  await handleJob(cb("approve:abc"), env)
  t.restore()
  assert.equal(g.calls.length, 0)
  assert.equal(t.sent.length, 0)
  assert.equal(t.other.filter((o) => o.method === "answerCallbackQuery").length, 2, "siempre se quita el 'cargando'")
})

test("sin GitHub configurado los botones avisan", async () => {
  const t = setup()
  await handleJob(cb("approve:7"), t.env)
  t.restore()
  assert.match(t.last().text, /no está configurada la publicación/)
})

test("error de GitHub al pulsar: se responde al boton primero y el mensaje no filtra el token", async () => {
  const t = setup()
  const g = fakeGithub((m, p) => (p === "/pulls/7" ? { status: 500, message: "boom" } : undefined), { pulls: { 7: {} } })
  const publishDeps: PublishDeps = { gh: g.gh, download: async () => new Uint8Array(), netlifySite: "s" }
  await handleJob(cb("approve:7"), { ...t.env, publishDeps })
  t.restore()
  assert.equal(t.other[0].method, "answerCallbackQuery")
  assert.match(t.last().text, /No pude publicar/)
  assert.ok(!t.last().text.includes(FAKE_TOKEN))
})

// ---------------------------------------------------------------- Editar
test("Editar: abre el modo edicion; los mensajes siguientes son los cambios y /listo los aplica al mismo PR", async () => {
  const t = setup()
  const g = withPr("Parrafo uno con varias palabras.")
  const { ai, requests } = fakeAi(() => revisionMeta({ body: "Parrafo uno con varias palabras.\n\nSe agrego esto." }))
  const env = { ...t.env, ai, publishDeps: g.publishDeps, SITE_URL: SITE }

  await handleJob(cb("edit:7"), env)
  assert.match(t.last().text, /qué quieres cambiar/)
  assert.equal(t.sessionStore.get(CHAT)?.editPr, 7)

  await send(t, env, say("Agrega un parrafo al final que diga que se agrego esto."), say("/listo"))
  assert.match(t.sent.find((m) => m.text.startsWith("Recibido"))!.text, /Aplicando tus cambios/)
  const last = t.last()
  assert.match(last.text, /apliqué tus cambios/)
  assert.match(last.text, /deploy-preview-7--mi-sitio\.netlify\.app\/blog\/mi-post\//)
  assert.match(last.text, /No falta nada por confirmar/)
  assert.deepEqual(last.reply_markup, prKeyboard(7))
  assert.equal(requests.length, 1)
  assert.equal(t.sessionStore.get(CHAT) ?? null, null, "la sesion vuelve a quedar libre")
  assert.ok(!g.calls.some((c) => c.path === "/git/refs" && c.method === "POST"), "no crea otra rama")
  t.restore()
})

test("Editar con fotos nuevas: se agregan al PR existente", async () => {
  const t = setup()
  const g = withPr("Parrafo uno con varias palabras.")
  const { ai } = fakeAi(() => revisionMeta({ coverPhoto: 1, coverLabel: "Portada", photoAlts: ["Una foto"], body: "Parrafo uno con varias palabras." }))
  const env = { ...t.env, ai, publishDeps: g.publishDeps, SITE_URL: SITE }
  await handleJob(cb("edit:7"), env)
  await send(t, env, { photo: photo("p1") }, say("Usa esta foto como portada del post."), say("/listo"))
  t.restore()
  const tree = g.calls.find((c) => c.path === "/git/trees")!.body.tree
  assert.ok(tree.some((e: any) => e.path === "public/images/posts/mi-post-1.jpg"))
})

test("Editar con un post nuevo a medio escribir: se pide terminarlo antes", async () => {
  const t = setup()
  const g = withPr("x")
  const env = { ...t.env, publishDeps: g.publishDeps }
  await send(t, env, say(IDEAS))
  await handleJob(cb("edit:7"), env)
  t.restore()
  assert.match(t.last().text, /Tienes un post en curso/)
  assert.equal(t.sessionStore.get(CHAT)?.editPr, undefined)
})

test("Editar un borrador ya cerrado: no entra en modo edicion", async () => {
  const t = setup()
  const g = withPr("x", { merged: true, state: "closed" })
  await handleJob(cb("edit:7"), { ...t.env, publishDeps: g.publishDeps })
  t.restore()
  assert.match(t.last().text, /ya no está activo/)
  assert.equal(t.sessionStore.get(CHAT) ?? null, null)
})

test("/cancelar en modo edicion sale sin cambiar nada", async () => {
  const t = setup()
  const g = withPr("x")
  const env = { ...t.env, publishDeps: g.publishDeps }
  await handleJob(cb("edit:7"), env)
  await send(t, env, say("/cancelar"))
  t.restore()
  assert.match(t.last().text, /salí de la edición/)
  assert.equal(t.sessionStore.get(CHAT) ?? null, null)
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

test("si falla la IA al editar: se avisa, no se escribe y el material sigue en modo edicion para reintentar", async () => {
  const t = setup()
  const g = withPr("Parrafo uno con varias palabras.")
  let fail = true
  const { ai } = fakeAi(() => {
    if (fail) throw new AiError("La API de IA respondió con el código 529")
    return revisionMeta({ body: "Parrafo cambiado con varias palabras." })
  })
  const env = { ...t.env, ai, publishDeps: g.publishDeps, SITE_URL: SITE }
  await handleJob(cb("edit:7"), env)
  await send(t, env, say("Cambia el parrafo por otro distinto."), say("/listo"))
  assert.ok(t.sent.some((m) => /No pude aplicar los cambios/.test(m.text)))
  assert.match(t.last().text, /sigue guardado/)
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
  assert.equal(t.sessionStore.get(CHAT)?.editPr, 7, "sigue en modo edicion")

  fail = false
  await send(t, env, say("/listo"))
  t.restore()
  assert.match(t.last().text, /apliqué tus cambios/)
})

// ---------------------------------------------------------------- ciclo completo
test("ciclo completo: Aprobar se bloquea por [CONFIRMAR], Editar lo resuelve y Aprobar publica", async () => {
  const t = setup()
  const g = withPr("Parrafo uno.\n\nCuesta [CONFIRMAR: precio].", { draft: true })
  const { ai } = fakeAi(() => revisionMeta({ body: "Parrafo uno.\n\nCuesta 100 pesos." }))
  const env = { ...t.env, ai, publishDeps: g.publishDeps, SITE_URL: SITE }

  await handleJob(cb("approve:7"), env)
  assert.match(t.last().text, /Aún no lo publico/)
  assert.ok(!g.calls.some((c) => c.method === "PUT"))

  await handleJob(cb("edit:7"), env)
  await send(t, env, say("El precio es 100 pesos, ponlo en lugar de la marca."), say("/listo"))
  assert.match(t.last().text, /No falta nada por confirmar/)

  // El commit del bot es lo que ahora hay en la rama.
  const posted = g.calls.find((c) => c.path === "/git/trees")!.body.tree[0].content as string
  assert.ok(!posted.includes("[CONFIRMAR"))
  g.files[POST_PATH] = posted

  await handleJob(cb("approve:7", "cb9"), env)
  t.restore()
  assert.match(t.last().text, /¡Publicado!/)
  assert.ok(g.calls.some((c) => c.method === "PUT" && c.path === "/pulls/7/merge"))
  assert.ok(g.calls.some((c) => c.path === "https://api.github.com/graphql"), "el PR en borrador se marca listo antes de fusionar")
})

test("los mensajes al usuario no usan jerga tecnica", async () => {
  const M = await import("./messages.ts")
  const texts = [
    ...Object.values(M.MSG),
    M.rateLimited(5), M.editCancelled(), M.nothingToDiscard(), M.discarded(1, 1), M.tooLittleText(3, 0),
    M.editBlocked(1, 1), M.editMode(), M.editReceived(), M.published("https://x.test/"), M.rejected(),
    M.blockedByMarks(["a"]), M.failed("publicar"), M.editApplied("https://x.test/", ["a"], []),
    ...M.draftReady("https://x.test/", true), START_MESSAGE,
  ]
  const banned = /\b(PR|pull request|github|netlify|deploy|merge|slug|frontmatter|commit|rama)\b|fusion/i
  for (const t of texts) assert.doesNotMatch(t, banned, t)
})
