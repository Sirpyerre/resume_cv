import { test } from "node:test"
import assert from "node:assert/strict"
import { detectMode, isSmallTalk, parseCommand, resolveMode } from "./modes.ts"

const words = (n: number) => Array.from({ length: n }, (_, i) => `palabra${i}`).join(" ")
const paragraphs = (count: number, w: number) => Array.from({ length: count }, () => words(w)).join("\n\n")

test("ideas sueltas cortas -> redactor", () => {
  assert.equal(detectMode("quiero un post sobre google maps para dentistas de puebla"), "writer")
})

test("lista de puntos -> redactor aunque sea larga", () => {
  const list = Array.from({ length: 12 }, (_, i) => `- idea numero ${i} ${words(15)}`).join("\n")
  assert.equal(detectMode(list), "writer")
})

test("texto completo con varios parrafos -> editor", () => {
  assert.equal(detectMode(paragraphs(5, 60)), "editor")
})

test("texto con encabezados markdown y extension media -> editor", () => {
  assert.equal(detectMode(`## Introduccion\n\n${words(70)}\n\n## Pasos\n\n${words(70)}`), "editor")
})

test("un solo parrafo largo sin estructura -> redactor (en duda, redactor)", () => {
  assert.equal(detectMode(words(300)), "writer")
})

test("comandos: /redactar y /editar fuerzan el modo", () => {
  const w = resolveMode("/redactar " + paragraphs(5, 60))
  assert.equal(w.mode, "writer")
  assert.equal(w.forced, true)
  assert.ok(!w.text.startsWith("/"))

  const e = resolveMode("/editar nota corta")
  assert.equal(e.mode, "editor")
  assert.equal(e.forced, true)
  assert.equal(e.text, "nota corta")
})

test("comando con mencion del bot y mayusculas", () => {
  assert.equal(parseCommand("/Redactar@PedroRojasLatBlogBot ideas").command, "redactar")
})

test("sin comando no se fuerza el modo", () => {
  const d = resolveMode("ideas para un post")
  assert.equal(d.forced, false)
  assert.equal(d.command, null)
})

test("/start se reconoce sin texto", () => {
  assert.deepEqual(parseCommand("/start"), { command: "start", rest: "" })
})

test("un texto que solo menciona un comando a la mitad no es comando", () => {
  assert.equal(parseCommand("hola /redactar esto").command, null)
})

test("isSmallTalk: saludos, preguntas al bot y 1-2 palabras", () => {
  for (const t of ["hola", "Hola!", "buenas tardes", "¿Quién eres?", "Qué haces", "gracias", "ok", "prueba", "test 123", "como funcionas?", "ayuda"]) {
    assert.equal(isSmallTalk(t), true, t)
  }
})

test("isSmallTalk: ideas reales no se bloquean", () => {
  for (const t of [
    "post sobre google maps",
    "quiero un post sobre por que un dentista necesita ficha en maps",
    "Excel vs sistema web para pymes",
    "hola, quiero un post sobre sitios web para dentistas en Puebla",
  ]) {
    assert.equal(isSmallTalk(t), false, t)
  }
})

test("isSmallTalk ignora el comando y no marca texto vacio", () => {
  assert.equal(isSmallTalk(""), false)
  assert.equal(isSmallTalk("/redactar hola"), true) // el comando se aplica antes, en el consumidor
})
