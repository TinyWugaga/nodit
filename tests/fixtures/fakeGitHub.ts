import { readdir, readFile } from 'node:fs/promises'
import path, { join } from 'node:path'
import type { GitHubFetch } from '../../core/github'
import { gitBlobHash } from '../../core/parse'

export const COMMIT = 'c'.repeat(40)
export const OWNER = 'acme'
export const REPO = 'docs'

export type FakeFile = { bytes: Uint8Array; mode?: string }

type FakeOptions = {
  truncated?: boolean
  corrupt?: string
  /** more commits than COMMIT, each with its own files */
  commits?: Map<string, Map<string, FakeFile>>
  /** what `main` / `HEAD` resolve to; defaults to COMMIT */
  head?: () => string
}

function treeOf(files: Map<string, FakeFile>) {
  const tree: { path: string; mode: string; type: string; sha: string }[] = []
  const dirs = new Set<string>()
  for (const [p, f] of files) {
    tree.push({ path: p, mode: f.mode ?? '100644', type: 'blob', sha: gitBlobHash(f.bytes) })
    const segs = p.split('/')
    for (let i = 1; i < segs.length; i++) dirs.add(segs.slice(0, i).join('/'))
  }
  for (const d of dirs) tree.push({ path: d, mode: '040000', type: 'tree', sha: 'f'.repeat(40) })
  return tree
}

/** An in-process stand-in for api.github.com and raw.githubusercontent.com. */
export function fakeGitHub(files: Map<string, FakeFile>, opts: FakeOptions = {}) {
  const calls: string[] = []
  const commits = new Map([[COMMIT, files], ...(opts.commits ?? [])])
  const bySha = new Map<string, Uint8Array>()
  for (const c of commits.values()) for (const f of c.values()) bySha.set(gitBlobHash(f.bytes), f.bytes)

  const fetch: GitHubFetch = async (url, init) => {
    calls.push(url)
    const u = new URL(url)
    const ok = (body: BodyInit) => new Response(body, { status: 200 })
    const missing = () => new Response('{}', { status: 404 })
    const auth = init.headers.Authorization
    if (u.host === 'api.github.com') {
      const m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/(commits|git\/trees|git\/blobs)\/(.+)$/)
      if (!m || m[1] !== OWNER || m[2] !== REPO) return missing()
      if (m[3] === 'commits') return m[4] === 'main' || m[4] === 'HEAD' ? ok(opts.head?.() ?? COMMIT) : missing()
      if (m[3] === 'git/trees') {
        const c = commits.get(m[4])
        return c ? ok(JSON.stringify({ sha: m[4], tree: treeOf(c), truncated: !!opts.truncated })) : missing()
      }
      if (!auth) return new Response('{}', { status: 401 })
      const bytes = bySha.get(m[4])
      return bytes ? ok(new Uint8Array(bytes)) : missing()
    }
    if (u.host === 'raw.githubusercontent.com') {
      const m = u.pathname.match(/^\/([^/]+)\/([^/]+)\/([0-9a-f]{40})\/(.+)$/)
      const c = m && m[1] === OWNER && m[2] === REPO ? commits.get(m[3]) : undefined
      if (!m || !c) return new Response('', { status: 404 })
      const rel = m[4].split('/').map(decodeURIComponent).join('/')
      if (rel === opts.corrupt) return ok('tampered')
      const f = c.get(rel)
      return f ? ok(new Uint8Array(f.bytes)) : new Response('', { status: 404 })
    }
    return new Response('', { status: 404 })
  }
  return { fetch, calls }
}

export async function diskFiles(root: string): Promise<Map<string, FakeFile>> {
  const files = new Map<string, FakeFile>()
  for (const e of (await readdir(root, { recursive: true, withFileTypes: true })) as import('node:fs').Dirent[]) {
    if (!e.isFile()) continue
    const full = join(e.parentPath, e.name)
    files.set(path.relative(root, full).split(path.sep).join('/'), { bytes: new Uint8Array(await readFile(full)) })
  }
  return files
}
