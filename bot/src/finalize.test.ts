import { test } from "node:test"
import assert from "node:assert/strict"
import {
  DraftError,
  findForeignFigures,
  findPendingMarks,
  fixDescription,
  normalizeCategories,
  slugify,
  uniqueSlug,
} from "./finalize.ts"

// --- slug ---
test("slugify quita acentos, signos y mayusculas", () => {
  assert.equal(slugify("¿Cómo registrar tu negocio en Google Maps?"), "como-registrar-tu-negocio-en-google-maps")
})

test("slugify recorta en limite de palabra y rechaza vacio", () => {
  const long = slugify("palabra ".repeat(40))
  assert.ok(long.length <= 80 && !long.endsWith("-"))
  assert.throws(() => slugify("¿¡?!"), DraftError)
})

test("slug duplicado: se genera uno distinto", () => {
  const existing = new Set(["mi-post", "mi-post-2"])
  assert.equal(uniqueSlug("mi-post", existing), "mi-post-3")
  assert.equal(uniqueSlug("otro", existing), "otro")
})

// --- categorias ---
test("categoria inventada: se descarta y se conservan las validas", () => {
  assert.deepEqual(normalizeCategories(["SEO Local", "Categoria Inventada", "SEO Local"]), ["SEO Local"])
})

test("solo categorias invalidas: no se crea el PR", () => {
  assert.throws(() => normalizeCategories(["Inventada"]), DraftError)
})

// --- descripcion ---
test("descripcion dentro de rango no se toca ni se regenera", async () => {
  let calls = 0
  const out = await fixDescription("Texto corto", async () => (calls++, "x"))
  assert.equal(out, "Texto corto")
  assert.equal(calls, 0)
})

test("descripcion larga: se regenera y se acepta si cabe", async () => {
  const long = "a".repeat(200)
  const out = await fixDescription(long, async () => "Descripcion ajustada de menos de 160 caracteres")
  assert.equal(out, "Descripcion ajustada de menos de 160 caracteres")
})

test("la regeneracion sigue siendo larga: se recorta en limite de palabra", async () => {
  const long = "palabra ".repeat(40).trim()
  let calls = 0
  const out = await fixDescription(long, async (d) => (calls++, d))
  assert.equal(calls, 2)
  assert.ok(out.length <= 160)
  assert.ok(!out.endsWith(" "))
})

// --- datos inventados ---
test("marcas [CONFIRMAR] se detectan", () => {
  assert.deepEqual(findPendingMarks("Cuesta [CONFIRMAR: precio] y dura [CONFIRMAR: plazo]."), [
    "[CONFIRMAR: precio]",
    "[CONFIRMAR: plazo]",
  ])
  assert.deepEqual(findPendingMarks("sin marcas"), [])
})

test("cifras que no estaban en el mensaje se marcan como ajenas", () => {
  const input = "Quiero un post sobre sitios web para dentistas en Puebla."
  const out = "Un sitio web cuesta desde $8,500 y tarda 15 días. El 70% de los pacientes busca en Google."
  const foreign = findForeignFigures(input, out)
  assert.ok(foreign.some((f) => f.includes("8,500")))
  assert.ok(foreign.some((f) => f.includes("15")))
  assert.ok(foreign.some((f) => f.includes("70%")))
})

test("cifras que el usuario si dio no se marcan, aunque cambie el formato", () => {
  const input = "El plan basico cuesta 8500 pesos y el sitio tarda 15 dias."
  const out = "El plan básico cuesta $8,500 y el sitio tarda 15 días."
  assert.deepEqual(findForeignFigures(input, out), [])
})

test("estructura (1-9), marcadores de foto, URLs y [CONFIRMAR] no cuentan", () => {
  const out = [
    "Estos son 3 pasos.",
    "{{foto:12}}",
    "<iframe src=\"https://www.youtube-nocookie.com/embed/ab12cd34ef5\"></iframe>",
    "https://youtu.be/ab12cd34ef5",
    "Cuesta [CONFIRMAR: precio 15000].",
  ].join("\n")
  assert.deepEqual(findForeignFigures("ideas", out), [])
})

test("un año inventado tambien se detecta", () => {
  assert.deepEqual(findForeignFigures("ideas generales", "Desde 2015 trabajamos así."), ["2015"])
})

// ---------- saltos de linea doblemente escapados ----------
import { fixLiteralNewlines, stripLiteralNewlines } from "./finalize.ts"

// Fragmento real del PR #46: la IA devolvio la secuencia \n como texto.
const REAL_BROKEN =
  "Cada semana alguien abre varios archivos de Excel.\\n\\nUna solución es pasar esos reportes a un sistema web.\\n\\n\\n\\n## Qué significa automatizar\\n\\nEn términos prácticos, el cambio busca:\\n\\n- Evitar el copiar y pegar.\\n- Tener una sola versión.\\n\\n### 1. Entender el reporte\\n\\nPrimero se revisa cómo se arma hoy."

test("saltos de linea literales (\\n como texto) se convierten en saltos reales", () => {
  const out = fixLiteralNewlines(REAL_BROKEN)
  assert.ok(!out.includes("\\n"), "no debe quedar ninguna secuencia literal")
  assert.match(out, /^Cada semana alguien abre varios archivos de Excel\.\n\nUna solución/)
  assert.match(out, /\n\n## Qué significa automatizar\n\n/)
  assert.match(out, /\n- Evitar el copiar y pegar\.\n- Tener una sola versión\./)
})

test("un texto con saltos reales no se toca", () => {
  const ok = "Parrafo uno.\n\nParrafo dos.\n\n## Titulo\n\n- a\n- b"
  assert.equal(fixLiteralNewlines(ok), ok)
})

test("un \\n legitimo aislado (por ejemplo en codigo) no se toca", () => {
  const code = "Usa `console.log(\"hola\\n\")` para imprimir.\n\nSegundo parrafo.\n\nTercero."
  assert.equal(fixLiteralNewlines(code), code)
})

test("campos de una linea: el \\n literal se vuelve un espacio", () => {
  assert.equal(stripLiteralNewlines("Titulo\\nSegunda linea"), "Titulo Segunda linea")
})

test("las marcas [CONFIRMAR] repetidas se cuentan una sola vez", () => {
  assert.deepEqual(findPendingMarks("[CONFIRMAR: a] y otra vez [CONFIRMAR: a] y [CONFIRMAR: b]"), ["[CONFIRMAR: a]", "[CONFIRMAR: b]"])
})
