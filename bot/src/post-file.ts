// Arma el .md del post y decide que fotos se usan.

import { blogSchema } from "../../src/lib/blog-schema.ts"
import type { Draft } from "./draft.ts"
import { DraftError, type FrontmatterInput } from "./finalize.ts"

export type PostFile = {
  /** Ruta en el repo: src/content/blog/<slug>.md */
  path: string
  markdown: string
  /** Fotos (1..N) que van al repo, en orden, con su ruta en el repo y publica. */
  images: { index: number; repoPath: string; publicPath: string }[]
  /** Fotos que llegaron pero no se usan (ni portada ni marcador en el texto). */
  unusedPhotos: number[]
}

const q = (s: string) => JSON.stringify(s)

/** Frontmatter con el mismo formato que los posts existentes. */
export function serializeFrontmatter(fm: FrontmatterInput): string {
  const lines = ["---", `title: ${q(fm.title)}`]
  if (fm.seoTitle) lines.push(`seoTitle: ${q(fm.seoTitle)}`)
  lines.push(`date: ${q(fm.date)}`, `description: ${q(fm.description)}`)
  if (fm.slug) lines.push(`slug: ${q(fm.slug)}`)
  if (fm.language && fm.language !== "es") lines.push(`language: ${q(fm.language)}`)
  lines.push("categories:", ...fm.categories.map((c) => `  - ${q(c)}`))
  lines.push("tags:", ...fm.tags.map((t) => `  - ${q(t)}`))
  lines.push(`featured: ${fm.featured ? "true" : "false"}`)
  if (fm.cover) lines.push(`cover: ${q(fm.cover)}`)
  if (fm.coverLabel) lines.push(`coverLabel: ${q(fm.coverLabel)}`)
  lines.push("---")
  return lines.join("\n")
}

/** Los corchetes se escapan para no romper ![alt](url); [CONFIRMAR sigue detectable. */
const escapeAlt = (alt: string) => alt.replace(/\s+/g, " ").replace(/([[\]])/g, "\\$1").trim()

export function buildPostFile(draft: Draft, photoCount: number): PostFile {
  const slug = draft.frontmatter.slug
  if (!slug) throw new DraftError("El borrador no tiene slug")
  const publicPath = (k: number) => `/images/posts/${slug}-${k}.jpg`
  const used = new Set<number>()
  const cover = draft.coverPhoto && draft.coverPhoto <= photoCount ? draft.coverPhoto : null
  if (cover) used.add(cover)

  // {{foto:K}} -> imagen. La portada ya la dibuja la plantilla del blog, asi que
  // su marcador se quita para no mostrarla dos veces; los invalidos tambien.
  const body = draft.body
    .replace(/\{\{foto:(\d+)\}\}/g, (_m, n: string) => {
      const k = Number(n)
      if (!Number.isInteger(k) || k < 1 || k > photoCount || k === cover || used.has(k)) return ""
      used.add(k)
      return `![${escapeAlt(draft.photoAlts[k - 1] ?? "")}](${publicPath(k)})`
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim()

  const frontmatter: FrontmatterInput = {
    ...draft.frontmatter,
    cover: cover ? publicPath(cover) : undefined,
    coverLabel: cover ? draft.frontmatter.coverLabel : undefined,
  }
  const check = blogSchema.safeParse(frontmatter)
  if (!check.success) {
    throw new DraftError(
      `El frontmatter final no es válido (${check.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")})`,
    )
  }

  const images = [...used]
    .sort((a, b) => a - b)
    .map((k) => ({ index: k, repoPath: `public${publicPath(k)}`, publicPath: publicPath(k) }))
  const unusedPhotos = Array.from({ length: photoCount }, (_, i) => i + 1).filter((k) => !used.has(k))

  return {
    path: `src/content/blog/${slug}.md`,
    markdown: `${serializeFrontmatter(frontmatter)}\n\n${body}\n`,
    images,
    unusedPhotos,
  }
}
