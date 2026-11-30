// De material crudo a un borrador validado (frontmatter + cuerpo).

import { blogSchema } from "../../src/lib/blog-schema.ts"
import type { AiClient, GenerateImage } from "./ai.ts"
import {
  DraftError,
  findForeignFigures,
  findPendingMarks,
  fixDescription,
  fixLiteralNewlines,
  stripLiteralNewlines,
  normalizeCategories,
  slugify,
  uniqueSlug,
  type FrontmatterInput,
} from "./finalize.ts"
import type { Mode } from "./modes.ts"
import {
  descriptionSystemPrompt,
  descriptionUserPrompt,
  editorSystemPrompt,
  editorUserPrompt,
  writerSystemPrompt,
  writerUserPrompt,
} from "./prompts.ts"
import { DescriptionOutput, EditorOutput, WriterOutput } from "./suggestion.ts"
import { embedYoutube } from "./youtube.ts"

export type DraftRequest = {
  mode: Mode
  text: string
  photoCount: number
  /** Las fotos mismas, para que el modelo describa lo que ve. */
  images?: GenerateImage[]
  youtubeIds: string[]
  existingSlugs: ReadonlySet<string>
  /** Fecha de publicacion (YYYY-MM-DD). La pone el codigo, nunca la IA. */
  today: string
}

export type Draft = {
  mode: Mode
  frontmatter: FrontmatterInput
  /** Markdown listo para el .md, con los videos ya incrustados. */
  body: string
  photoAlts: string[]
  /** Foto (1..N) usada de portada, o null si no hay fotos. */
  coverPhoto: number | null
  suggestions: string[]
  /** Datos que la IA dejo pendientes: bloquean Aprobar (tarea 7.4). */
  pendingMarks: string[]
  /** Cifras en la salida que el usuario no escribio: posibles datos inventados. */
  foreignFigures: string[]
}

export type DraftModels = { write: string; meta: string }

export const todayMx = (now: Date = new Date()): string =>
  new Intl.DateTimeFormat("en-CA", { timeZone: "America/Mexico_City" }).format(now)

function alignAlts(alts: string[], count: number): string[] {
  return Array.from({ length: count }, (_, i) => alts[i]?.trim() || `[CONFIRMAR: describir foto ${i + 1}]`)
}

export async function buildDraft(req: DraftRequest, ai: AiClient, models: DraftModels): Promise<Draft> {
  const promptInput = { text: req.text, photoCount: req.photoCount, youtubeIds: req.youtubeIds }

  let meta: {
    title: string
    seoTitle: string
    description: string
    slug: string
    categories: string[]
    tags: string[]
    coverPhoto: number | null
    coverLabel: string
    photoAlts: string[]
  }
  let rawBody: string
  let suggestions: string[] = []

  if (req.mode === "writer") {
    const out = await ai.generate({
      model: models.write,
      system: writerSystemPrompt(),
      user: writerUserPrompt(promptInput),
      images: req.images,
      schema: WriterOutput,
      maxTokens: 12000,
    })
    meta = out
    rawBody = fixLiteralNewlines(out.body)
  } else {
    const out = await ai.generate({
      model: models.meta,
      system: editorSystemPrompt(),
      user: editorUserPrompt(promptInput),
      images: req.images,
      schema: EditorOutput,
      maxTokens: 3000,
    })
    meta = out
    suggestions = out.suggestions
    // El texto del autor no pasa por la IA: se conserva tal cual.
    rawBody = req.text
  }

  meta = { ...meta, title: stripLiteralNewlines(meta.title), description: stripLiteralNewlines(meta.description) }
  const description = await fixDescription(meta.description, async (tooLong) => {
    const r = await ai.generate({
      model: models.meta,
      system: descriptionSystemPrompt,
      user: descriptionUserPrompt(tooLong),
      schema: DescriptionOutput,
      maxTokens: 500,
    })
    return r.description
  })

  const categories = normalizeCategories(meta.categories)
  const slug = uniqueSlug(slugify(meta.slug || meta.title), req.existingSlugs)

  const coverPhoto =
    req.photoCount === 0
      ? null
      : meta.coverPhoto && meta.coverPhoto >= 1 && meta.coverPhoto <= req.photoCount
        ? meta.coverPhoto
        : 1

  const frontmatter: FrontmatterInput = {
    title: meta.title.trim(),
    seoTitle: meta.seoTitle.trim() || undefined,
    date: req.today,
    description,
    slug,
    language: "es",
    categories,
    tags: meta.tags.map((t) => t.trim()).filter(Boolean),
    featured: false,
    coverLabel: coverPhoto ? meta.coverLabel.trim() || undefined : undefined,
  }

  const check = blogSchema.safeParse(frontmatter)
  if (!check.success) {
    const issues = check.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")
    throw new DraftError(`El frontmatter propuesto no es válido (${issues})`)
  }

  const body = embedYoutube(rawBody).trim() + "\n"
  const photoAlts = alignAlts(meta.photoAlts, req.photoCount)
  const pendingMarks = findPendingMarks(
    [frontmatter.title, description, frontmatter.coverLabel ?? "", body, ...photoAlts].join("\n"),
  )
  const foreignFigures =
    req.mode === "writer"
      ? findForeignFigures(req.text, [frontmatter.title, description, rawBody].join("\n"))
      : []

  return {
    mode: req.mode,
    frontmatter,
    body,
    photoAlts,
    coverPhoto,
    suggestions,
    pendingMarks,
    foreignFigures,
  }
}
