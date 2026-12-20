import { readdir, readFile } from 'node:fs/promises'
import path, { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { normalizePosix, utf8 } from '../core/bytes'
import { collectDocs, collectReviews, crossValidate, readLayoutFrom } from '../core/collect'
import { loadConfig } from '../core/config'
import { GitHubError, githubProjectId, githubSource, resolveCommit, type GitHubFetch } from '../core/github'
import { gitBlobHash } from '../core/parse'
import { CONFIG_INVALID, loadConfigFrom, parseConfig } from '../core/projectConfig'
import { readLayout, scanDocs, scanReviews } from '../core/scan'

const ROOT = fileURLToPath(new URL('..', import.meta.url))
const DEMO = join(ROOT, 'examples/demo')
const COMMIT = 'c'.repeat(40)
const OWNER = 'acme'
const REPO = 'docs'

type FakeFile = { bytes: Uint8Array; mode?: string }

/** An in-process stand-in for api.github.com and raw.githubusercontent.com serving one commit. */
function fakeGitHub(files: Map<string, FakeFile>, opts: { truncated?: boolean; corrupt?: string } = {}) {
  const calls: string[] = []
  const bySha = new Map<string, Uint8Array>()
  const tree: { path: string; mode: string; type: string; sha: string }[] = []
  const dirs = new Set<string>()
  for (const [p, f] of files) {
    const sha = gitBlobHash(f.bytes)
    bySha.set(sha, f.bytes)
    tree.push({ path: p, mode: f.mode ?? '100644', type: 'blob', sha })
    const segs = p.split('/')
    for (let i = 1; i < segs.length; i++) dirs.add(segs.slice(0, i).join('/'))
  }
  for (const d of dirs) tree.push({ path: d, mode: '040000', type: 'tree', sha: 'f'.repeat(40) })

  const fetch: GitHubFetch = async (url, init) => {
    calls.push(url)
    const u = new URL(url)
    const ok = (body: BodyInit) => new Response(body, { status: 200 })
    const auth = init.headers.Authorization
    if (u.host === 'api.github.com') {
      const m = u.pathname.match(/^\/repos\/([^/]+)\/([^/]+)\/(commits|git\/trees|git\/blobs)\/(.+)$/)
      if (!m || m[1] !== OWNER || m[2] !== REPO) return new Response('{}', { status: 404 })
      if (m[3] === 'commits') return m[4] === 'main' ? ok(COMMIT) : new Response('{}', { status: 404 })
      if (m[3] === 'git/trees') return m[4] === COMMIT ? ok(JSON.stringify({ sha: COMMIT, tree, truncated: !!opts.truncated })) : new Response('{}', { status: 404 })
      if (!auth) return new Response('{}', { status: 401 })
      const bytes = bySha.get(m[4])
      return bytes ? ok(new Uint8Array(bytes)) : new Response('{}', { status: 404 })
    }
    if (u.host === 'raw.githubusercontent.com') {
      const prefix = `/${OWNER}/${REPO}/${COMMIT}/`
      if (!u.pathname.startsWith(prefix)) return new Response('', { status: 404 })
      const rel = u.pathname.slice(prefix.length).split('/').map(decodeURIComponent).join('/')
      if (rel === opts.corrupt) return ok('tampered')
      const f = files.get(rel)
      return f ? ok(new Uint8Array(f.bytes)) : new Response('', { status: 404 })
    }
    return new Response('', { status: 404 })
  }
  return { fetch, calls }
}

async function diskFiles(root: string): Promise<Map<string, FakeFile>> {
  const files = new Map<string, FakeFile>()
  for (const e of (await readdir(root, { recursive: true, withFileTypes: true })) as import('node:fs').Dirent[]) {
    if (!e.isFile()) continue
    const full = join(e.parentPath, e.name)
    files.set(path.relative(root, full).split(path.sep).join('/'), { bytes: new Uint8Array(await readFile(full)) })
  }
  return files
}

describe('githubSource', () => {
  for (const token of [undefined, 'test-token']) {
    it(`reads the same project as the file system ${token ? 'through the blobs API' : 'through raw.githubusercontent.com'}`, async () => {
      const gh = fakeGitHub(await diskFiles(DEMO))
      const repo = { owner: OWNER, repo: REPO, token, fetch: gh.fetch }
      const commit = await resolveCommit(repo, 'main')
      const source = githubSource({ ...repo, commit })

      const local = await loadConfig(DEMO)
      const online = await loadConfigFrom(source, githubProjectId(OWNER, REPO))
      expect(online).toEqual(local)
      const { config } = online

      await source.prefetch([...(['adr', 'milestone', 'task', 'spec', 'review'] as const).map((k) => config.paths[k])])
      const docs = await collectDocs(source, config)
      expect(docs.length).toBeGreaterThan(0)
      expect(docs).toEqual(await scanDocs(DEMO, config))
      expect(crossValidate(docs)).toEqual(crossValidate(await scanDocs(DEMO, config)))
      expect(await collectReviews(source, config)).toEqual(await scanReviews(DEMO, config))
      expect(await readLayoutFrom(source, config.paths.layout)).toEqual(await readLayout(DEMO, config.paths.layout))

      const host = token ? 'api.github.com' : 'raw.githubusercontent.com'
      const contentCalls = gh.calls.filter((c) => c.includes(token ? '/git/blobs/' : 'raw.githubusercontent.com'))
      expect(contentCalls.every((c) => c.includes(host))).toBe(true)
      expect(new Set(contentCalls).size).toBe(contentCalls.length)
      expect(gh.calls.filter((c) => c.includes('/git/trees/'))).toHaveLength(1)
      if (!token) expect(gh.calls.filter((c) => c.includes('api.github.com'))).toHaveLength(2)
    })
  }

  it('lists relative to the folder, returns [] for a missing folder and null for a missing file', async () => {
    const files = new Map<string, FakeFile>([
      ['docs/decisions/0001-a.md', { bytes: utf8('a') }],
      ['docs/decisions/sub/0002-b.md', { bytes: utf8('b') }],
      ['docs/decisionsx/0003.md', { bytes: utf8('x') }],
      ['docs/空白 名稱.md', { bytes: utf8('名稱') }],
    ])
    const source = githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: fakeGitHub(files).fetch })
    expect((await source.list('docs/decisions')).sort()).toEqual(['0001-a.md', 'sub/0002-b.md'])
    expect((await source.list('./docs/decisions/')).sort()).toEqual(['0001-a.md', 'sub/0002-b.md'])
    expect(await source.list('docs/missing')).toEqual([])
    expect(await source.read('docs/missing.md')).toBeNull()
    expect(await source.read('docs/decisions')).toBeNull()
    expect(new TextDecoder().decode((await source.read('docs/空白 名稱.md'))!)).toBe('名稱')
    expect(await source.blobSha('docs/decisions/0001-a.md')).toBe(gitBlobHash(utf8('a')))
  })

  it('serves an unchanged blob from the shared cache on the next commit', async () => {
    const files = new Map<string, FakeFile>([['docs/a.md', { bytes: utf8('same') }]])
    const cache = new Map<string, Uint8Array>()
    const first = fakeGitHub(files)
    await githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: first.fetch, cache }).read('docs/a.md')
    const second = fakeGitHub(files)
    await githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: second.fetch, cache }).read('docs/a.md')
    expect(first.calls.some((c) => c.includes('raw.githubusercontent.com'))).toBe(true)
    expect(second.calls.some((c) => c.includes('raw.githubusercontent.com'))).toBe(false)
  })

  it('follows symlinks inside the repo and refuses ones that leave it', async () => {
    const files = new Map<string, FakeFile>([
      ['docs/real.md', { bytes: utf8('real') }],
      ['docs/decisions/link.md', { bytes: utf8('../real.md'), mode: '120000' }],
      ['docs/decisions/out.md', { bytes: utf8('../../../etc/passwd'), mode: '120000' }],
    ])
    const source = githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: fakeGitHub(files).fetch })
    expect(new TextDecoder().decode((await source.read('docs/decisions/link.md'))!)).toBe('real')
    await expect(source.read('docs/decisions/out.md')).rejects.toMatchObject({ code: 'path-outside' })
    const docs = await collectDocs(source, parseConfig(null, 'x').config)
    expect(docs.find((d) => d.path === 'docs/decisions/out.md')?.diagnostics[0].code).toBe('path-outside')
  })

  it('refuses a truncated tree instead of showing a partial project', async () => {
    const files = new Map<string, FakeFile>([['docs/decisions/0001.md', { bytes: utf8('a') }]])
    const source = githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: fakeGitHub(files, { truncated: true }).fetch })
    await expect(collectDocs(source, parseConfig(null, 'x').config)).rejects.toMatchObject({ code: 'truncated' })
  })

  it('rejects content that does not hash to its blob sha', async () => {
    const files = new Map<string, FakeFile>([['docs/decisions/0001.md', { bytes: utf8('a') }]])
    const source = githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: fakeGitHub(files, { corrupt: 'docs/decisions/0001.md' }).fetch })
    await expect(source.read('docs/decisions/0001.md')).rejects.toMatchObject({ code: 'integrity' })
  })

  it('maps GitHub failures to error codes', async () => {
    const gh = fakeGitHub(new Map())
    await expect(resolveCommit({ owner: OWNER, repo: 'private', fetch: gh.fetch }, 'main')).rejects.toMatchObject({ code: 'not-found' })
    const limited: GitHubFetch = async () =>
      new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': '1800000000' } })
    const err = await resolveCommit({ owner: OWNER, repo: REPO, fetch: limited }, 'main').catch((e) => e)
    expect(err).toBeInstanceOf(GitHubError)
    expect(err).toMatchObject({ code: 'rate-limited', resetAt: 1800000000 })
    const unauthorized: GitHubFetch = async () => new Response('{}', { status: 401 })
    await expect(resolveCommit({ owner: OWNER, repo: REPO, fetch: unauthorized, token: 'bad' }, 'main')).rejects.toMatchObject({ code: 'auth' })
  })

  it('retries the tree after a failed request', async () => {
    const files = new Map<string, FakeFile>([['docs/a.md', { bytes: utf8('a') }]])
    const gh = fakeGitHub(files)
    let fail = true
    const flaky: GitHubFetch = async (url, init) => {
      if (fail) {
        fail = false
        return new Response('', { status: 502 })
      }
      return gh.fetch(url, init)
    }
    const source = githubSource({ owner: OWNER, repo: REPO, commit: COMMIT, fetch: flaky })
    await expect(source.list('docs')).rejects.toMatchObject({ code: 'http' })
    expect(await source.list('docs')).toEqual(['a.md'])
  })
})

describe('parseConfig', () => {
  it('normalizes like path.posix.normalize', () => {
    for (const p of ['', '.', './', 'a/./b', 'a//b/', '../a', 'a/../..', '/a/../../b', 'a/b/../c/', 'docs\\x']) {
      expect(normalizePosix(p)).toBe(path.posix.normalize(p))
    }
  })

  it('applies the same rules as the Node loader', () => {
    expect(parseConfig(null, 'fb')).toMatchObject({ exists: false, config: { projectId: 'fb' } })
    expect(parseConfig('{"paths":{"adr":"./adr/"}}', 'fb').config.paths.adr).toBe('adr/')
    for (const bad of ['nope', 'null', '[]', '{"schemaVersion":1.5}', '{"paths":[]}', '{"schemaVersion":999}', '{"paths":{"adr":"../x"}}', '{"paths":{"task":"/abs"}}']) {
      const r = parseConfig(bad, 'fb')
      expect(r.exists).toBe(true)
      expect(r.diagnostics[0]?.code).toBe(CONFIG_INVALID)
      expect(r.config.projectId).toBe('fb')
    }
  })
})
