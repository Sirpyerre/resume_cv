import { test } from "node:test"
import assert from "node:assert/strict"
import { parse } from "yaml"
import { blogSchema } from "../../src/lib/blog-schema.ts"
import type { Draft } from "./draft.ts"
import { buildPostFile, serializeFrontmatter } from "./post-file.ts"

const baseDraft = (over: Partial<Draft> = {}): Draft => ({
  mode: "writer",
  frontmatter: {
    title: 'Cómo "registrar" tu negocio: guía #1 (2026)',
    seoTitle: "Registrar negocio en Google Maps",
    date: "2026-11-30",
    description: "Pasos: aparece en Maps, con acentos y 'comillas'.",
    slug: "como-registrar-tu-negocio",
    language: "es",
    categories: ["SEO Local", "PyMEs"],
    tags: ["Google Maps", "SEO: local Puebla"],
    featured: false,
    coverLabel: "Una panadería en Maps",
  },
  body: "Intro.\n\n{{foto:1}}\n\n## Paso\n\n{{foto:2}}\n\nFin.\n",
  photoAlts: ["Portada [x]", "Detalle del perfil"],
  coverPhoto: 1,
  suggestions: [],
  pendingMarks: [],
  foreignFigures: [],
  ...over,
})

test("el frontmatter generado se lee con un parser YAML real y pasa el schema del blog", () => {
  const d = baseDraft()
  const md = buildPostFile(d, 2).markdown
  const fmText = md.split("---")[1]
  const parsed = parse(fmText)
  const out = blogSchema.parse(parsed)
  assert.equal(out.title, d.frontmatter.title)
  assert.equal(out.description, d.frontmatter.description)
  assert.deepEqual(out.tags, ["Google Maps", "SEO: local Puebla"])
  assert.equal(out.cover, "/images/posts/como-registrar-tu-negocio-1.jpg")
  assert.equal(out.language, "es")
})

test("el idioma por defecto (es) no se escribe, igual que en los posts existentes", () => {
  assert.ok(!serializeFrontmatter(baseDraft().frontmatter).includes("language:"))
})

test("la portada no se repite en el cuerpo y las demas fotos si", () => {
  const f = buildPostFile(baseDraft(), 2)
  assert.ok(!f.markdown.includes("-1.jpg)"), "la plantilla ya dibuja la portada")
  assert.match(f.markdown, /!\[Detalle del perfil\]\(\/images\/posts\/como-registrar-tu-negocio-2\.jpg\)/)
  assert.deepEqual(f.images.map((i) => i.repoPath), [
    "public/images/posts/como-registrar-tu-negocio-1.jpg",
    "public/images/posts/como-registrar-tu-negocio-2.jpg",
  ])
  assert.equal(f.path, "src/content/blog/como-registrar-tu-negocio.md")
})

test("marcadores invalidos o repetidos se eliminan y las fotos sin uso se reportan", () => {
  const f = buildPostFile(baseDraft({ body: "A\n\n{{foto:9}}\n\n{{foto:2}}\n\n{{foto:2}}\n\nB", photoAlts: ["a", "b", "c"] }), 3)
  assert.equal((f.markdown.match(/!\[/g) ?? []).length, 1)
  assert.deepEqual(f.unusedPhotos, [3])
  assert.ok(!f.images.some((i) => i.index === 3), "una foto sin uso no se sube al repo")
  assert.ok(!f.markdown.includes("{{foto"))
})

test("modo editor sin marcadores: solo se usa la portada", () => {
  const f = buildPostFile(baseDraft({ mode: "editor", body: "Texto del autor." }), 3)
  assert.deepEqual(f.images.map((i) => i.index), [1])
  assert.deepEqual(f.unusedPhotos, [2, 3])
})

test("sin fotos: no hay portada ni imagenes", () => {
  const f = buildPostFile(baseDraft({ coverPhoto: null, body: "Solo texto." }), 0)
  assert.equal(f.images.length, 0)
  assert.ok(!f.markdown.includes("cover:"))
  assert.ok(!f.markdown.includes("coverLabel:"))
})

test("un alt con [CONFIRMAR: ...] no rompe la sintaxis pero sigue siendo detectable", () => {
  const f = buildPostFile(baseDraft({ photoAlts: ["x", "[CONFIRMAR: describir foto 2]"] }), 2)
  assert.match(f.markdown, /!\[\\\[CONFIRMAR: describir foto 2\\\]\]\(/)
  assert.ok(f.markdown.includes("[CONFIRMAR"))
})

// ---------- de la IA al archivo: el bug del PR #46 ----------
import { buildDraft } from "./draft.ts"

test("un cuerpo con \\n literales sale del bot como Markdown con saltos reales", async () => {
  const broken =
    "Intro del post.\\n\\n{{foto:1}}\\n\\n## Qué significa\\n\\nTexto.\\n\\n- punto uno\\n- punto dos\\n\\n### 1. Paso\\n\\nFin."
  const ai = {
    generate: async () => ({
      title: "Titulo\\ncon salto",
      seoTitle: "SEO",
      description: "Descripcion\\ncorta.",
      slug: "titulo-de-prueba",
      categories: ["PyMEs"],
      tags: ["a"],
      coverPhoto: 1,
      coverLabel: "Portada",
      photoAlts: ["Alt"],
      body: broken,
    }),
  } as any
  const draft = await buildDraft(
    { mode: "writer", text: "ideas para un post", photoCount: 1, youtubeIds: [], existingSlugs: new Set(), today: "2026-11-30" },
    ai,
    { write: "w", meta: "m" },
  )
  const f = buildPostFile(draft, 1)
  const body = f.markdown.split("---")[2]
  assert.ok(!body.includes("\\n"), "el archivo no debe contener \\n literales")
  assert.match(body, /\n\n## Qué significa\n\nTexto\.\n\n- punto uno\n- punto dos\n\n### 1\. Paso\n\nFin\.\n$/)
  assert.ok(!/\n{3,}/.test(body), "sin lineas en blanco de mas (marcador de portada retirado)")
  assert.equal(draft.frontmatter.title, "Titulo con salto")
  assert.equal(draft.frontmatter.description, "Descripcion corta.")
})
