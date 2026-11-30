// Acciones de los botones Aprobar / Editar / Rechazar sobre un PR post/*.
// Todas validan primero que el PR siga abierto y que sea un borrador del bot.

import type { AiClient, GenerateImage } from "./ai.ts"
import { blogSchema } from "../../src/lib/blog-schema.ts"
import { DraftError, findPendingMarks, fixDescription, fixLiteralNewlines, normalizeCategories } from "./finalize.ts"
import type { GithubClient, PullInfo, TreeEntry } from "./github.ts"
import type { Photo } from "./intake.ts"
import { parseBotPost, serializeFrontmatter, substituteMarkers } from "./post-file.ts"
import { descriptionSystemPrompt, descriptionUserPrompt, revisionSystemPrompt, revisionUserPrompt } from "./prompts.ts"
import { previewUrl } from "./publish.ts"
import { DescriptionOutput, RevisionOutput } from "./suggestion.ts"
import { toBase64 } from "./telegram.ts"

const POST_PREFIX = "post/"
const postPath = (slug: string) => `src/content/blog/${slug}.md`

/** El PR debe estar abierto, sin fusionar, ser una rama post/* y apuntar a la rama base. */
export async function loadBotPull(gh: GithubClient, pr: number): Promise<PullInfo | null> {
  const info = await gh.getPull(pr)
  if (info.state !== "open" || info.merged) return null
  if (!info.headRef.startsWith(POST_PREFIX) || info.baseRef !== gh.baseBranch) return null
  return info
}

export type ApproveResult =
  | { kind: "inactive" }
  | { kind: "blocked"; marks: string[] }
  | { kind: "published"; slug: string; url: string }

/** Aprobar: solo fusiona si no quedan marcas [CONFIRMAR] en el archivo. */
export async function approvePost(gh: GithubClient, pr: number, siteUrl: string): Promise<ApproveResult> {
  const info = await loadBotPull(gh, pr)
  if (!info) return { kind: "inactive" }
  const slug = info.headRef.slice(POST_PREFIX.length)

  const marks = findPendingMarks(await gh.getFile(postPath(slug), info.headRef))
  if (marks.length > 0) return { kind: "blocked", marks }

  // GitHub no fusiona un PR en borrador: hay que marcarlo listo antes.
  if (info.draft) await gh.markReady(info.nodeId)
  await gh.mergePull(pr, info.title)
  await gh.deleteBranch(info.headRef).catch(() => {})
  return { kind: "published", slug, url: `${siteUrl.replace(/\/$/, "")}/blog/${slug}/` }
}

export async function rejectPost(gh: GithubClient, pr: number): Promise<{ kind: "inactive" } | { kind: "rejected" }> {
  const info = await loadBotPull(gh, pr)
  if (!info) return { kind: "inactive" }
  await gh.closePull(pr)
  await gh.deleteBranch(info.headRef).catch(() => {})
  return { kind: "rejected" }
}

export type EditInput = {
  gh: GithubClient
  pr: number
  /** Instrucciones del autor, con {{foto:N}} donde puso fotos nuevas. */
  text: string
  /** Fotos nuevas, en el orden de los marcadores. */
  photos: Photo[]
  download: (fileId: string) => Promise<Uint8Array>
  ai: AiClient
  models: { write: string; meta: string }
  netlifySite: string
}

export type EditResult =
  | { kind: "inactive" }
  | { kind: "unchanged" }
  | {
      kind: "edited"
      title: string
      prNumber: number
      prUrl: string
      previewUrl: string
      isDraftPr: boolean
      pendingMarks: string[]
      unusedPhotos: number[]
    }

/** Editar: la IA aplica los cambios pedidos y se agrega un commit al mismo PR. */
export async function applyEdit(input: EditInput): Promise<EditResult> {
  const { gh } = input
  const info = await loadBotPull(gh, input.pr)
  if (!info) return { kind: "inactive" }
  const slug = info.headRef.slice(POST_PREFIX.length)

  const current = await gh.getFile(postPath(slug), info.headRef)
  const cur = parseBotPost(current)

  // Las fotos nuevas siguen la numeracion de las que ya tiene el post.
  const refs = [...current.matchAll(new RegExp(`/images/posts/${slug}-(\\d+)\\.jpg`, "g"))].map((m) => Number(m[1]))
  const offset = refs.length ? Math.max(...refs) : 0

  // Una sola descarga: sirve para el modelo y para el commit.
  const bytes = await Promise.all(input.photos.map((p) => input.download(p.file_id)))
  const images: GenerateImage[] = bytes.map((b) => ({ data: toBase64(b), mediaType: "image/jpeg" }))

  const out = await input.ai.generate({
    model: input.models.write,
    system: revisionSystemPrompt(),
    user: revisionUserPrompt({
      frontmatter: cur.frontmatter as unknown as Record<string, unknown>,
      body: cur.body,
      request: input.text,
      photoCount: input.photos.length,
    }),
    images,
    schema: RevisionOutput,
    maxTokens: 12000,
  })

  const description = await fixDescription(out.description, async (tooLong) => {
    const r = await input.ai.generate({
      model: input.models.meta,
      system: descriptionSystemPrompt,
      user: descriptionUserPrompt(tooLong),
      schema: DescriptionOutput,
      maxTokens: 500,
    })
    return r.description
  })

  const photoCount = input.photos.length
  const hadCover = !!cur.frontmatter.cover
  const proposed = out.coverPhoto && out.coverPhoto >= 1 && out.coverPhoto <= photoCount ? out.coverPhoto : null
  // Sin portada previa, la primera foto nueva lo es.
  const newCover = photoCount === 0 ? null : (proposed ?? (hadCover ? null : 1))

  const { body, used, publicPath } = substituteMarkers(fixLiteralNewlines(out.body), {
    slug,
    photoCount,
    cover: newCover,
    alts: out.photoAlts,
    offset,
  })

  const frontmatter = {
    ...cur.frontmatter,
    title: out.title.trim(),
    seoTitle: out.seoTitle.trim() || undefined,
    description,
    categories: normalizeCategories(out.categories),
    tags: out.tags.map((t) => t.trim()).filter(Boolean),
    cover: newCover ? publicPath(newCover) : cur.frontmatter.cover,
    coverLabel: newCover ? out.coverLabel.trim() || undefined : out.coverLabel.trim() || cur.frontmatter.coverLabel,
  }
  const check = blogSchema.safeParse(frontmatter)
  if (!check.success) {
    throw new DraftError(`El borrador editado no es válido (${check.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ")})`)
  }

  const markdown = `${serializeFrontmatter(frontmatter)}\n\n${body}\n`
  if (markdown === current) return { kind: "unchanged" }

  const newImages = [...used].sort((a, b) => a - b)
  const branchSha = await gh.getBranchSha(info.headRef)
  const baseTree = await gh.getTreeSha(branchSha)
  const blobShas = await Promise.all(newImages.map((k) => gh.createBlob(toBase64(bytes[k - 1]))))
  const entries: TreeEntry[] = [
    { path: postPath(slug), mode: "100644", type: "blob", content: markdown },
    ...newImages.map((k, i): TreeEntry => ({
      path: `public${publicPath(k)}`,
      mode: "100644",
      type: "blob",
      sha: blobShas[i],
    })),
  ]
  const tree = await gh.createTree(baseTree, entries)
  const commit = await gh.createCommit(`edit: ${frontmatter.title}`, tree, branchSha)
  await gh.updateBranch(info.headRef, commit)

  return {
    kind: "edited",
    title: frontmatter.title,
    prNumber: info.number,
    prUrl: info.url,
    previewUrl: previewUrl(input.netlifySite, info.number, slug),
    isDraftPr: info.draft,
    pendingMarks: findPendingMarks([frontmatter.title, description, frontmatter.coverLabel ?? "", body].join("\n")),
    unusedPhotos: Array.from({ length: photoCount }, (_, i) => i + 1).filter((k) => !used.has(k)),
  }
}
