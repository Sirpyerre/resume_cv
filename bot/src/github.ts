// Cliente minimo de la API de GitHub. Solo escribe en ramas post/*: nunca en
// la rama base. Los errores no incluyen el token.

export class GithubError extends Error {
  status?: number
  constructor(message: string, status?: number) {
    super(message)
    this.status = status
  }
}

export type GithubConfig = {
  token: string
  repo: string // "owner/name"
  baseBranch: string
  fetchImpl?: typeof fetch
}

export type TreeEntry =
  | { path: string; mode: "100644"; type: "blob"; sha: string }
  | { path: string; mode: "100644"; type: "blob"; content: string }

export type PullResult = { number: number; url: string; draft: boolean }

export type PullInfo = {
  number: number
  state: "open" | "closed"
  merged: boolean
  draft: boolean
  nodeId: string
  title: string
  url: string
  headRef: string
  baseRef: string
}

const POST_BRANCH_PREFIX = "post/"

export class GithubClient {
  private cfg: GithubConfig
  constructor(cfg: GithubConfig) {
    if (!/^[\w.-]+\/[\w.-]+$/.test(cfg.repo)) throw new GithubError("GITHUB_REPO debe tener la forma owner/repo")
    this.cfg = cfg
  }

  get baseBranch(): string {
    return this.cfg.baseBranch
  }

  private async request<T>(method: string, path: string, body?: unknown): Promise<T> {
    const f = this.cfg.fetchImpl ?? fetch
    let res: Response
    const url = path.startsWith("https://") ? path : `https://api.github.com/repos/${this.cfg.repo}${path}`
    try {
      res = await f(url, {
        method,
        headers: {
          Authorization: `Bearer ${this.cfg.token}`,
          Accept: "application/vnd.github+json",
          "X-GitHub-Api-Version": "2022-11-28",
          // GitHub rechaza (403) las peticiones sin User-Agent. Valor generico.
          "User-Agent": "post-bot",
          ...(body !== undefined ? { "content-type": "application/json" } : {}),
        },
        body: body !== undefined ? JSON.stringify(body) : undefined,
      })
    } catch {
      throw new GithubError("No se pudo contactar a GitHub")
    }
    if (!res.ok) {
      let detail = ""
      try {
        detail = String(((await res.json()) as { message?: string }).message ?? "").slice(0, 160)
      } catch {
        /* sin cuerpo */
      }
      throw new GithubError(`GitHub respondió ${res.status}${detail ? `: ${detail}` : ""}`, res.status)
    }
    return (res.status === 204 ? undefined : await res.json()) as T
  }

  /** Nombres de archivo (sin extension) de src/content/blog en la rama base. */
  async listBlogSlugs(): Promise<string[]> {
    const items = await this.request<{ name: string; type: string }[]>(
      "GET",
      `/contents/src/content/blog?ref=${encodeURIComponent(this.cfg.baseBranch)}`,
    )
    return items.filter((i) => i.type === "file" && /\.mdx?$/.test(i.name)).map((i) => i.name.replace(/\.mdx?$/, ""))
  }

  /** Slugs de ramas post/* abiertas (borradores pendientes). */
  async listPostBranchSlugs(): Promise<string[]> {
    const refs = await this.request<{ ref: string }[]>("GET", `/git/matching-refs/heads/${POST_BRANCH_PREFIX}`)
    return refs.map((r) => r.ref.replace(`refs/heads/${POST_BRANCH_PREFIX}`, ""))
  }

  async getBaseSha(): Promise<string> {
    const r = await this.request<{ object: { sha: string } }>("GET", `/git/ref/heads/${this.cfg.baseBranch}`)
    return r.object.sha
  }

  async getTreeSha(commitSha: string): Promise<string> {
    const r = await this.request<{ tree: { sha: string } }>("GET", `/git/commits/${commitSha}`)
    return r.tree.sha
  }

  async createBlob(base64: string): Promise<string> {
    const r = await this.request<{ sha: string }>("POST", "/git/blobs", { content: base64, encoding: "base64" })
    return r.sha
  }

  async createTree(baseTree: string, entries: TreeEntry[]): Promise<string> {
    const r = await this.request<{ sha: string }>("POST", "/git/trees", { base_tree: baseTree, tree: entries })
    return r.sha
  }

  async createCommit(message: string, tree: string, parent: string): Promise<string> {
    const r = await this.request<{ sha: string }>("POST", "/git/commits", { message, tree, parents: [parent] })
    return r.sha
  }

  async createBranch(name: string, sha: string): Promise<void> {
    this.assertPostBranch(name)
    await this.request("POST", "/git/refs", { ref: `refs/heads/${name}`, sha })
  }

  async deleteBranch(name: string): Promise<void> {
    this.assertPostBranch(name)
    await this.request("DELETE", `/git/refs/heads/${name}`)
  }

  /** Abre el PR. Si el repo no admite borradores, reintenta como PR normal. */
  async createPull(input: { title: string; head: string; body: string; draft: boolean }): Promise<PullResult> {
    const open = (draft: boolean) =>
      this.request<{ number: number; html_url: string; draft?: boolean }>("POST", "/pulls", {
        title: input.title,
        head: input.head,
        base: this.cfg.baseBranch,
        body: input.body,
        draft,
      })
    try {
      const r = await open(input.draft)
      return { number: r.number, url: r.html_url, draft: input.draft }
    } catch (e) {
      if (input.draft && e instanceof GithubError && e.status === 422 && /draft/i.test(e.message)) {
        const r = await open(false)
        return { number: r.number, url: r.html_url, draft: false }
      }
      throw e
    }
  }

  async getPull(n: number): Promise<PullInfo> {
    const r = await this.request<{
      number: number
      state: "open" | "closed"
      merged?: boolean
      draft?: boolean
      node_id: string
      title: string
      html_url: string
      head: { ref: string }
      base: { ref: string }
    }>("GET", `/pulls/${n}`)
    return {
      number: r.number,
      state: r.state,
      merged: !!r.merged,
      draft: !!r.draft,
      nodeId: r.node_id,
      title: r.title,
      url: r.html_url,
      headRef: r.head.ref,
      baseRef: r.base.ref,
    }
  }

  /** Contenido de un archivo de texto en una rama. */
  async getFile(path: string, ref: string): Promise<string> {
    const r = await this.request<{ content: string; encoding: string }>(
      "GET",
      `/contents/${path}?ref=${encodeURIComponent(ref)}`,
    )
    if (r.encoding !== "base64") throw new GithubError("GitHub devolvió el archivo en un formato inesperado")
    const bin = atob(r.content.replace(/\n/g, ""))
    return new TextDecoder().decode(Uint8Array.from(bin, (c) => c.charCodeAt(0)))
  }

  /** Un PR en borrador no se puede fusionar: hay que marcarlo listo (solo GraphQL). */
  async markReady(nodeId: string): Promise<void> {
    const r = await this.request<{ errors?: { message: string }[] }>("POST", "https://api.github.com/graphql", {
      query: "mutation($id:ID!){markPullRequestReadyForReview(input:{pullRequestId:$id}){pullRequest{isDraft}}}",
      variables: { id: nodeId },
    })
    if (r.errors?.length) throw new GithubError(`GitHub no pudo marcar el PR como listo: ${r.errors[0].message.slice(0, 120)}`)
  }

  /** Squash: un solo commit limpio por post en la rama base. */
  async mergePull(n: number, commitTitle: string): Promise<void> {
    await this.request("PUT", `/pulls/${n}/merge`, { merge_method: "squash", commit_title: commitTitle })
  }

  async closePull(n: number): Promise<void> {
    await this.request("PATCH", `/pulls/${n}`, { state: "closed" })
  }

  async getBranchSha(name: string): Promise<string> {
    this.assertPostBranch(name)
    const r = await this.request<{ object: { sha: string } }>("GET", `/git/ref/heads/${name}`)
    return r.object.sha
  }

  /** Avanza una rama post/* a un commit nuevo (sin force). */
  async updateBranch(name: string, sha: string): Promise<void> {
    this.assertPostBranch(name)
    await this.request("PATCH", `/git/refs/heads/${name}`, { sha, force: false })
  }

  /** Defensa en profundidad: el bot solo crea y borra ramas post/*. */
  private assertPostBranch(name: string): void {
    if (!name.startsWith(POST_BRANCH_PREFIX) || name.includes("..") || name === this.cfg.baseBranch) {
      throw new GithubError("El bot solo puede escribir en ramas post/*")
    }
  }
}
