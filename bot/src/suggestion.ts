// Formas de salida que se le piden a la IA. Se validan despues con el schema
// del blog (src/lib/blog-schema.ts) antes de crear el PR.

import { z } from "zod"
import { categories } from "../../src/lib/blog-schema.ts"

/** Modo redactor: la IA escribe el articulo completo a partir de ideas sueltas. */
export const WriterOutput = z.object({
  title: z.string(),
  seoTitle: z.string(),
  description: z.string(),
  slug: z.string(),
  categories: z.array(z.enum(categories)),
  tags: z.array(z.string()),
  // Foto (1..N) que sirve de portada, o null si no hay fotos.
  coverPhoto: z.number().nullable(),
  coverLabel: z.string(),
  // Un texto alternativo por foto, en el orden en que llegaron.
  photoAlts: z.array(z.string()),
  // Markdown sin frontmatter y sin H1. Marcadores {{foto:N}} donde va cada foto.
  body: z.string(),
})

/**
 * Modo editor: el texto del autor NO pasa por la IA. Solo se piden metadatos y
 * sugerencias; el cuerpo se toma tal cual del mensaje.
 */
export const EditorOutput = z.object({
  title: z.string(),
  seoTitle: z.string(),
  description: z.string(),
  slug: z.string(),
  categories: z.array(z.enum(categories)),
  tags: z.array(z.string()),
  coverPhoto: z.number().nullable(),
  coverLabel: z.string(),
  photoAlts: z.array(z.string()),
  // Ajustes opcionales que el usuario puede aceptar o descartar.
  suggestions: z.array(z.string()),
})

/** Edicion de un borrador existente: devuelve el cuerpo completo revisado. */
export const RevisionOutput = z.object({
  title: z.string(),
  seoTitle: z.string(),
  description: z.string(),
  categories: z.array(z.enum(categories)),
  tags: z.array(z.string()),
  // Foto NUEVA (1..M) que pasa a ser portada; null = conservar la portada actual.
  coverPhoto: z.number().nullable(),
  coverLabel: z.string(),
  // Un texto alternativo por foto NUEVA.
  photoAlts: z.array(z.string()),
  body: z.string(),
})

export const DescriptionOutput = z.object({ description: z.string() })

export type WriterOutputT = z.infer<typeof WriterOutput>
export type EditorOutputT = z.infer<typeof EditorOutput>
