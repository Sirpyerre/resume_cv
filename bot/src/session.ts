// Sesion de captura: todo lo que el usuario manda se acumula en orden hasta
// /listo. Logica pura (sin Cloudflare); el Durable Object solo la ejecuta de
// forma atomica sobre su almacenamiento.

import type { Photo } from "./intake.ts"
import {
  MAX_PHOTOS_PER_POST,
  MAX_SESSION_CHARS,
  MAX_SESSION_SEGMENTS,
  MIN_WORDS_TO_CLOSE,
  SESSION_TTL_SECONDS,
} from "./limits.ts"
import { isBotChatter, isTooShort, parseCommand, type Mode } from "./modes.ts"

export type Segment =
  | { t: "text"; text: string }
  | { t: "photo"; photo: Photo }
  | { t: "album"; id: string; photos: Photo[]; caption: string; rawCaption: string; done: boolean }

/**
 * `seen`: ultimos message_id procesados. La cola reintenta un mensaje si algo
 * falla despues de guardarlo; sin esto cada reintento volveria a agregarlo.
 */
export type Session = {
  segments: Segment[]
  mode?: Mode
  updatedAt: number
  seen?: number[]
  /** Si esta definido, /listo aplica los cambios a este PR en lugar de crear un post. */
  editPr?: number
}

export type Op =
  | { type: "text"; text: string; mid?: number }
  | { type: "photo"; photo: Photo; caption?: string; mid?: number }
  | { type: "album-part"; id: string; photo: Photo; caption?: string; mid?: number }
  | { type: "album-done"; id: string }
  | { type: "close" }
  | { type: "cancel" }
  | { type: "edit-start"; pr: number }
  | { type: "restore"; segments: Segment[]; mode?: Mode; editPr?: number }

export type Counts = { texts: number; photos: number; words: number }

export type OpResult =
  | { kind: "added"; counts: Counts; overPhotoLimit: boolean }
  | { kind: "mode"; mode: Mode; counts: Counts }
  | { kind: "ignored"; reason: "empty" | "small_talk" | "too_long" }
  | { kind: "album-part"; firstPart: boolean }
  | { kind: "album-done"; found: boolean; albumPhotos: number; counts: Counts; overPhotoLimit: boolean }
  | { kind: "blocked"; reason: "empty" | "album_pending" | "insufficient"; counts: Counts }
  | {
      kind: "closed"
      text: string
      photos: Photo[]
      droppedPhotos: number
      mode?: Mode
      editPr?: number
      snapshot: { segments: Segment[]; mode?: Mode; editPr?: number }
    }
  | { kind: "edit-started"; pr: number }
  | { kind: "edit-blocked"; counts: Counts }
  | { kind: "cancelled"; counts: Counts; editPr?: number }
  | { kind: "restored" }
  | { kind: "not-restored" }

const MARKER_RE = /\{\{foto:\d+\}\}/g
export const wordsOf = (s: string): number => s.replace(MARKER_RE, " ").split(/\s+/).filter(Boolean).length

const emptySession = (now: number): Session => ({ segments: [], updatedAt: now })

export function counts(s: Session): Counts {
  let texts = 0
  let photos = 0
  let words = 0
  for (const seg of s.segments) {
    if (seg.t === "text") {
      texts++
      words += wordsOf(seg.text)
    } else if (seg.t === "photo") photos++
    else {
      photos += seg.photos.length
      if (seg.caption) {
        texts++
        words += wordsOf(seg.caption)
      }
    }
  }
  return { texts, photos, words }
}

const totalChars = (s: Session): number =>
  s.segments.reduce((n, seg) => n + (seg.t === "text" ? seg.text.length : seg.t === "album" ? seg.caption.length : 0), 0)

/**
 * Material en orden de llegada. Cada foto queda como un marcador {{foto:N}} en
 * su posicion; las que pasan del tope se descartan y se cuentan.
 */
export function compile(s: Session): { text: string; photos: Photo[]; droppedPhotos: number } {
  const parts: string[] = []
  const photos: Photo[] = []
  let droppedPhotos = 0
  const addPhoto = (p: Photo) => {
    if (photos.length >= MAX_PHOTOS_PER_POST) {
      droppedPhotos++
      return
    }
    photos.push(p)
    parts.push(`{{foto:${photos.length}}}`)
  }
  for (const seg of s.segments) {
    if (seg.t === "text") parts.push(seg.text)
    else if (seg.t === "photo") addPhoto(seg.photo)
    else {
      seg.photos.forEach(addPhoto)
      if (seg.caption) parts.push(seg.caption)
    }
  }
  return { text: parts.join("\n\n"), photos, droppedPhotos }
}

type Classified = { text: string | null; modeSet?: Mode; ignored?: "empty" | "small_talk" }

/** Un comando /redactar o /editar fija el modo y fuerza que el texto entre. */
function classify(s: Session, raw: string): Classified {
  const { command, rest } = parseCommand(raw)
  const modeSet: Mode | undefined = command === "redactar" ? "writer" : command === "editar" ? "editor" : undefined
  const text = (command ? rest : raw).trim()
  if (!text) return { text: null, modeSet, ignored: modeSet ? undefined : "empty" }
  const forced = modeSet !== undefined
  // En modo edicion toda instruccion cuenta ("Mas corto", "Quita la foto"): no es charla con el bot.
  if (!forced && s.editPr === undefined && (isBotChatter(text) || (s.segments.length === 0 && isTooShort(text)))) {
    return { text: null, ignored: "small_talk" }
  }
  return { text, modeSet }
}

const overLimit = (c: Counts) => c.photos > MAX_PHOTOS_PER_POST

const MAX_SEEN = 100
const alreadySeen = (s: Session | null, mid?: number) => mid !== undefined && !!s?.seen?.includes(mid)
function remember(s: Session, mid?: number) {
  if (mid === undefined) return
  s.seen = [...(s.seen ?? []), mid].slice(-MAX_SEEN)
}

export function applyOp(
  stored: Session | null,
  op: Op,
  now: number,
): { session: Session | null; result: OpResult } {
  const alive = stored !== null && now - stored.updatedAt <= SESSION_TTL_SECONDS * 1000
  const current: Session | null = alive ? structuredClone(stored) : null

  switch (op.type) {
    case "text": {
      if (alreadySeen(current, op.mid)) {
        const cs = counts(current!)
        return { session: current, result: { kind: "added", counts: cs, overPhotoLimit: overLimit(cs) } }
      }
      const s = current ?? emptySession(now)
      const c = classify(s, op.text)
      if (c.modeSet) s.mode = c.modeSet
      if (!c.text) {
        if (c.modeSet) {
          s.updatedAt = now
          return { session: s, result: { kind: "mode", mode: c.modeSet, counts: counts(s) } }
        }
        return { session: current, result: { kind: "ignored", reason: c.ignored ?? "empty" } }
      }
      if (totalChars(s) + c.text.length > MAX_SESSION_CHARS || s.segments.length >= MAX_SESSION_SEGMENTS) {
        return { session: current, result: { kind: "ignored", reason: "too_long" } }
      }
      s.segments.push({ t: "text", text: c.text })
      remember(s, op.mid)
      s.updatedAt = now
      const cs = counts(s)
      return { session: s, result: { kind: "added", counts: cs, overPhotoLimit: overLimit(cs) } }
    }

    case "photo": {
      if (alreadySeen(current, op.mid)) {
        const cs = counts(current!)
        return { session: current, result: { kind: "added", counts: cs, overPhotoLimit: overLimit(cs) } }
      }
      const s = current ?? emptySession(now)
      if (s.segments.length >= MAX_SESSION_SEGMENTS) {
        return { session: current, result: { kind: "ignored", reason: "too_long" } }
      }
      s.segments.push({ t: "photo", photo: op.photo })
      if (op.caption) {
        const c = classify(s, op.caption)
        if (c.modeSet) s.mode = c.modeSet
        if (c.text && totalChars(s) + c.text.length <= MAX_SESSION_CHARS) s.segments.push({ t: "text", text: c.text })
      }
      remember(s, op.mid)
      s.updatedAt = now
      const cs = counts(s)
      return { session: s, result: { kind: "added", counts: cs, overPhotoLimit: overLimit(cs) } }
    }

    case "album-part": {
      if (alreadySeen(current, op.mid)) return { session: current, result: { kind: "album-part", firstPart: false } }
      const s = current ?? emptySession(now)
      const seg = s.segments.find((x): x is Extract<Segment, { t: "album" }> => x.t === "album" && x.id === op.id)
      let firstPart = false
      if (!seg) {
        if (s.segments.length >= MAX_SESSION_SEGMENTS) {
          return { session: current, result: { kind: "ignored", reason: "too_long" } }
        }
        s.segments.push({
          t: "album",
          id: op.id,
          photos: [op.photo],
          caption: "",
          rawCaption: op.caption?.trim() ?? "",
          done: false,
        })
        firstPart = true
      } else {
        seg.photos.push(op.photo)
        if (!seg.rawCaption && op.caption) seg.rawCaption = op.caption.trim()
      }
      remember(s, op.mid)
      s.updatedAt = now
      return { session: s, result: { kind: "album-part", firstPart } }
    }

    case "album-done": {
      const s = current
      const seg = s?.segments.find((x): x is Extract<Segment, { t: "album" }> => x.t === "album" && x.id === op.id)
      if (!s || !seg) {
        return {
          session: current,
          result: { kind: "album-done", found: false, albumPhotos: 0, counts: current ? counts(current) : { texts: 0, photos: 0, words: 0 }, overPhotoLimit: false },
        }
      }
      seg.done = true
      if (seg.rawCaption) {
        const c = classify(s, seg.rawCaption)
        if (c.modeSet) s.mode = c.modeSet
        if (c.text && totalChars(s) + c.text.length <= MAX_SESSION_CHARS) seg.caption = c.text
      }
      seg.rawCaption = ""
      s.updatedAt = now
      const cs = counts(s)
      return {
        session: s,
        result: { kind: "album-done", found: true, albumPhotos: seg.photos.length, counts: cs, overPhotoLimit: overLimit(cs) },
      }
    }

    case "close": {
      const zero: Counts = { texts: 0, photos: 0, words: 0 }
      if (!current || current.segments.length === 0) {
        return { session: current, result: { kind: "blocked", reason: "empty", counts: zero } }
      }
      const cs = counts(current)
      if (current.segments.some((x) => x.t === "album" && !x.done)) {
        return { session: current, result: { kind: "blocked", reason: "album_pending", counts: cs } }
      }
      const compiled = compile(current)
      if (current.editPr === undefined && wordsOf(compiled.text) < MIN_WORDS_TO_CLOSE) {
        return { session: current, result: { kind: "blocked", reason: "insufficient", counts: cs } }
      }
      return {
        // La sesion se vacia ANTES de llamar a la IA: lo que llegue despues es del post siguiente.
        session: null,
        result: {
          kind: "closed",
          text: compiled.text,
          photos: compiled.photos,
          droppedPhotos: compiled.droppedPhotos,
          mode: current.mode,
          editPr: current.editPr,
          snapshot: { segments: current.segments, mode: current.mode, editPr: current.editPr },
        },
      }
    }

    case "cancel": {
      return {
        session: null,
        result: {
          kind: "cancelled",
          counts: current ? counts(current) : { texts: 0, photos: 0, words: 0 },
          editPr: current?.editPr,
        },
      }
    }

    case "edit-start": {
      // No se mezcla un post nuevo a medio escribir con la edicion de otro.
      if (current && current.segments.length > 0) {
        return { session: current, result: { kind: "edit-blocked", counts: counts(current) } }
      }
      const s = current ?? emptySession(now)
      s.editPr = op.pr
      s.updatedAt = now
      return { session: s, result: { kind: "edit-started", pr: op.pr } }
    }

    case "restore": {
      // Solo si no se empezo otro post mientras tanto: no se mezclan dos posts.
      if (current && current.segments.length > 0) return { session: current, result: { kind: "not-restored" } }
      return {
        session: { segments: op.segments, mode: op.mode, editPr: op.editPr, updatedAt: now },
        result: { kind: "restored" },
      }
    }
  }
}

/** Lo minimo que necesitamos del almacenamiento del Durable Object. */
export type SessionStorage = {
  get<T>(key: string): Promise<T | undefined>
  put(key: string, value: unknown): Promise<void>
  delete(key: string): Promise<unknown>
}

const STORAGE_KEY = "session"

/** Lee, aplica la operacion y guarda; el DO la ejecuta de forma atomica. */
export async function applyAndPersist(storage: SessionStorage, op: Op, now: number): Promise<OpResult> {
  const stored = (await storage.get<Session>(STORAGE_KEY)) ?? null
  const { session, result } = applyOp(stored, op, now)
  if (session) await storage.put(STORAGE_KEY, session)
  else await storage.delete(STORAGE_KEY)
  return result
}
