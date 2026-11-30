// Durable Object: una sesion de captura por chat. Cada llamada a apply() es
// atomica y con lectura fuerte (a diferencia de KV, que es eventualmente
// consistente y podria perder un aporte reciente al sobrescribir).

import { DurableObject } from "cloudflare:workers"
import { applyAndPersist, type Op, type OpResult } from "./session.ts"

export class ChatSession extends DurableObject {
  async apply(op: Op): Promise<OpResult> {
    return applyAndPersist(this.ctx.storage, op, Date.now())
  }
}
