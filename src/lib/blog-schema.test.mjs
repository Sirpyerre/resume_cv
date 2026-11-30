import { test } from "node:test"
import assert from "node:assert/strict"
import { blogSchema, categories } from "./blog-schema.ts"

// Frontmatter copiado de src/content/blog/como-registrar-negocio-en-google-maps.md
const realPost = {
  title: "Cómo registrar tu negocio en Google Maps (y que te encuentren clientes cerca)",
  seoTitle: "Cómo registrar tu negocio en Google Maps paso a paso",
  date: "2026-11-25",
  description: "Registra tu negocio en Google Maps con el Perfil de Negocio.",
  slug: "como-registrar-negocio-en-google-maps",
  categories: ["SEO Local", "PyMEs"],
  tags: ["Google Maps", "SEO local Puebla"],
  featured: false,
  cover: "/images/posts/como-registrar-negocio-google-maps.jpg",
  coverLabel: "Una persona consulta Google Maps.",
}

test("acepta el frontmatter de un post real y aplica defaults", () => {
  const out = blogSchema.parse(realPost)
  assert.equal(out.language, "es")
  assert.ok(out.date instanceof Date)
})

test("rechaza una categoria inventada", () => {
  const r = blogSchema.safeParse({ ...realPost, categories: ["Categoria Inventada"] })
  assert.equal(r.success, false)
})

test("rechaza un post sin categorias", () => {
  assert.equal(blogSchema.safeParse({ ...realPost, categories: [] }).success, false)
})

test("expone las categorias permitidas", () => {
  assert.ok(categories.includes("SEO Local"))
})
