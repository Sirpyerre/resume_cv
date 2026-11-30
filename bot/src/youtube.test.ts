import { test } from "node:test"
import assert from "node:assert/strict"
import { embedYoutube, extractYoutubeIds } from "./youtube.ts"

const ID = "dQw4w9WgXcQ"

test("reconoce las formas comunes de enlace", () => {
  const text = [
    `https://www.youtube.com/watch?v=${ID}`,
    `https://youtu.be/${ID}?t=10`,
    `https://m.youtube.com/watch?feature=share&v=${ID}`,
    `https://www.youtube.com/shorts/${ID}`,
    `https://www.youtube.com/embed/${ID}`,
  ].join("\n")
  assert.deepEqual(extractYoutubeIds(text), [ID])
})

test("distingue varios videos distintos", () => {
  const ids = extractYoutubeIds(`https://youtu.be/${ID} y https://youtu.be/aaaaaaaaaaa`)
  assert.deepEqual(ids, [ID, "aaaaaaaaaaa"])
})

test("ignora enlaces que no son de YouTube", () => {
  assert.deepEqual(extractYoutubeIds("https://vimeo.com/123456789 y https://example.com/watch?v=dQw4w9WgXcQ"), [])
})

test("el embed va en la posicion del enlace y usa youtube-nocookie", () => {
  const out = embedYoutube(`Antes.\nhttps://youtu.be/${ID}\nDespues.`)
  const iframe = out.indexOf("<iframe")
  assert.ok(out.indexOf("Antes.") < iframe && iframe < out.indexOf("Despues."))
  assert.ok(out.includes(`https://www.youtube-nocookie.com/embed/${ID}`))
  assert.ok(!out.includes("youtu.be"))
})

test("el embed no usa estilos inline (el CSP del sitio no los permite)", () => {
  assert.ok(!embedYoutube(`https://youtu.be/${ID}`).includes("style="))
})

test("texto sin enlaces no cambia", () => {
  assert.equal(embedYoutube("solo texto"), "solo texto")
})

test("un id invalido no puede inyectar HTML", () => {
  const out = embedYoutube(`https://youtu.be/${ID}"><script>alert(1)</script>`)
  assert.ok(!out.includes("<script>") || out.indexOf("<script>") > out.indexOf("</div>"))
  assert.ok(out.includes(`embed/${ID}"`))
})
