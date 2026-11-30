// GitHub simulado para pruebas (no se importa desde index.ts).
import { GithubClient } from "./github.ts"

// Armado en tiempo de ejecucion: el codigo fuente no contiene un patron de token real.
export const FAKE_TOKEN = ["github", "pat", "SECRET_TOKEN_VALUE_1234567890"].join("_")

export type Call = { method: string; path: string; body: any; headers: Record<string, string> }

/** GitHub simulado. `fail` permite forzar un error en una ruta concreta. */
export function fakeGithub(fail?: (method: string, path: string, body: any) => { status: number; message: string } | undefined) {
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

