// Cliente de IA. Sin herramientas: solo devuelve JSON que el codigo valida.
// El modelo y el proveedor se eligen por variables de entorno.

import Anthropic from "@anthropic-ai/sdk"
import { zodOutputFormat } from "@anthropic-ai/sdk/helpers/zod"
import type { ZodType } from "zod"

export class AiError extends Error {}

/** Foto ya descargada (JPEG de Telegram) en base64, para que el modelo la vea. */
export type GenerateImage = { data: string; mediaType: "image/jpeg" }

export type GenerateRequest<T> = {
  model: string
  system: string
  user: string
  /** Fotos numeradas en orden (Foto 1, Foto 2...). Van antes del texto. */
  images?: GenerateImage[]
  schema: ZodType<T>
  maxTokens: number
}

export interface AiClient {
  generate<T>(req: GenerateRequest<T>): Promise<T>
}

export type AiEnv = {
  AI_PROVIDER?: string
  ANTHROPIC_API_KEY: string
  AI_MODEL_WRITE?: string
  AI_MODEL_META?: string
}

export const DEFAULT_MODEL_WRITE = "claude-sonnet-5-5"
export const DEFAULT_MODEL_META = "claude-haiku-5-5"

export function resolveModels(env: Pick<AiEnv, "AI_MODEL_WRITE" | "AI_MODEL_META">) {
  return {
    write: env.AI_MODEL_WRITE?.trim() || DEFAULT_MODEL_WRITE,
    meta: env.AI_MODEL_META?.trim() || DEFAULT_MODEL_META,
  }
}

// Forma minima del SDK que usamos; permite simularlo en pruebas.
export type AnthropicLike = {
  messages: { parse(params: any): Promise<any> }
}

/** Mensaje seguro para el chat: nunca incluye la clave, cabeceras ni el cuerpo. */
function describeError(e: unknown): string {
  if (e instanceof Anthropic.APIError) return `La API de IA respondió con el código ${e.status ?? "desconocido"}`
  return "No se pudo contactar a la API de IA"
}

/** Con fotos: "Foto N:" + imagen por cada una y despues el texto. Sin fotos: solo texto. */
export function userContent(req: Pick<GenerateRequest<unknown>, "user" | "images">) {
  if (!req.images?.length) return req.user
  return [
    ...req.images.flatMap((img, i) => [
      { type: "text", text: `Foto ${i + 1}:` },
      { type: "image", source: { type: "base64", media_type: img.mediaType, data: img.data } },
    ]),
    { type: "text", text: req.user },
  ]
}

export function createAnthropicClient(apiKey: string, sdk?: AnthropicLike): AiClient {
  const client: AnthropicLike = sdk ?? new Anthropic({ apiKey })
  return {
    async generate<T>(req: GenerateRequest<T>): Promise<T> {
      let res: any
      try {
        // Sin temperature/top_p (400 en los modelos actuales), sin prefill y
        // sin tool_choice forzado: el JSON sale de output_config.format.
        res = await client.messages.parse({
          model: req.model,
          max_tokens: req.maxTokens,
          system: req.system,
          messages: [{ role: "user", content: userContent(req) }],
          output_config: { format: zodOutputFormat(req.schema as any) },
        })
      } catch (e) {
        throw new AiError(describeError(e))
      }
      if (res.stop_reason === "refusal") throw new AiError("El modelo rechazó la solicitud")
      if (res.stop_reason === "max_tokens") throw new AiError("La respuesta de la IA se cortó por longitud")
      if (!res.parsed_output) throw new AiError("La respuesta de la IA no tuvo el formato esperado")
      return res.parsed_output as T
    },
  }
}

export function createAiClient(env: AiEnv): AiClient {
  const provider = (env.AI_PROVIDER ?? "anthropic").trim().toLowerCase()
  if (provider !== "anthropic") throw new AiError(`Proveedor de IA no soportado: ${provider}`)
  if (!env.ANTHROPIC_API_KEY) throw new AiError("Falta la clave de la API de IA")
  return createAnthropicClient(env.ANTHROPIC_API_KEY)
}
