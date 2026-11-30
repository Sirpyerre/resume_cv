// Prueba A/B a ciegas del modo redactor con TUS ideas sueltas.
//
//   read -s ANTHROPIC_API_KEY; export ANTHROPIC_API_KEY      (clave en tu terminal, no en el chat)
//   node scripts/ab-test.ts ideas.txt claude-sonnet-5-5 claude-haiku-5-5
//
// Genera el articulo con cada modelo usando exactamente el mismo flujo del bot,
// escribe ab-A.md y ab-B.md en orden al azar y guarda cual es cual en
// ab-clave.json. Lee A y B, decide, y SOLO despues abre la clave.
// `--dry` usa una IA simulada (no gasta nada) para comprobar el script.

import fs from "node:fs"
import { createAnthropicClient, type AiClient } from "../src/ai.ts"
import { buildDraft, todayMx } from "../src/draft.ts"

const args = process.argv.slice(2).filter((a) => a !== "--dry")
const dry = process.argv.includes("--dry")
const [inputFile, ...models] = args
if (!inputFile || models.length < 2) {
  console.error("Uso: node scripts/ab-test.ts ideas.txt <modelo-1> <modelo-2> [--dry]")
  process.exit(1)
}

const text = fs.readFileSync(inputFile, "utf8").trim()
const META_MODEL = "claude-haiku-5-5"

const stubAi: AiClient = {
  async generate(req: any) {
    const label = req.model
    return {
      title: `Titulo de prueba (${label})`,
      seoTitle: "SEO",
      description: "Descripcion de prueba.",
      slug: "prueba-ab",
      categories: ["PyMEs"],
      tags: ["a", "b"],
      coverPhoto: null,
      coverLabel: "",
      photoAlts: [],
      body: `Cuerpo simulado generado por ${label}.\n\n## Seccion\n\nTexto.`,
      suggestions: [],
    } as any
  },
}

let ai: AiClient = stubAi
if (!dry) {
  const key = process.env.ANTHROPIC_API_KEY
  if (!key) {
    console.error("Falta ANTHROPIC_API_KEY en el entorno (usa: read -s ANTHROPIC_API_KEY; export ANTHROPIC_API_KEY).")
    process.exit(1)
  }
  ai = createAnthropicClient(key)
}

const order = [...models].sort(() => Math.random() - 0.5)
const labels = ["A", "B", "C", "D"]
const key: Record<string, string> = {}

for (const [i, model] of order.entries()) {
  const label = labels[i]
  key[label] = model
  const started = Date.now()
  const draft = await buildDraft(
    { mode: "writer", text, photoCount: 0, youtubeIds: [], existingSlugs: new Set(), today: todayMx() },
    ai,
    { write: model, meta: META_MODEL },
  )
  const words = draft.body.split(/\s+/).filter(Boolean).length
  const out = [
    `# Opcion ${label}`,
    "",
    `**Titulo:** ${draft.frontmatter.title}`,
    `**Descripcion (${draft.frontmatter.description.length} car.):** ${draft.frontmatter.description}`,
    `**Categorias:** ${draft.frontmatter.categories.join(", ")}  |  **Etiquetas:** ${draft.frontmatter.tags.join(", ")}`,
    `**Palabras del cuerpo:** ${words}  |  **Datos por confirmar:** ${draft.pendingMarks.length}  |  **Cifras que no dijiste:** ${draft.foreignFigures.length} ${draft.foreignFigures.join(", ")}`,
    "",
    "---",
    "",
    draft.body,
  ].join("\n")
  fs.writeFileSync(`ab-${label}.md`, out)
  console.log(`Opcion ${label} lista (${((Date.now() - started) / 1000).toFixed(1)} s)`)
}

fs.writeFileSync("ab-clave.json", JSON.stringify(key, null, 2))
console.log("\nLee ab-A.md y ab-B.md y decide cual prefieres.")
console.log("Criterios: voz natural en espanol de Mexico, no inventa datos, sigue tus indicaciones, estructura util.")
console.log("SOLO despues abre ab-clave.json para ver que modelo era cual.")
