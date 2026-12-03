import { test } from "node:test"
import assert from "node:assert/strict"
import { applyOp, compile, type Op, type OpResult, type Session } from "./session.ts"
import { MAX_PHOTOS_PER_POST, SESSION_TTL_SECONDS } from "./limits.ts"

/** Simula el almacenamiento del DO: una sesion por chat y reloj controlable. */
function box() {
  let s: Session | null = null
  let now = 1_000_000
  return {
    apply(op: Op): OpResult {
      const r = applyOp(s, op, now)
      s = r.session
      return r.result
    },
    tick(ms: number) {
      now += ms
    },
    get session() {
      return s
    },
  }
}

const photo = (id: string) => ({ file_id: id, file_size: 1000 })
const IDEAS = "ideas para un post sobre excel y reportes"

test("acumula texto, foto y texto: el orden define la posicion de la foto", () => {
  const b = box()
  b.apply({ type: "text", text: "Primer parrafo con las ideas principales del post." })
  b.apply({ type: "photo", photo: photo("p1") })
  b.apply({ type: "text", text: "Segundo parrafo despues de la foto." })
  const r = b.apply({ type: "close" })
  assert.equal(r.kind, "closed")
  if (r.kind !== "closed") return
  assert.equal(r.text, "Primer parrafo con las ideas principales del post.\n\n{{foto:1}}\n\nSegundo parrafo despues de la foto.")
  assert.deepEqual(r.photos.map((p) => p.file_id), ["p1"])
})

test("texto primero y fotos despues (tu caso): todo cae en el mismo borrador, sin importar el tiempo", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS })
  b.tick(10 * 60 * 1000) // 10 minutos despues
  b.apply({ type: "photo", photo: photo("p1") })
  b.tick(3 * 60 * 60 * 1000) // 3 horas despues
  b.apply({ type: "photo", photo: photo("p2") })
  const r = b.apply({ type: "close" })
  assert.equal(r.kind, "closed")
  if (r.kind === "closed") {
    assert.equal(r.photos.length, 2)
    assert.equal(r.text, `${IDEAS}\n\n{{foto:1}}\n\n{{foto:2}}`)
  }
})

test("cada aporte devuelve los conteos acumulados", () => {
  const b = box()
  const r1 = b.apply({ type: "text", text: IDEAS })
  const r2 = b.apply({ type: "photo", photo: photo("p1") })
  assert.equal(r1.kind, "added")
  assert.equal(r2.kind, "added")
  if (r2.kind === "added") assert.deepEqual(r2.counts, { texts: 1, photos: 1, words: 8 })
})

test("al cerrar la sesion queda vacia y el siguiente post es independiente", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS })
  b.apply({ type: "close" })
  assert.equal(b.session, null)
  b.apply({ type: "text", text: "otro post distinto sobre sitios web" })
  b.apply({ type: "photo", photo: photo("nueva") })
  const r = b.apply({ type: "close" })
  assert.equal(r.kind, "closed")
  if (r.kind === "closed") {
    assert.ok(!r.text.includes("excel"))
    assert.deepEqual(r.photos.map((p) => p.file_id), ["nueva"])
  }
})

test("cerrar sin material: bloqueado", () => {
  const b = box()
  const r = b.apply({ type: "close" })
  assert.deepEqual(r.kind === "blocked" && r.reason, "empty")
})

test("solo fotos o muy poco texto: no cierra y conserva lo acumulado", () => {
  const b = box()
  b.apply({ type: "photo", photo: photo("p1") })
  let r = b.apply({ type: "close" })
  assert.equal(r.kind === "blocked" && r.reason, "insufficient")
  assert.equal(b.session?.segments.length, 1, "la foto sigue ahi")
  b.apply({ type: "text", text: "tres palabras bastan" })
  r = b.apply({ type: "close" })
  assert.equal(r.kind, "closed")
})

test("album: se acumula, bloquea el cierre mientras llega y ocupa su lugar en el orden", () => {
  const b = box()
  b.apply({ type: "text", text: "Texto antes del album con varias palabras." })
  const first = b.apply({ type: "album-part", id: "A", photo: photo("a1"), caption: "pie del album completo" })
  const second = b.apply({ type: "album-part", id: "A", photo: photo("a2") })
  b.apply({ type: "text", text: "Texto despues del album, llego antes de que terminara." })
  assert.equal(first.kind === "album-part" && first.firstPart, true)
  assert.equal(second.kind === "album-part" && second.firstPart, false)

  const blocked = b.apply({ type: "close" })
  assert.equal(blocked.kind === "blocked" && blocked.reason, "album_pending")

  const done = b.apply({ type: "album-done", id: "A" })
  assert.equal(done.kind === "album-done" && done.albumPhotos, 2)

  const r = b.apply({ type: "close" })
  assert.equal(r.kind, "closed")
  if (r.kind === "closed") {
    // El album queda donde empezo a llegar, aunque el texto siguiente llegara antes de cerrarse.
    assert.equal(
      r.text,
      "Texto antes del album con varias palabras.\n\n{{foto:1}}\n\n{{foto:2}}\n\npie del album completo\n\nTexto despues del album, llego antes de que terminara.",
    )
  }
})

test("album-done de un album inexistente (cancelado o cerrado): no hace nada", () => {
  const b = box()
  const r = b.apply({ type: "album-done", id: "X" })
  assert.equal(r.kind === "album-done" && r.found, false)
})

test("un pie de album que es un saludo se descarta", () => {
  const b = box()
  b.apply({ type: "album-part", id: "A", photo: photo("a1"), caption: "hola" })
  b.apply({ type: "album-done", id: "A" })
  b.apply({ type: "text", text: IDEAS })
  const r = b.apply({ type: "close" })
  assert.equal(r.kind === "closed" && !r.text.includes("hola"), true)
})

test("cancelar descarta todo", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS })
  b.apply({ type: "photo", photo: photo("p1") })
  const r = b.apply({ type: "cancel" })
  assert.deepEqual(r.kind === "cancelled" && r.counts, { texts: 1, photos: 1, words: 8 })
  assert.equal(b.session, null)
})

test("vence a las 24 horas sin actividad; con actividad se renueva", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS })
  b.tick((SESSION_TTL_SECONDS - 60) * 1000)
  b.apply({ type: "photo", photo: photo("p1") }) // renueva
  b.tick((SESSION_TTL_SECONDS - 60) * 1000)
  const alive = b.apply({ type: "close" })
  assert.equal(alive.kind, "closed")

  b.apply({ type: "text", text: IDEAS })
  b.tick((SESSION_TTL_SECONDS + 60) * 1000)
  const r = b.apply({ type: "close" })
  assert.equal(r.kind === "blocked" && r.reason, "empty", "la sesion vencida se descarta")
})

test("saludos y preguntas al bot no se agregan; 1-2 palabras solo se ignoran con la sesion vacia", () => {
  const b = box()
  for (const t of ["hola", "¿Quién eres?", "gracias", "ok"]) {
    const r = b.apply({ type: "text", text: t })
    assert.equal(r.kind === "ignored" && r.reason, "small_talk", t)
  }
  assert.equal(b.apply({ type: "text", text: "prueba" }).kind, "ignored", "sesion vacia + 1 palabra")
  assert.equal(b.session, null, "no se crea sesion por mensajes ignorados")

  b.apply({ type: "text", text: IDEAS })
  const sub = b.apply({ type: "text", text: "Conclusión final" })
  assert.equal(sub.kind, "added", "con la sesion en curso, un subtitulo corto si entra")
  const hi = b.apply({ type: "text", text: "hola" })
  assert.equal(hi.kind, "ignored", "un saludo nunca entra")
})

test("/redactar y /editar fijan el modo y fuerzan textos cortos", () => {
  const b = box()
  const m = b.apply({ type: "text", text: "/editar" })
  assert.equal(m.kind === "mode" && m.mode, "editor")
  b.apply({ type: "text", text: "/redactar hola" })
  b.apply({ type: "text", text: IDEAS })
  const r = b.apply({ type: "close" })
  assert.equal(r.kind === "closed" && r.mode, "writer", "gana el ultimo")
  assert.ok(r.kind === "closed" && r.text.startsWith("hola"))
})

test("tope de fotos por post: las de mas se descartan al cerrar", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS })
  let last: OpResult | undefined
  for (let i = 0; i < MAX_PHOTOS_PER_POST + 3; i++) last = b.apply({ type: "photo", photo: photo(`p${i}`) })
  assert.equal(last?.kind === "added" && last.overPhotoLimit, true)
  const r = b.apply({ type: "close" })
  assert.equal(r.kind === "closed" && r.photos.length, MAX_PHOTOS_PER_POST)
  assert.equal(r.kind === "closed" && r.droppedPhotos, 3)
  assert.ok(r.kind === "closed" && !r.text.includes(`{{foto:${MAX_PHOTOS_PER_POST + 1}}}`))
})

test("tope de texto: se rechaza lo que pase del limite", () => {
  const b = box()
  b.apply({ type: "text", text: "a ".repeat(14_000) })
  const r = b.apply({ type: "text", text: "b ".repeat(10_000) })
  assert.equal(r.kind === "ignored" && r.reason, "too_long")
})

test("restaurar: devuelve el material si no se empezo otro post, y no mezcla si ya hay uno", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS })
  const closed = b.apply({ type: "close" })
  assert.equal(closed.kind, "closed")
  if (closed.kind !== "closed") return

  assert.equal(b.apply({ type: "restore", ...closed.snapshot }).kind, "restored")
  assert.equal(b.apply({ type: "close" }).kind, "closed", "el material volvio")

  // Esta vez ya empezo otro post antes de restaurar.
  b.apply({ type: "text", text: IDEAS })
  const c2 = b.apply({ type: "close" })
  b.apply({ type: "text", text: "otro post totalmente distinto" })
  if (c2.kind === "closed") assert.equal(b.apply({ type: "restore", ...c2.snapshot }).kind, "not-restored")
  const r = b.apply({ type: "close" })
  assert.ok(r.kind === "closed" && r.text === "otro post totalmente distinto")
})

test("compile no muta la sesion", () => {
  const s = { segments: [{ t: "text", text: IDEAS }], updatedAt: 1 } as Session
  const copy = JSON.stringify(s)
  compile(s)
  assert.equal(JSON.stringify(s), copy)
})

test("applyOp no modifica la sesion almacenada (trabaja sobre una copia)", () => {
  const stored: Session = { segments: [{ t: "text", text: IDEAS }], updatedAt: 1_000_000 }
  const before = JSON.stringify(stored)
  applyOp(stored, { type: "text", text: "otro texto con varias palabras mas" }, 1_000_001)
  assert.equal(JSON.stringify(stored), before)
})

// ---------- persistencia (la misma logica que ejecuta el Durable Object) ----------
import { applyAndPersist, type SessionStorage } from "./session.ts"

function memoryStorage(): SessionStorage & { data: Map<string, unknown> } {
  const data = new Map<string, unknown>()
  return {
    data,
    get: async <T>(k: string) => data.get(k) as T | undefined,
    put: async (k, v) => void data.set(k, structuredClone(v)),
    delete: async (k) => data.delete(k),
  }
}

test("applyAndPersist guarda la sesion y la borra al cerrar", async () => {
  const st = memoryStorage()
  await applyAndPersist(st, { type: "text", text: IDEAS }, 1000)
  assert.equal(st.data.has("session"), true)
  const r = await applyAndPersist(st, { type: "close" }, 1001)
  assert.equal(r.kind, "closed")
  assert.equal(st.data.has("session"), false, "tras /listo no queda nada guardado")
})

test("aportes seguidos a traves del almacenamiento no se pisan (cada uno ve el anterior)", async () => {
  const st = memoryStorage()
  await Promise.all([]) // las llamadas del DO se serializan; aqui se aplican en orden de llegada
  await applyAndPersist(st, { type: "text", text: IDEAS }, 1000)
  await applyAndPersist(st, { type: "photo", photo: photo("p1") }, 1001)
  await applyAndPersist(st, { type: "text", text: "tercer aporte con varias palabras" }, 1002)
  const r = await applyAndPersist(st, { type: "close" }, 1003)
  assert.equal(r.kind === "closed" && r.text, `${IDEAS}\n\n{{foto:1}}\n\ntercer aporte con varias palabras`)
})

test("lo ignorado no crea ni modifica lo guardado", async () => {
  const st = memoryStorage()
  await applyAndPersist(st, { type: "text", text: "hola" }, 1000)
  assert.equal(st.data.size, 0)
})

// ---------- idempotencia: la cola reintenta mensajes ----------
test("el mismo message_id procesado dos veces se agrega una sola vez (texto, foto y album)", () => {
  const b = box()
  b.apply({ type: "text", text: IDEAS, mid: 10 })
  b.apply({ type: "text", text: IDEAS, mid: 10 }) // reintento de la cola
  b.apply({ type: "photo", photo: photo("p1"), mid: 11 })
  b.apply({ type: "photo", photo: photo("p1"), mid: 11 })
  b.apply({ type: "album-part", id: "A", photo: photo("a1"), mid: 12 })
  b.apply({ type: "album-part", id: "A", photo: photo("a1"), mid: 12 })
  const r = b.apply({ type: "album-done", id: "A" })
  assert.deepEqual(r.kind === "album-done" && r.counts, { texts: 1, photos: 2, words: 8 })
  assert.equal(r.kind === "album-done" && r.albumPhotos, 1)
})

test("el reintento de un aporte devuelve los mismos conteos (para poder reenviar la confirmacion)", () => {
  const b = box()
  const first = b.apply({ type: "text", text: IDEAS, mid: 5 })
  const retry = b.apply({ type: "text", text: IDEAS, mid: 5 })
  assert.deepEqual(retry, first)
})

test("mensajes distintos con distinto message_id si se agregan; sin message_id no se deduplica", () => {
  const b = box()
  b.apply({ type: "text", text: "primer aporte con varias palabras", mid: 1 })
  b.apply({ type: "text", text: "segundo aporte con varias palabras", mid: 2 })
  b.apply({ type: "text", text: "tercer aporte con varias palabras" })
  b.apply({ type: "text", text: "cuarto aporte con varias palabras" })
  const r = b.apply({ type: "close" })
  assert.equal(r.kind === "closed" && r.text.split("\n\n").length, 4)
})

test("modo edicion: instrucciones cortas cuentan y /listo las aplica", () => {
  const b = box()
  b.apply({ type: "edit-start", pr: 7 })
  assert.equal(b.apply({ type: "text", text: "Más corto", mid: 1 }).kind, "added")
  const r = b.apply({ type: "close" })
  assert.equal(r.kind, "closed")
  assert.equal((r as { text: string }).text, "Más corto")
})
