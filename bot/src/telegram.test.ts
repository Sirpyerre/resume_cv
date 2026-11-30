import { test } from "node:test"
import assert from "node:assert/strict"
import { sendMessage, TelegramError } from "./telegram.ts"

const TOKEN = "123456789:AAH-secret_token_value_0123456789abc"

test("falla de red: el error no contiene el token ni la URL", async () => {
  const failing = (async () => {
    throw new Error(`fetch failed https://api.telegram.org/bot${TOKEN}/sendMessage`)
  }) as typeof fetch
  await assert.rejects(sendMessage(TOKEN, 1, "hola", {}, failing), (e: unknown) => {
    assert.ok(e instanceof TelegramError)
    assert.ok(!e.message.includes(TOKEN))
    assert.ok(!e.message.includes("api.telegram.org"))
    return true
  })
})

test("respuesta de error: el mensaje solo trae el codigo HTTP", async () => {
  const bad = (async () => new Response(`bad token ${TOKEN}`, { status: 401 })) as typeof fetch
  await assert.rejects(sendMessage(TOKEN, 1, "hola", {}, bad), (e: unknown) => {
    assert.ok(e instanceof TelegramError)
    assert.ok(!e.message.includes(TOKEN))
    assert.match(e.message, /401/)
    return true
  })
})
