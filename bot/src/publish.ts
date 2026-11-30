// Borrador -> rama post/<slug> + commit + PR. Nunca toca la rama base.

import type { Draft } from "./draft.ts"
import { GithubClient, GithubError, type TreeEntry } from "./github.ts"
import type { Photo } from "./intake.ts"
import { buildPostFile } from "./post-file.ts"
import { toBase64 } from "./telegram.ts"

export { MAX_PHOTOS_PER_POST } from "./limits.ts"

export type PublishDeps = {
  gh: GithubClient
  download: (fileId: string) => Promise<Uint8Array>
  /** Subdominio de Netlify (romantic-benz-c8c60c). */
  netlifySite: string
}

export type PublishResult = {
  branch: string
  prNumber: number
  prUrl: string
  previewUrl: string
  isDraftPr: boolean
  unusedPhotos: number[]
}

export const previewUrl = (site: string, pr: number, slug: string) =>
  `https://deploy-preview-${pr}--${site}.netlify.app/blog/${slug}/`

/** Slugs ocupados: archivos del blog en la rama base y ramas post/* pendientes. */
export async function listExistingSlugs(gh: GithubClient): Promise<Set<string>> {
  const [files, branches] = await Promise.all([gh.listBlogSlugs(), gh.listPostBranchSlugs()])
  return new Set([...files, ...branches])
}

function pullBody(draft: Draft, unused: number[]): string {
  const lines = [
    "Borrador creado por el bot de Telegram. **Revisa la vista previa antes de aprobar.**",
    "",
    `- Modo: ${draft.mode === "writer" ? "redactor (a partir de ideas sueltas)" : "editor (texto del autor sin cambios)"}`,
    `- Descripción: ${draft.frontmatter.description.length} caracteres`,
  ]
  if (draft.pendingMarks.length > 0) {
    lines.push("", `### Datos por confirmar (${draft.pendingMarks.length})`, ...draft.pendingMarks.slice(0, 20).map((m) => `- ${m}`))
  }
  if (draft.foreignFigures.length > 0) {
    lines.push("", "### Cifras que no estaban en el mensaje original (revisar)", ...draft.foreignFigures.slice(0, 20).map((f) => `- ${f}`))
  }
  if (draft.suggestions.length > 0) {
    lines.push("", "### Sugerencias", ...draft.suggestions.slice(0, 10).map((s) => `- ${s}`))
  }
  if (unused.length > 0) {
    lines.push("", `Fotos no usadas (sin portada ni marcador en el texto): ${unused.join(", ")}`)
  }
  return lines.join("\n")
}

/**
 * `preloaded`: fotos ya descargadas (una por foto, en el mismo orden). Evita
 * descargar dos veces cuando tambien se enviaron al modelo.
 */
export async function publishDraft(
  draft: Draft,
  photos: Photo[],
  deps: PublishDeps,
  preloaded?: Uint8Array[],
): Promise<PublishResult> {
  const { gh } = deps
  const slug = draft.frontmatter.slug
  if (!slug) throw new GithubError("El borrador no tiene slug")
  const file = buildPostFile(draft, photos.length)
  const branch = `post/${slug}`

  // Fotos primero: si falla una descarga no se ha escrito nada en GitHub.
  const bytes = await Promise.all(
    file.images.map((img) => preloaded?.[img.index - 1] ?? deps.download(photos[img.index - 1].file_id)),
  )

  const baseSha = await gh.getBaseSha()
  const baseTree = await gh.getTreeSha(baseSha)
  const blobShas = await Promise.all(bytes.map((b) => gh.createBlob(toBase64(b))))

  const entries: TreeEntry[] = [
    { path: file.path, mode: "100644", type: "blob", content: file.markdown },
    ...file.images.map((img, i): TreeEntry => ({ path: img.repoPath, mode: "100644", type: "blob", sha: blobShas[i] })),
  ]
  const treeSha = await gh.createTree(baseTree, entries)
  const commitSha = await gh.createCommit(`post: ${draft.frontmatter.title}`, treeSha, baseSha)

  await gh.createBranch(branch, commitSha)
  try {
    const pr = await gh.createPull({
      title: `Post: ${draft.frontmatter.title}`,
      head: branch,
      body: pullBody(draft, file.unusedPhotos),
      draft: draft.pendingMarks.length > 0,
    })
    return {
      branch,
      prNumber: pr.number,
      prUrl: pr.url,
      previewUrl: previewUrl(deps.netlifySite, pr.number, slug),
      isDraftPr: pr.draft,
      unusedPhotos: file.unusedPhotos,
    }
  } catch (e) {
    // No dejar una rama huerfana si el PR no se pudo abrir.
    await gh.deleteBranch(branch).catch(() => {})
    throw e instanceof GithubError ? e : new GithubError("No se pudo abrir el pull request")
  }
}
