// Limite de uso por ventana fija, guardado en un almacen clave-valor (KV).

export interface KvLike {
  get(key: string): Promise<string | null>
  put(key: string, value: string, options?: { expirationTtl?: number }): Promise<void>
  delete(key: string): Promise<void>
}

export type RateResult = { allowed: boolean; count: number; limit: number }

/**
 * Cuenta una accion y dice si cabe en el limite. La ventana es fija
 * (por hora). No es atomico, aceptable para un unico usuario autorizado.
 */
export async function checkRateLimit(
  kv: KvLike,
  userId: number,
  limit: number,
  now: number = Date.now(),
  windowSeconds = 3600,
): Promise<RateResult> {
  const bucket = Math.floor(now / 1000 / windowSeconds)
  const key = `rl:${userId}:${bucket}`
  const count = Number((await kv.get(key)) ?? "0") + 1
  await kv.put(key, String(count), { expirationTtl: windowSeconds * 2 })
  return { allowed: count <= limit, count, limit }
}

export function parseLimit(raw: string | undefined, fallback = 30): number {
  const n = Number(raw)
  return Number.isInteger(n) && n > 0 ? n : fallback
}
