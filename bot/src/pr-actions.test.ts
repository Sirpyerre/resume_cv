import { test } from "node:test"
import assert from "node:assert/strict"
import type { AiClient } from "./ai.ts"
import { blogSchema } from "../../src/lib/blog-schema.ts"
import { DraftError } from "./finalize.ts"
import { fakeGithub, type FakeOptions } from "./fake-github.ts"
import { GithubError } from "./github.ts"
import { parseBotPost, serializeFrontmatter } from "./post-file.ts"
import { applyEdit, approvePost, loadBotPull, rejectPost } from "./pr-actions.ts"

type Fm = Parameters<typeof serializeFrontmatter>[0]
const fm: Fm = {
  title: "Titulo del post",
  seoTitle: "Titulo SEO",
  date: "2026-11-30",
  description: "Descripcion corta del post.",
  slug: "mi-post",
  language: "es",
  categories: ["PyMEs"],
  tags: ["excel", "SQL: panel"],
  featured: false,
  cover: "/images/posts/mi-post-1.jpg",
  coverLabel: "Portada del post",
}
const md = (body: string, over: Partial<Fm> = {}) => `${serializeFrontmatter({ ...fm, ...over })}\n\n${body}\n`
const PATH = "src/content/blog/mi-post.md"
const SITE = "https://pedrorojas.lat"

const pull = (over: FakeOptions["pulls"] extends infer P ? any : never = {}) => ({ head: "post/mi-post", ...over })
const setup = (body: string, p: object = {}, fmOver: Partial<Fm> = {}) =>
  fakeGithub(undefined, { pulls: { 7: pull(p) }, files: { [PATH]: md(body, fmOver) } })

// ---------------------------------------------------------------- loadBotPull
test("solo se actua sobre PR abiertos, sin fusionar, de ramas post/* hacia la rama base", async () => {
  for (const bad of [
    { state: "closed" as const },
    { merged: true },
    { head: "feature/otra-cosa" },
    { head: "master" },
    { base: "develop" },
  ]) {
    const { gh } = fakeGithub(undefined, { pulls: { 7: pull(bad) } })
    assert.equal(await loadBotPull(gh, 7), null, JSON.stringify(bad))
  }
  const { gh } = fakeGithub(undefined, { pulls: { 7: pull() } })
  assert.equal((await loadBotPull(gh, 7))?.headRef, "post/mi-post")
})

// ---------------------------------------------------------------- aprobar
test("aprobar: PR listo -> squash, rama borrada y URL final", async () => {
  const { gh, calls } = setup("Cuerpo limpio sin datos pendientes.")
  const r = await approvePost(gh, 7, SITE)
  assert.deepEqual(r, { kind: "published", slug: "mi-post", url: "https://pedrorojas.lat/blog/mi-post/" })
  const merge = calls.find((c) => c.method === "PUT")!
  assert.equal(merge.path, "/pulls/7/merge")
  assert.equal(merge.body.merge_method, "squash")
  assert.ok(!calls.some((c) => c.path === "https://api.github.com/graphql"), "no era borrador: no se marca listo")
  assert.equal(calls.find((c) => c.method === "DELETE")!.path, "/git/refs/heads/post/mi-post")
})

test("aprobar un PR en borrador: primero se marca listo (GraphQL) y luego se fusiona", async () => {
  const { gh, calls } = setup("Cuerpo limpio.", { draft: true })
  const r = await approvePost(gh, 7, SITE)
  assert.equal(r.kind, "published")
  const iGraph = calls.findIndex((c) => c.path === "https://api.github.com/graphql")
  const iMerge = calls.findIndex((c) => c.method === "PUT")
  assert.ok(iGraph >= 0 && iMerge > iGraph, "listo antes de fusionar")
  assert.equal(calls[iGraph].body.variables.id, "PR_node_7")
})

test("aprobar con [CONFIRMAR] pendientes: bloqueado, no fusiona ni marca listo", async () => {
  const { gh, calls } = setup("Cuesta [CONFIRMAR: precio] y dura [CONFIRMAR: plazo].", { draft: true })
  const r = await approvePost(gh, 7, SITE)
  assert.deepEqual(r, { kind: "blocked", marks: ["[CONFIRMAR: precio]", "[CONFIRMAR: plazo]"] })
  assert.ok(!calls.some((c) => c.method === "PUT" || c.method === "DELETE" || c.path === "https://api.github.com/graphql"))
})

test("una marca [CONFIRMAR] en el frontmatter (portada) tambien bloquea", async () => {
  const { gh } = setup("Cuerpo limpio.", {}, { coverLabel: "[CONFIRMAR: describir foto 1]" })
  assert.equal((await approvePost(gh, 7, SITE)).kind, "blocked")
})

test("aprobar un borrador ya cerrado, ya fusionado o que no es del bot: no hace nada", async () => {
  for (const bad of [{ state: "closed" as const }, { merged: true }, { head: "feature/x" }]) {
    const { gh, calls } = fakeGithub(undefined, { pulls: { 7: pull(bad) }, files: { [PATH]: md("x") } })
    assert.deepEqual(await approvePost(gh, 7, SITE), { kind: "inactive" })
    assert.ok(!calls.some((c) => c.method !== "GET"), `sin escrituras: ${JSON.stringify(bad)}`)
  }
})

test("aprobar un PR que no existe: error de GitHub, sin escrituras", async () => {
  const { gh, calls } = fakeGithub(undefined, { pulls: {} })
  await assert.rejects(approvePost(gh, 99, SITE), GithubError)
  assert.ok(!calls.some((c) => c.method !== "GET"))
})

test("si GitHub rechaza la fusion, el error sube y la rama no se borra", async () => {
  const g = fakeGithub((m, p) => (m === "PUT" ? { status: 405, message: "Required status checks" } : undefined), {
    pulls: { 7: pull() },
    files: { [PATH]: md("limpio") },
  })
  await assert.rejects(approvePost(g.gh, 7, SITE), /405/)
  assert.ok(!g.calls.some((c) => c.method === "DELETE"))
})

// ---------------------------------------------------------------- rechazar
test("rechazar: cierra el PR y borra la rama, sin fusionar", async () => {
  const { gh, calls } = setup("x")
  assert.deepEqual(await rejectPost(gh, 7), { kind: "rejected" })
  assert.equal(calls.find((c) => c.method === "PATCH")!.body.state, "closed")
  assert.equal(calls.find((c) => c.method === "DELETE")!.path, "/git/refs/heads/post/mi-post")
  assert.ok(!calls.some((c) => c.method === "PUT"), "no se fusiona")
})

test("rechazar un PR ya cerrado o ajeno: no hace nada", async () => {
  for (const bad of [{ state: "closed" as const }, { merged: true }, { head: "feature/x" }]) {
    const { gh, calls } = fakeGithub(undefined, { pulls: { 7: pull(bad) } })
    assert.deepEqual(await rejectPost(gh, 7), { kind: "inactive" })
    assert.ok(!calls.some((c) => c.method !== "GET"))
  }
})

// ---------------------------------------------------------------- editar
const revision = (over: Record<string, unknown> = {}) => ({
  title: fm.title,
  seoTitle: fm.seoTitle,
  description: fm.description,
  categories: fm.categories,
  tags: fm.tags,
  coverPhoto: null,
  coverLabel: fm.coverLabel,
  photoAlts: [],
  body: "Parrafo uno.",
  ...over,
})

function fakeAi(impl: (r: any) => unknown) {
  const requests: any[] = []
  const ai: AiClient = {
    generate: async (r: any) => {
      requests.push(r)
      return impl(r) as any
    },
  }
  return { ai, requests }
}

const MODELS = { write: "w", meta: "m" }
function editInput(g: ReturnType<typeof fakeGithub>, ai: AiClient, over: Record<string, unknown> = {}) {
  return {
    gh: g.gh,
    pr: 7,
    text: "Cambia el precio a 100 pesos.",
    photos: [] as { file_id: string }[],
    download: async () => new Uint8Array([1, 2, 3]),
    ai,
    models: MODELS,
    netlifySite: "mi-sitio",
    ...over,
  }
}

test("editar: un commit nuevo en la misma rama (sin crear rama) y vista previa del mismo PR", async () => {
  const g = setup("Parrafo uno.\n\nCuesta [CONFIRMAR: precio].", { draft: true })
  const { ai, requests } = fakeAi(() => revision({ body: "Parrafo uno.\n\nCuesta 100 pesos." }))
  const r = await applyEdit(editInput(g, ai))
  assert.equal(r.kind, "edited")
  if (r.kind !== "edited") return
  assert.deepEqual(r.pendingMarks, [])
  assert.equal(r.previewUrl, "https://deploy-preview-7--mi-sitio.netlify.app/blog/mi-post/")
  assert.equal(r.isDraftPr, true, "sigue en borrador hasta aprobar")

  const tree = g.calls.find((c) => c.path === "/git/trees")!.body
  assert.equal(tree.tree.length, 1)
  assert.equal(tree.tree[0].path, PATH)
  assert.match(tree.tree[0].content, /Cuesta 100 pesos\./)
  assert.ok(!tree.tree[0].content.includes("[CONFIRMAR"))
  assert.deepEqual(g.calls.find((c) => c.path === "/git/commits")!.body.parents, ["base-sha"])
  const upd = g.calls.find((c) => c.method === "PATCH")!
  assert.equal(upd.path, "/git/refs/heads/post/mi-post")
  assert.deepEqual(upd.body, { sha: "commit-1", force: false })
  assert.ok(!g.calls.some((c) => c.path === "/git/refs" && c.method === "POST"), "no crea otra rama")

  // El modelo ve el borrador actual y la peticion, no el slug ni la fecha.
  assert.match(requests[0].user, /Parrafo uno\./)
  assert.match(requests[0].user, /Cambia el precio a 100 pesos\./)
  assert.ok(!requests[0].user.includes('"slug"') && !requests[0].user.includes("2026-11-30"))
  assert.equal(requests[0].model, "w")
})

test("editar nunca escribe en la rama base", async () => {
  const g = setup("Parrafo uno.")
  const { ai } = fakeAi(() => revision({ body: "Parrafo cambiado." }))
  await applyEdit(editInput(g, ai))
  for (const c of g.calls.filter((x) => x.method !== "GET")) {
    assert.ok(!/heads\/master/.test(c.path), c.path)
    assert.ok(!/refs\/heads\/master/.test(JSON.stringify(c.body ?? "")))
  }
})

test("editar con foto nueva: sigue la numeracion, se descarga una vez, se sube y la portada se conserva", async () => {
  const g = setup("Parrafo uno con varias palabras.\n\n![Detalle](/images/posts/mi-post-3.jpg)")
  let downloads = 0
  const { ai, requests } = fakeAi(() =>
    revision({ photoAlts: ["Una laptop con una hoja de calculo"], body: "Parrafo uno con varias palabras.\n\n{{foto:1}}\n\nFin." }),
  )
  const r = await applyEdit(
    editInput(g, ai, {
      photos: [{ file_id: "nueva-1" }],
      download: async (id: string) => (downloads++, assert.equal(id, "nueva-1"), new Uint8Array([9, 9])),
    }),
  )
  assert.equal(r.kind, "edited")
  assert.equal(downloads, 1)
  assert.equal(requests[0].images.length, 1)
  assert.match(requests[0].user, /Fotos nuevas: 1/)
  const tree = g.calls.find((c) => c.path === "/git/trees")!.body.tree
  // El post ya usa -1 (portada) y -3 (cuerpo): la nueva es la -4.
  assert.deepEqual(tree.map((e: any) => e.path), [PATH, "public/images/posts/mi-post-4.jpg"])
  assert.match(tree[0].content, /!\[Una laptop con una hoja de calculo\]\(\/images\/posts\/mi-post-4\.jpg\)/)
  assert.match(tree[0].content, /cover: "\/images\/posts\/mi-post-1\.jpg"/, "la portada actual se conserva")
  assert.equal(g.calls.filter((c) => c.path === "/git/blobs").length, 1)
})

test("editar un post sin portada: la primera foto nueva pasa a ser la portada", async () => {
  const g = setup("Parrafo uno.", {}, { cover: undefined, coverLabel: undefined })
  const { ai } = fakeAi(() => revision({ coverLabel: "Un escritorio", photoAlts: ["Escritorio"], body: "Parrafo uno." }))
  await applyEdit(editInput(g, ai, { photos: [{ file_id: "f1" }] }))
  const content = g.calls.find((c) => c.path === "/git/trees")!.body.tree[0].content
  assert.match(content, /cover: "\/images\/posts\/mi-post-1\.jpg"/)
  assert.match(content, /coverLabel: "Un escritorio"/)
})

test("editar sin cambios reales: no hay commit", async () => {
  const body = "Parrafo uno."
  const g = setup(body)
  const { ai } = fakeAi(() => revision({ body }))
  assert.deepEqual(await applyEdit(editInput(g, ai)), { kind: "unchanged" })
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

test("editar un borrador cerrado o ajeno: no llama a la IA ni escribe", async () => {
  const g = fakeGithub(undefined, { pulls: { 7: pull({ state: "closed" }) }, files: { [PATH]: md("x") } })
  const { ai, requests } = fakeAi(() => revision())
  assert.deepEqual(await applyEdit(editInput(g, ai)), { kind: "inactive" })
  assert.equal(requests.length, 0)
})

test("editar: una categoria inventada por la IA no llega al repo", async () => {
  const g = setup("Parrafo uno.")
  const { ai } = fakeAi(() => ({ ...revision({ body: "Otro." }), categories: ["Inventada"] }))
  await assert.rejects(applyEdit(editInput(g, ai)), DraftError)
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

test("editar: saltos de linea doblemente escapados tambien se corrigen", async () => {
  const g = setup("Parrafo uno.")
  const { ai } = fakeAi(() => revision({ body: "Parrafo uno.\\n\\n## Nuevo\\n\\nTexto nuevo." }))
  await applyEdit(editInput(g, ai))
  const content = g.calls.find((c) => c.path === "/git/trees")!.body.tree[0].content as string
  assert.ok(!content.includes("\\n"))
  assert.match(content, /\n\n## Nuevo\n\nTexto nuevo\./)
})

test("editar: si el archivo no es de formato del bot, falla sin escribir", async () => {
  const g = fakeGithub(undefined, { pulls: { 7: pull() }, files: { [PATH]: "sin frontmatter" } })
  const { ai } = fakeAi(() => revision())
  await assert.rejects(applyEdit(editInput(g, ai)), DraftError)
  assert.ok(!g.calls.some((c) => c.method !== "GET"))
})

// ---------------------------------------------------------------- parseBotPost
test("parseBotPost lee de vuelta lo que escribe serializeFrontmatter (acentos, comillas y dos puntos)", () => {
  const original: Fm = {
    ...fm,
    title: 'Cómo "registrar" tu negocio: guía #1 (2026)',
    tags: ["SEO: local Puebla", "Pymes", "ñandú"],
  }
  const parsed = parseBotPost(`${serializeFrontmatter(original)}\n\nCuerpo.\n\n## Seccion\n\nTexto.\n`)
  // "language: es" es el valor por defecto: no se escribe, y el schema lo repone al leer.
  const { language: _omitted, ...expected } = original
  assert.deepEqual(parsed.frontmatter, expected)
  assert.equal(blogSchema.parse(parsed.frontmatter).language, "es")
  assert.equal(parsed.body, "Cuerpo.\n\n## Seccion\n\nTexto.\n")
})
