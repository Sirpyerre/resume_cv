import { z } from "zod"

// Fuente unica del schema del frontmatter del blog. Lo importan
// src/content.config.ts (Astro) y bot/ (Worker de Telegram), asi que este
// modulo no debe importar nada de `astro:*`.

export const categories = [
  "SEO Local",
  "Casos de Estudio",
  "Desarrollo Web",
  "PyMEs",
  "Emprendimiento",
  "Web Development",
  "SMBs",
] as const

export const blogSchema = z.object({
  title: z.string(),
  seoTitle: z.string().optional(),
  date: z.coerce.date(),
  description: z.string(),
  slug: z.string().optional(),
  language: z.enum(["es", "en"]).default("es"),
  translationKey: z.string().optional(),
  alternateSlug: z.string().optional(),
  categories: z.array(z.enum(categories)).min(1),
  tags: z.array(z.string()).default([]),
  featured: z.boolean().default(false),
  cover: z.string().optional(),
  coverLabel: z.string().optional(),
})

export type BlogFrontmatter = z.infer<typeof blogSchema>
