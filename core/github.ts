import { normalizePosix, sha1Hex } from './bytes'
import { UnreadableError, type DocSource } from './collect'
import { gitBlobHash } from './parse'

export const GITHUB_API = 'https://api.github.com'
export const GITHUB_RAW = 'https://raw.githubusercontent.com'

export type GitHubErrorCode = 'not-found' | 'auth' | 'rate-limited' | 'truncated' | 'integrity' | 'http'

export class GitHubError extends Error {
  constructor(
    public code: GitHubErrorCode,
    message: string,
    public status?: number,
    /** epoch seconds when the primary rate limit resets, for `rate-limited` */
    public resetAt?: number,
  ) {
    super(message)
  }
}

export type GitHubFetch = (url: string, init: { headers: Record<string, string> }) => Promise<Response>

export type GitHubRepo = {
  owner: string
  repo: string
  /** fine-grained PAT; without one, blobs come from raw.githubusercontent.com so the 60/h API quota covers only HEAD and tree */
  token?: string
  fetch?: GitHubFetch
  apiBase?: string
  rawBase?: string
}

/** Blob contents keyed by git blob sha: immutable, so one cache can serve every commit. */
export type BlobCache = Map<string, Uint8Array>

type TreeEntry = { path: string; mode: string; type: 'blob' | 'tree' | 'commit'; sha: string }

export type GitHubSource = DocSource & {
  readonly commit: string
  /** the git blob sha at `rel` in this commit, null when absent */
  blobSha(rel: string): Promise<string | null>
  /** fetches every file under `dirs` with bounded concurrency, so later reads hit the cache */
  prefetch(dirs: string[], concurrency?: number): Promise<void>
}

const SYMLINK_MODE = '120000'
const MAX_SYMLINK_HOPS = 8

function apiHeaders(token: string | undefined, accept: string): Record<string, string> {
  const headers: Record<string, string> = { Accept: accept, 'X-GitHub-Api-Version': '2022-11-28' }
  if (token) headers.Authorization = `Bearer ${token}`
  return headers
}

function encodePath(p: string) {
  return p.split('/').map(encodeURIComponent).join('/')
}

async function failure(res: Response, what: string): Promise<GitHubError> {
  const remaining = res.headers.get('x-ratelimit-remaining')
  const reset = Number(res.headers.get('x-ratelimit-reset')) || undefined
  if ((res.status === 403 || res.status === 429) && (remaining === '0' || res.headers.has('retry-after'))) {
    return new GitHubError('rate-limited', `GitHub API 額度用完：${what}`, res.status, reset)
  }
  if (res.status === 401) return new GitHubError('auth', `GitHub token 無效或已過期：${what}`, res.status)
  if (res.status === 403) return new GitHubError('auth', `沒有權限讀取：${what}`, res.status)
  // GitHub answers 404 for a private repo the caller cannot see, so this also covers "needs a token"
  if (res.status === 404) return new GitHubError('not-found', `找不到 ${what}（repo 不存在、ref 不存在，或是需要 token 的私有 repo）`, res.status)
  return new GitHubError('http', `GitHub 回應 ${res.status}：${what}`, res.status)
}

function fetcher(repo: GitHubRepo): GitHubFetch {
  return repo.fetch ?? ((url, init) => globalThis.fetch(url, init))
}

/** The commit sha a branch, tag or sha points at: one API request, the unit of polling. */
export async function resolveCommit(repo: GitHubRepo, ref: string): Promise<string> {
  const api = repo.apiBase ?? GITHUB_API
  const url = `${api}/repos/${repo.owner}/${repo.repo}/commits/${encodeURIComponent(ref)}`
  const res = await fetcher(repo)(url, { headers: apiHeaders(repo.token, 'application/vnd.github.sha') })
  if (!res.ok) throw await failure(res, `${repo.owner}/${repo.repo}@${ref}`)
  const sha = (await res.text()).trim()
  if (!/^[0-9a-f]{40}$/.test(sha)) throw new GitHubError('http', `GitHub 回傳的 commit sha 格式不對：${sha.slice(0, 80)}`)
  return sha
}

/** Stable fallback projectId for a repo without `projectId` in its config, like the local version's hash of the root path. */
export function githubProjectId(owner: string, repo: string) {
  return sha1Hex(`github:${owner.toLowerCase()}/${repo.toLowerCase()}`).slice(0, 16)
}

function normalizeRel(rel: string) {
  const norm = normalizePosix(rel.replace(/\\/g, '/')).replace(/\/+$/, '')
  return norm === '.' ? '' : norm
}

/**
 * A `DocSource` over one commit of a GitHub repo. The tree comes from one recursive Git Trees
 * request; file contents are fetched on demand, checked against their blob sha and cached by it.
 */
export function githubSource(repo: GitHubRepo & { commit: string; cache?: BlobCache }): GitHubSource {
  const fetch = fetcher(repo)
  const api = repo.apiBase ?? GITHUB_API
  const raw = repo.rawBase ?? GITHUB_RAW
  const cache = repo.cache ?? new Map<string, Uint8Array>()
  const inflight = new Map<string, Promise<Uint8Array>>()
  let tree: Promise<Map<string, TreeEntry>> | undefined

  function loadTree() {
    tree ??= (async () => {
      const url = `${api}/repos/${repo.owner}/${repo.repo}/git/trees/${repo.commit}?recursive=1`
      const res = await fetch(url, { headers: apiHeaders(repo.token, 'application/vnd.github+json') })
      if (!res.ok) throw await failure(res, `${repo.owner}/${repo.repo} 的檔案樹`)
      const body = (await res.json()) as { tree: TreeEntry[]; truncated: boolean }
      // a partial tree would show missing cards as deleted
      if (body.truncated) throw new GitHubError('truncated', `${repo.owner}/${repo.repo} 的檔案樹超過 GitHub 單次回傳上限，目前不支援`)
      return new Map(body.tree.map((e) => [e.path, e]))
    })()
    tree.catch(() => (tree = undefined))
    return tree
  }

  async function fetchBlob(path: string, sha: string): Promise<Uint8Array> {
    const url = repo.token
      ? `${api}/repos/${repo.owner}/${repo.repo}/git/blobs/${sha}`
      : `${raw}/${repo.owner}/${repo.repo}/${repo.commit}/${encodePath(path)}`
    const headers = repo.token ? apiHeaders(repo.token, 'application/vnd.github.raw+json') : {}
    const res = await fetch(url, { headers })
    if (!res.ok) throw await failure(res, path)
    const bytes = new Uint8Array(await res.arrayBuffer())
    if (gitBlobHash(bytes) !== sha) throw new GitHubError('integrity', `${path} 的內容與 blob ${sha.slice(0, 7)} 不符`)
    return bytes
  }

  function blob(path: string, sha: string): Promise<Uint8Array> {
    const hit = cache.get(sha)
    if (hit) return Promise.resolve(hit)
    let p = inflight.get(sha)
    if (!p) {
      p = fetchBlob(path, sha)
        .then((bytes) => {
          cache.set(sha, bytes)
          return bytes
        })
        .finally(() => inflight.delete(sha))
      inflight.set(sha, p)
    }
    return p
  }

  /** Follows in-repo symlinks like `resolveReadable`: a target outside the repo is refused. */
  async function resolve(rel: string): Promise<TreeEntry | null> {
    const entries = await loadTree()
    let path = normalizeRel(rel)
    for (let hop = 0; hop <= MAX_SYMLINK_HOPS; hop++) {
      const entry = entries.get(path)
      if (!entry || entry.type !== 'blob') return null
      if (entry.mode !== SYMLINK_MODE) return entry
      const target = new TextDecoder().decode(await blob(entry.path, entry.sha))
      const dir = path.includes('/') ? path.slice(0, path.lastIndexOf('/')) : ''
      const next = normalizePosix(target.startsWith('/') ? target : `${dir ? `${dir}/` : ''}${target}`)
      if (next.startsWith('/') || next === '..' || next.startsWith('../')) {
        throw new UnreadableError('path-outside', `路徑經由 symlink 跳出專案：${rel}`)
      }
      path = normalizeRel(next)
    }
    throw new UnreadableError('path-outside', `symlink 層數過多：${rel}`)
  }

  const source: GitHubSource = {
    commit: repo.commit,
    async list(dir) {
      const entries = await loadTree()
      const base = normalizeRel(dir)
      const prefix = base ? `${base}/` : ''
      const out: string[] = []
      for (const e of entries.values()) {
        if (e.type === 'blob' && e.path.startsWith(prefix)) out.push(e.path.slice(prefix.length))
      }
      return out
    },
    async read(rel) {
      const entry = await resolve(rel)
      return entry ? blob(entry.path, entry.sha) : null
    },
    async blobSha(rel) {
      return (await resolve(rel))?.sha ?? null
    },
    async prefetch(dirs, concurrency = 8) {
      const entries = await loadTree()
      const prefixes = dirs.map(normalizeRel).map((d) => (d ? `${d}/` : ''))
      const queue = [...entries.values()].filter(
        (e) => e.type === 'blob' && e.mode !== SYMLINK_MODE && prefixes.some((p) => e.path.startsWith(p)),
      )
      const worker = async () => {
        for (let e = queue.shift(); e; e = queue.shift()) await blob(e.path, e.sha).catch(() => undefined)
      }
      await Promise.all(Array.from({ length: Math.min(concurrency, queue.length) }, worker))
    },
  }
  return source
}
