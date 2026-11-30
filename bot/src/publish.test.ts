import { test } from "node:test"
import assert from "node:assert/strict"
import type { Draft } from "./draft.ts"
import { FAKE_TOKEN as TOKEN, fakeGithub } from "./fake-github.ts"
import { GithubClient, GithubError } from "./github.ts"
import { listExistingSlugs, publishDraft, MAX_PHOTOS_PER_POST, previewUrl } from "./publish.ts"

const draft = (photoAlts: string[], body: string, over: Partial<Draft> = {}): Draft => ({
  mode: "writer",
  frontmatter: {
    title: "Titulo de prueba",
    date: "2026-11-30",
    description: "Descripcion.",
    slug: "titulo-de-prueba",
    language: "es",
    categories: ["PyMEs"],
    tags: ["a"],
    featured: false,
    coverLabel: "Portada",
  },
  body,
  photoAlts,
  coverPhoto: photoAlts.length ? 1 : null,
  suggestions: [],
  pendingMarks: [],
  foreignFigures: [],
  ...over,
})

const photos = (n: number) => Array.from({ length: n }, (_, i) => ({ file_id: `f${i + 1}`, file_size: 1000 }))
const okDownload = async () => new Uint8Array([1, 2, 3, 4])

test("camino feliz: rama post/<slug>, un commit con .md e imagenes, PR y vista previa", async () => {
  const { gh, calls } = fakeGithub()
  const r = await publishDraft(draft(["a", "b", "c"], "x\n\n{{foto:2}}\n"), photos(3), {
    gh,
    download: okDownload,
    netlifySite: "mi-sitio",
  })
  assert.equal(r.branch, "post/titulo-de-prueba")
  assert.equal(r.prNumber, 42)
  assert.equal(r.previewUrl, "https://deploy-preview-42--mi-sitio.netlify.app/blog/titulo-de-prueba/")
  assert.deepEqual(r.unusedPhotos, [3])

  const tree = calls.find((c) => c.path === "/git/trees")!.body
  assert.equal(tree.base_tree, "tree-0")
  assert.deepEqual(tree.tree.map((e: any) => e.path), [
    "src/content/blog/titulo-de-prueba.md",
    "public/images/posts/titulo-de-prueba-1.jpg",
    "public/images/posts/titulo-de-prueba-2.jpg",
  ])
  assert.match(tree.tree[0].content, /^---\ntitle: "Titulo de prueba"/)
  assert.equal(calls.filter((c) => c.path === "/git/commits" && c.method === "POST").length, 1, "un solo commit")
  const pr = calls.find((c) => c.path === "/pulls")!.body
  assert.equal(pr.head, "post/titulo-de-prueba")
  assert.equal(pr.base, "master")
})

test("el bot nunca escribe en la rama base ni modifica refs existentes", () => {
  return (async () => {
    const { gh, calls } = fakeGithub()
    await publishDraft(draft(["a"], "x"), photos(1), { gh, download: okDownload, netlifySite: "s" })
    const writes = calls.filter((c) => c.method !== "GET")
    for (const w of writes) {
      assert.ok(!/refs\/heads\/master/.test(JSON.stringify(w.body ?? "")), "no crea master")
      assert.ok(!/heads\/master/.test(w.path), "no toca master")
      assert.notEqual(w.method, "PATCH")
      assert.notEqual(w.method, "PUT")
    }
    const ref = calls.find((c) => c.path === "/git/refs")!
    assert.equal(ref.body.ref, "refs/heads/post/titulo-de-prueba")
    await assert.rejects(gh.createBranch("master", "x"), /post\/\*/)
    await assert.rejects(gh.deleteBranch("master"), /post\/\*/)
    await assert.rejects(gh.createBranch("post/../master", "x"), /post\/\*/)
  })()
})

test("GitHub recibe User-Agent y Authorization; el token no aparece en los errores", async () => {
  const { gh, calls } = fakeGithub((m, p) => (p === "/pulls" ? { status: 500, message: "boom" } : undefined))
  await assert.rejects(
    publishDraft(draft(["a"], "x"), photos(1), { gh, download: okDownload, netlifySite: "s" }),
    (e: unknown) => {
      assert.ok(e instanceof GithubError)
      assert.ok(!e.message.includes(TOKEN) && !e.message.includes("github_pat"))
      return true
    },
  )
  assert.equal(calls[0].headers["User-Agent"], "post-bot")
  assert.match(calls[0].headers.Authorization, /^Bearer /)
})

test("si falla la creacion del PR se borra la rama y no queda nada a medias", async () => {
  const { gh, calls } = fakeGithub((m, p) => (p === "/pulls" ? { status: 422, message: "Validation Failed" } : undefined))
  await assert.rejects(publishDraft(draft(["a"], "x"), photos(1), { gh, download: okDownload, netlifySite: "s" }), GithubError)
  const del = calls.find((c) => c.method === "DELETE")!
  assert.equal(del.path, "/git/refs/heads/post/titulo-de-prueba")
})

test("si falla una descarga no se escribe nada en GitHub", async () => {
  const { gh, calls } = fakeGithub()
  await assert.rejects(
    publishDraft(draft(["a", "b"], "{{foto:2}}"), photos(2), {
      gh,
      download: async (id) => {
        if (id === "f2") throw new Error("descarga fallida")
        return new Uint8Array([1])
      },
      netlifySite: "s",
    }),
  )
  assert.equal(calls.length, 0)
})

test("si falla la creacion de un blob no se crea la rama", async () => {
  const { gh, calls } = fakeGithub((m, p) => (p === "/git/blobs" ? { status: 500, message: "x" } : undefined))
  await assert.rejects(publishDraft(draft(["a"], "x"), photos(1), { gh, download: okDownload, netlifySite: "s" }), GithubError)
  assert.ok(!calls.some((c) => c.path === "/git/refs"))
  assert.ok(!calls.some((c) => c.path === "/pulls"))
})

test("con datos por confirmar el PR se abre como borrador; si el repo no lo admite, como PR normal", async () => {
  const d = draft(["a"], "x", { pendingMarks: ["[CONFIRMAR: precio]"] })
  const a = fakeGithub()
  const r1 = await publishDraft(d, photos(1), { gh: a.gh, download: okDownload, netlifySite: "s" })
  assert.equal(a.calls.find((c) => c.path === "/pulls")!.body.draft, true)
  assert.equal(r1.isDraftPr, true)

  let first = true
  const b = fakeGithub((m, p, body) => {
    if (p === "/pulls" && body.draft && first) {
      first = false
      return { status: 422, message: "Draft pull requests are not supported in this repository" }
    }
  })
  const r2 = await publishDraft(d, photos(1), { gh: b.gh, download: okDownload, netlifySite: "s" })
  assert.equal(r2.isDraftPr, false)
  assert.equal(b.calls.filter((c) => c.path === "/pulls").length, 2)
})

test("peor caso (8 fotos usadas): las llamadas externas quedan por debajo del limite de 50", async () => {
  const n = MAX_PHOTOS_PER_POST
  const markers = Array.from({ length: n }, (_, i) => `{{foto:${i + 1}}}`).join("\n\n")
  const { gh, calls } = fakeGithub()
  let downloads = 0
  await publishDraft(draft(Array(n).fill("alt"), markers), photos(n), {
    gh,
    download: async () => (downloads++, new Uint8Array([1])),
    netlifySite: "s",
  })
  const github = calls.length
  const telegramFile = downloads * 2 // getFile + descarga
  const ai = 3 // 1 redaccion + hasta 2 reintentos de descripcion
  const telegramMessages = 4
  const listing = 2 // listado de slugs (antes de publicar)
  const total = github + telegramFile + ai + telegramMessages + listing
  assert.equal(downloads, n)
  assert.ok(total <= 45, `subrequests estimados: ${total}`)
})

test("listExistingSlugs une archivos del blog (sin carpetas) y ramas post/* pendientes", async () => {
  const { gh } = fakeGithub()
  assert.deepEqual([...(await listExistingSlugs(gh))].sort(), ["a", "b", "pendiente"])
})

test("la URL de la vista previa usa el numero de PR y el subdominio de Netlify", () => {
  assert.equal(previewUrl("romantic-benz-c8c60c", 7, "mi-post"), "https://deploy-preview-7--romantic-benz-c8c60c.netlify.app/blog/mi-post/")
})

test("un repo mal escrito se rechaza", () => {
  assert.throws(() => new GithubClient({ token: "t", repo: "sin-barra", baseBranch: "master" }), GithubError)
})
