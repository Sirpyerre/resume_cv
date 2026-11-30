import { test } from "node:test"
import assert from "node:assert/strict"
import { z } from "zod"
import {
  AiError,
  createAiClient,
  createAnthropicClient,
  DEFAULT_MODEL_META,
  DEFAULT_MODEL_WRITE,
  resolveModels,
  type AnthropicLike,
} from "./ai.ts"

const Schema = z.object({ title: z.string() })
const KEY = "sk-ant-api03-SECRET-KEY-VALUE-1234567890"

function fakeSdk(result: unknown | (() => never)) {
  const calls: any[] = []
  const sdk: AnthropicLike = {
    messages: {
      parse: async (params: any) => {
        calls.push(params)
        if (typeof result === "function") (result as () => never)()
        return result
      },
    },
  }
  return { sdk, calls }
}

const req = { model: "claude-sonnet-5-5", system: "sys", user: "hola", schema: Schema, maxTokens: 1000 }

test("devuelve la salida estructurada de una respuesta simulada", async () => {
  const { sdk, calls } = fakeSdk({ stop_reason: "end_turn", parsed_output: { title: "Hola" } })
  const out = await createAnthropicClient(KEY, sdk).generate(req)
  assert.deepEqual(out, { title: "Hola" })
  assert.equal(calls.length, 1)
})

test("la peticion no usa parametros que los modelos actuales rechazan", async () => {
  const { sdk, calls } = fakeSdk({ stop_reason: "end_turn", parsed_output: { title: "x" } })
  await createAnthropicClient(KEY, sdk).generate(req)
  const p = calls[0]
  assert.equal(p.model, "claude-sonnet-5-5")
  assert.equal(p.tools, undefined, "sin herramientas")
  assert.equal(p.tool_choice, undefined, "sin tool_choice forzado")
  assert.equal(p.temperature, undefined)
  assert.equal(p.top_p, undefined)
  assert.ok(p.output_config?.format, "JSON via output_config.format")
  assert.equal(p.messages.at(-1).role, "user", "sin prefill de asistente")
})

test("refusal se convierte en error legible", async () => {
  const { sdk } = fakeSdk({ stop_reason: "refusal", parsed_output: null })
  await assert.rejects(createAnthropicClient(KEY, sdk).generate(req), /rechaz/)
})

test("max_tokens se convierte en error", async () => {
  const { sdk } = fakeSdk({ stop_reason: "max_tokens", parsed_output: null })
  await assert.rejects(createAnthropicClient(KEY, sdk).generate(req), /longitud/)
})

test("salida nula se convierte en error de formato", async () => {
  const { sdk } = fakeSdk({ stop_reason: "end_turn", parsed_output: null })
  await assert.rejects(createAnthropicClient(KEY, sdk).generate(req), /formato/)
})

test("un error del SDK no filtra la clave en el mensaje", async () => {
  const { sdk } = fakeSdk(() => {
    throw new Error(`401 invalid x-api-key ${KEY}`)
  })
  await assert.rejects(createAnthropicClient(KEY, sdk).generate(req), (e: unknown) => {
    assert.ok(e instanceof AiError)
    assert.ok(!e.message.includes(KEY))
    assert.ok(!e.message.includes("sk-ant"))
    return true
  })
})

test("modelos: valores por defecto y sobrescritura por variable de entorno", () => {
  assert.deepEqual(resolveModels({}), { write: DEFAULT_MODEL_WRITE, meta: DEFAULT_MODEL_META })
  assert.deepEqual(resolveModels({ AI_MODEL_WRITE: "m-a", AI_MODEL_META: " m-b " }), { write: "m-a", meta: "m-b" })
  assert.equal(DEFAULT_MODEL_WRITE, "claude-sonnet-5-5")
  assert.equal(DEFAULT_MODEL_META, "claude-haiku-5-5")
})

test("proveedor no soportado o sin clave: error claro", () => {
  assert.throws(() => createAiClient({ AI_PROVIDER: "otro", ANTHROPIC_API_KEY: KEY }), /no soportado/)
  assert.throws(() => createAiClient({ ANTHROPIC_API_KEY: "" }), /clave/)
  assert.doesNotThrow(() => createAiClient({ ANTHROPIC_API_KEY: KEY }))
})

test("con fotos: cada una va rotulada y antes del texto; sin fotos, solo texto", async () => {
  const { sdk, calls } = fakeSdk({ stop_reason: "end_turn", parsed_output: { title: "x" } })
  const client = createAnthropicClient(KEY, sdk)
  await client.generate({ ...req, images: [{ data: "AAA", mediaType: "image/jpeg" }, { data: "BBB", mediaType: "image/jpeg" }] })
  const content = calls[0].messages[0].content
  assert.deepEqual(content.map((b: any) => b.type), ["text", "image", "text", "image", "text"])
  assert.equal(content[0].text, "Foto 1:")
  assert.equal(content[1].source.media_type, "image/jpeg")
  assert.equal(content[1].source.data, "AAA")
  assert.equal(content[2].text, "Foto 2:")
  assert.equal(content.at(-1).text, "hola", "el texto del usuario va al final")

  await client.generate(req)
  assert.equal(calls[1].messages[0].content, "hola")
})
