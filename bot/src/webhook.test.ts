import { test } from "node:test"
import assert from "node:assert/strict"
import { handleWebhook } from "./webhook.ts"

const SECRET = "s3cret-value"

export function memoryKv() {
  const m = new Map<string, string>()
  return {
    get: async (k: string) => m.get(k) ?? null,
    put: async (k: string, v: string) => void m.set(k, v),
    delete: async (k: string) => void m.delete(k),
  }
}

function setup(allowed = "111", limit?: string) {
  const sent: unknown[] = []
  const fetchCalls: unknown[] = []
  const realFetch = globalThis.fetch
  globalThis.fetch = (async (...args: unknown[]) => {
    fetchCalls.push(args)
    return new Response("{}")
  }) as typeof fetch
  const env = {
    TELEGRAM_WEBHOOK_SECRET: SECRET,
    ALLOWED_USER_IDS: allowed,
    TELEGRAM_BOT_TOKEN: "123:TOKEN",
    RATE_LIMIT_PER_HOUR: limit,
    STATE: memoryKv(),
    POST_QUEUE: { send: async (m: unknown) => void sent.push(m) },
  }
  return { env, sent, fetchCalls, restore: () => (globalThis.fetch = realFetch) }
}

function req(body: unknown, secret?: string, method = "POST") {
  const headers: Record<string, string> = { "content-type": "application/json" }
  if (secret !== undefined) headers["X-Telegram-Bot-Api-Secret-Token"] = secret
  return new Request("https://bot.example/", {
    method,
    headers,
    body: method === "POST" ? JSON.stringify(body) : undefined,
  })
}

const fromUser = (id: number) => ({ update_id: 1, message: { from: { id }, chat: { id }, text: "hola" } })

test("sin secreto: 401 y nada se procesa", async () => {
  const t = setup()
  const res = await handleWebhook(req(fromUser(111)), t.env)
  t.restore()
  assert.equal(res.status, 401)
  assert.equal(t.sent.length, 0)
  assert.equal(t.fetchCalls.length, 0)
})

test("secreto incorrecto: 401", async () => {
  const t = setup()
  const res = await handleWebhook(req(fromUser(111), "otro"), t.env)
  t.restore()
  assert.equal(res.status, 401)
  assert.equal(t.sent.length, 0)
})

test("usuario no autorizado: 200 vacio, sin cola ni llamadas externas", async () => {
  const t = setup()
  const res = await handleWebhook(req(fromUser(999), SECRET), t.env)
  t.restore()
  assert.equal(res.status, 200)
  assert.equal(await res.text(), "")
  assert.equal(t.sent.length, 0)
  assert.equal(t.fetchCalls.length, 0)
})

test("boton pulsado por usuario no autorizado tambien se descarta", async () => {
  const t = setup()
  const res = await handleWebhook(req({ callback_query: { from: { id: 999 }, data: "approve:1" } }, SECRET), t.env)
  t.restore()
  assert.equal(res.status, 200)
  assert.equal(t.sent.length, 0)
})

test("lista blanca vacia: nadie pasa", async () => {
  const t = setup("")
  await handleWebhook(req(fromUser(111), SECRET), t.env)
  t.restore()
  assert.equal(t.sent.length, 0)
})

test("usuario autorizado: se encola y responde 200", async () => {
  const t = setup()
  const res = await handleWebhook(req(fromUser(111), SECRET), t.env)
  t.restore()
  assert.equal(res.status, 200)
  assert.equal(t.sent.length, 1)
})

test("metodo distinto de POST: 405", async () => {
  const t = setup()
  const res = await handleWebhook(req(null, SECRET, "GET"), t.env)
  t.restore()
  assert.equal(res.status, 405)
})

test("JSON invalido con secreto valido: 200 sin encolar", async () => {
  const t = setup()
  const r = new Request("https://bot.example/", {
    method: "POST",
    headers: { "X-Telegram-Bot-Api-Secret-Token": SECRET },
    body: "no-json",
  })
  const res = await handleWebhook(r, t.env)
  t.restore()
  assert.equal(res.status, 200)
  assert.equal(t.sent.length, 0)
})

test("rafaga: tras el limite se pausa, se avisa una sola vez y no se encola", async () => {
  const t = setup("111", "3")
  for (let i = 0; i < 6; i++) await handleWebhook(req(fromUser(111), SECRET), t.env)
  t.restore()
  assert.equal(t.sent.length, 3)
  assert.equal(t.fetchCalls.length, 1, "un unico aviso a Telegram")
})

test("las pulsaciones de boton no cuentan para el limite", async () => {
  const t = setup("111", "1")
  for (let i = 0; i < 4; i++) {
    await handleWebhook(req({ callback_query: { from: { id: 111 }, data: "approve:1" } }, SECRET), t.env)
  }
  t.restore()
  assert.equal(t.sent.length, 4)
})
