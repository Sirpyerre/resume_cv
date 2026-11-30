// GitHub simulado para pruebas (no se importa desde index.ts).
import { GithubClient } from "./github.ts"

// Armado en tiempo de ejecucion: el codigo fuente no contiene un patron de token real.
export const FAKE_TOKEN = ["github", "pat", "SECRET_TOKEN_VALUE_1234567890"].join("_")

export type Call = { method: string; path: string; body: any; headers: Record<string, string> }

export type FakePull = {
  state?: "open" | "closed"
  merged?: boolean
  draft?: boolean
  title?: string
  head?: string
  base?: string
}

export type FakeOptions = {
  /** PR existentes, por numero (para Aprobar / Editar / Rechazar). */
  pulls?: Record<number, FakePull>
  /** Archivos del repo por ruta (se leen con getFile). */
  files?: Record<string, string>
}

const b64 = (text: string) => btoa(String.fromCharCode(...new TextEncoder().encode(text)))

/** GitHub simulado. `fail` permite forzar un error en una ruta concreta. */
export function fakeGithub(
  fail?: (method: string, path: string, body: any) => { status: number; message: string } | undefined,
  opts: FakeOptions = {},
) {
  const calls: Call[] = []
  let blobs = 0
  const fetchImpl = (async (url: string, init: RequestInit) => {
    const path = url.replace("https://api.github.com/repos/o/r", "")
    const method = init.method ?? "GET"
    const body = init.body ? JSON.parse(String(init.body)) : undefined
    calls.push({ method, path, body, headers: init.headers as Record<string, string> })
    const f = fail?.(method, path, body)
    if (f) return new Response(JSON.stringify({ message: f.message }), { status: f.status })
    const json = (v: unknown, status = 200) => new Response(JSON.stringify(v), { status })

    // ---- lectura de PR y archivos (botones)
    const pull = /^\/pulls\/(\d+)$/.exec(path)
    if (method === "GET" && pull) {
      const n = Number(pull[1])
      const p = opts.pulls?.[n]
      if (!p) return json({ message: "Not Found" }, 404)
      return json({
        number: n,
        state: p.state ?? "open",
        merged: p.merged ?? false,
        draft: p.draft ?? false,
        node_id: `PR_node_${n}`,
        title: p.title ?? "Post: Titulo",
        html_url: `https://github.com/o/r/pull/${n}`,
        head: { ref: p.head ?? "post/mi-post" },
        base: { ref: p.base ?? "master" },
      })
    }
    const file = /^\/contents\/(.+\.md)\?ref=/.exec(path)
    if (method === "GET" && file) {
      const text = opts.files?.[decodeURIComponent(file[1])]
      if (text === undefined) return json({ message: "Not Found" }, 404)
      return json({ content: b64(text), encoding: "base64" })
    }
    if (method === "POST" && path === "https://api.github.com/graphql") return json({ data: {} })
    if (method === "PUT" && /^\/pulls\/\d+\/merge$/.test(path)) return json({ merged: true })
    if (method === "PATCH" && /^\/pulls\/\d+$/.test(path)) return json({})
    if (method === "PATCH" && path.startsWith("/git/refs/heads/")) return json({})

    // ---- creacion de borradores
    if (method === "GET" && path.startsWith("/contents/src/content/blog"))
      return json([{ name: "a.md", type: "file" }, { name: "b.mdx", type: "file" }, { name: "img", type: "dir" }])
    if (method === "GET" && path.startsWith("/git/matching-refs")) return json([{ ref: "refs/heads/post/pendiente" }])
    if (method === "GET" && path.startsWith("/git/ref/heads/")) return json({ object: { sha: "base-sha" } })
    if (method === "GET" && path.startsWith("/git/commits/")) return json({ tree: { sha: "tree-0" } })
    if (path === "/git/blobs") return json({ sha: `blob-${++blobs}` }, 201)
    if (path === "/git/trees") return json({ sha: "tree-1" }, 201)
    if (path === "/git/commits") return json({ sha: "commit-1" }, 201)
    if (path === "/git/refs") return json({}, 201)
    if (path === "/pulls") return json({ number: 42, html_url: "https://github.com/o/r/pull/42" }, 201)
    if (method === "DELETE") return new Response(null, { status: 204 })
    return new Response("{}", { status: 404 })
  }) as unknown as typeof fetch
  const gh = new GithubClient({ token: FAKE_TOKEN, repo: "o/r", baseBranch: "master", fetchImpl })
  return { gh, calls }
}
