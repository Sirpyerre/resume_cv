// Validacion y reparacion de lo que devuelve la IA antes de crear el PR.

import { categories, type BlogFrontmatter } from "../../src/lib/blog-schema.ts"

export class DraftError extends Error {}

export type Category = (typeof categories)[number]

export const MAX_DESCRIPTION = 160

/** "Cómo registrar tu negocio" -> "como-registrar-tu-negocio" */
export function slugify(input: string, maxLength = 80): string {
  const base = input
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
  if (!base) throw new DraftError("No pude generar un slug válido para el post")
  if (base.length <= maxLength) return base
  const cut = base.slice(0, maxLength)
  const lastDash = cut.lastIndexOf("-")
  return (lastDash > 20 ? cut.slice(0, lastDash) : cut).replace(/-+$/g, "")
}

/** Si el slug ya existe, agrega -2, -3... hasta encontrar uno libre. */
export function uniqueSlug(slug: string, existing: ReadonlySet<string>): string {
  if (!existing.has(slug)) return slug
  for (let n = 2; n < 1000; n++) {
    const candidate = `${slug}-${n}`
    if (!existing.has(candidate)) return candidate
  }
  throw new DraftError("No encontré un slug libre para el post")
}

/** Quita categorias fuera de la lista permitida. Sin ninguna valida, no hay PR. */
export function normalizeCategories(proposed: readonly string[]): Category[] {
  const allowed = new Set<string>(categories)
  const valid = [...new Set(proposed.filter((c) => allowed.has(c)))] as Category[]
  if (valid.length === 0) {
    throw new DraftError(`La IA no propuso ninguna categoría válida. Permitidas: ${categories.join(", ")}`)
  }
  return valid
}

/**
 * Garantiza descripcion <= 160 caracteres: la regenera (hasta `attempts`
 * veces) y, si no alcanza, la recorta en un limite de palabra.
 */
export async function fixDescription(
  description: string,
  regenerate: (tooLong: string) => Promise<string>,
  max = MAX_DESCRIPTION,
  attempts = 2,
): Promise<string> {
  let current = description.trim()
  for (let i = 0; i < attempts && current.length > max; i++) {
    current = (await regenerate(current)).trim()
  }
  if (current.length <= max) return current
  const cut = current.slice(0, max)
  const lastSpace = cut.lastIndexOf(" ")
  return (lastSpace > 40 ? cut.slice(0, lastSpace) : cut).replace(/[\s,;:.\-–—]+$/g, "")
}

/** Marcas [CONFIRMAR: ...] que la IA dejo donde faltaba un dato. */
export function findPendingMarks(text: string): string[] {
  // Sin repetir: la misma marca puede aparecer en el alt, la etiqueta de portada y la lista.
  return [...new Set(text.match(/\[CONFIRMAR[^\]]*\]/g) ?? [])]
}

const FIGURE_RE = /(?<![\p{L}\d])\$?\d[\d.,]*%?/gu

function stripNoise(text: string): string {
  return text
    .replace(/\[CONFIRMAR[^\]]*\]/g, " ")
    .replace(/\{\{foto:\d+\}\}/g, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/https?:\/\/\S+/g, " ")
}

/** 1,500.00 / $1500 / 1.500 -> "1500" (conserva % y distingue dinero). */
function normalizeFigure(raw: string): string {
  const percent = raw.endsWith("%") ? "%" : ""
  const money = raw.startsWith("$") ? "$" : ""
  const digits = raw.replace(/[^\d]/g, "")
  return `${money}${digits}${percent}`
}

function figuresIn(text: string): Map<string, string> {
  const out = new Map<string, string>()
  for (const m of stripNoise(text).matchAll(FIGURE_RE)) {
    const raw = m[0].replace(/[.,]+$/, "")
    const norm = normalizeFigure(raw)
    const digitsOnly = norm.replace(/\D/g, "")
    // Digitos sueltos (1-9) sin dinero ni porcentaje describen estructura
    // ("3 pasos"): no se tratan como dato factual.
    if (digitsOnly.length < 2 && !norm.includes("$") && !norm.includes("%")) continue
    out.set(norm, raw)
  }
  return out
}

/**
 * Cifras (precios, porcentajes, años, cantidades de 2+ digitos) que aparecen
 * en la salida pero no en el mensaje del usuario: candidatas a dato inventado.
 */
export function findForeignFigures(userInput: string, generated: string): string[] {
  const known = figuresIn(userInput)
  const found: string[] = []
  for (const [norm, raw] of figuresIn(generated)) {
    // "$1500" en la salida es conocido si el usuario escribio 1500 (y al reves).
    const bare = norm.replace(/^\$/, "")
    if (!known.has(norm) && !known.has(bare) && !known.has(`$${bare}`)) found.push(raw)
  }
  return found
}

export type FrontmatterInput = Omit<BlogFrontmatter, "date"> & { date: string }

/**
 * A veces el modelo devuelve los saltos de linea doblemente escapados: el JSON
 * trae la secuencia de dos caracteres "\\n" en lugar de un salto real, y el post
 * se ve en una sola linea con "##" y "-" sueltos. Solo se corrige cuando hay
 * varias secuencias literales y dominan sobre los saltos reales, para no tocar
 * un "\\n" legitimo dentro de un bloque de codigo.
 */
export function fixLiteralNewlines(text: string): string {
  const literal = (text.match(/(?:\\r)?\\n/g) ?? []).length
  const real = (text.match(/\n/g) ?? []).length
  if (literal < 2 || literal <= real) return text
  return text.replace(/(?:\\r)?\\n/g, "\n")
}

/** Para campos de una sola linea (titulo, descripcion): un "\\n" literal sobra. */
export const stripLiteralNewlines = (text: string): string => text.replace(/(?:\\r)?\\n/g, " ").replace(/\s+/g, " ").trim()
