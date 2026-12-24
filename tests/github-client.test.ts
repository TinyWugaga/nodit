import { fileURLToPath } from 'node:url'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { utf8 } from '../core/bytes'
import type { Envelope, ProjectPayload } from '../core/protocol'
import { ProjectService } from '../server/project'
import type { SubscribeHandlers } from '../src/data/client'
import { createClient } from '../src/data/createClient'
import { GitHubProjectClient, parseRepoParam, READ_ONLY_MESSAGE } from '../src/data/githubClient'
import { HttpProjectClient } from '../src/data/httpClient'
import { ProjectSync } from '../src/data/sync'
import { COMMIT, diskFiles, fakeGitHub, OWNER, REPO, type FakeFile } from './fixtures/fakeGitHub'

const DEMO = fileURLToPath(new URL('../examples/demo', import.meta.url))
const target = { owner: OWNER, repo: REPO, ref: 'main' }

function memoryStorage() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v) }
}

function handlers(): SubscribeHandlers & { log: string[] } {
  const log: string[] = []
  return {
    log,
    hello: (e) => log.push(`hello:${e.rev}`),
    switched: () => log.push('switched'),
    changed: (e) => log.push(`changed:${e.rev}`),
    status: (s) => log.push(s),
    compromised: () => log.push('compromised'),
    ideas: () => log.push('ideas'),
    reviewJobs: () => log.push('reviewJobs'),
  }
}

/** The parts of a snapshot the graph is drawn from; the online copy is never writable. */
function graphOf(s: Envelope<ProjectPayload>) {
  return {
    config: s.config,
    initialized: s.initialized,
    status: s.status,
    docs: s.docs.map((d) => ({ ...d, writable: undefined })),
    reviews: s.reviews.map((r) => ({ ...r, writable: undefined })),
    layout: s.layout,
    architecture: s.architecture,
    diagnostics: [...s.diagnostics].sort((a, b) => JSON.stringify(a).localeCompare(JSON.stringify(b))),
  }
}

afterEach(() => vi.useRealTimers())

describe('GitHubProjectClient', () => {
  it('builds the same graph as the local server', async () => {
    const service = new ProjectService(DEMO)
    await service.rescan()
    const local = service.snapshot()

    const gh = fakeGitHub(await diskFiles(DEMO))
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage() })
    const online = await client.getProject()

    expect(online.docs.length).toBeGreaterThan(0)
    expect(graphOf(online)).toEqual(graphOf(local))
    expect(online.docs.every((d) => !d.writable)).toBe(true)
    expect(online.reviews.every((r) => !r.writable)).toBe(true)
    expect(online.projectId).toBe(local.projectId)
    expect(online.name).toBe(REPO)
  })

  it('refuses every write as auth and keeps nothing on GitHub', async () => {
    const gh = fakeGitHub(new Map([['docs/decisions/0001.md', { bytes: utf8('# x\n') }]]))
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage() })
    await client.getProject()
    const before = gh.calls.length
    const refusals = [
      await client.patchDoc(),
      await client.putRaw(),
      await client.patchLinks(),
      await client.deleteDoc(),
      await client.createCard(),
      await client.patchReview(),
      await client.applyInit(),
      await client.importLegacy(),
      await client.switchProject(),
    ]
    for (const r of refusals) expect(r).toEqual({ ok: false, reason: 'auth', message: READ_ONLY_MESSAGE })
    await expect(client.getInitPlan()).rejects.toThrow(READ_ONLY_MESSAGE)
    expect(gh.calls.length).toBe(before)
    expect(client.readOnly).toBe(true)
  })

  it('keeps dragged positions in local storage only, on top of the repo layout', async () => {
    const files = new Map<string, FakeFile>([['.nodit/layout.json', { bytes: utf8('{"ADR-001":{"x":1,"y":1},"TASK-001":{"x":5,"y":5}}') }]])
    const storage = memoryStorage()
    const gh = fakeGitHub(files)
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage })
    const first = await client.getProject()
    const saved = await client.putLayout(first.layout.revision, { 'ADR-001': { x: 9, y: 9 } })
    expect(saved).toMatchObject({ ok: true })
    if (saved.ok) expect(saved.meta.rev).toBeGreaterThan(first.rev)

    const again = new GitHubProjectClient(target, { fetch: gh.fetch, storage })
    const reloaded = await again.getProject()
    expect(reloaded.layout.data).toEqual({ 'ADR-001': { x: 9, y: 9 }, 'TASK-001': { x: 5, y: 5 } })
    expect(reloaded.layout.revision).toBe(`local:${first.layout.revision}`)
    expect(gh.calls.some((c) => c.includes('layout') && !c.startsWith('https://raw'))).toBe(false)
  })

  it('builds a commit once when the first fetch and the hello refetch overlap', async () => {
    const gh = fakeGitHub(new Map([['docs/decisions/0001.md', { bytes: utf8('# x\n') }]]))
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage() })
    const [a, b] = await Promise.all([client.getProject(), client.getProject()])
    expect(a).toEqual(b)
    expect(gh.calls.filter((c) => c.includes('/commits/'))).toHaveLength(1)
    expect(gh.calls.filter((c) => c.includes('/git/trees/'))).toHaveLength(1)
  })

  it('polls HEAD, announces a new commit and refetches only changed blobs', async () => {
    vi.useFakeTimers()
    const next = 'd'.repeat(40)
    const base = new Map<string, FakeFile>([
      ['docs/decisions/0001-a.md', { bytes: utf8('---\nid: ADR-001\ntype: adr\ntitle: A\nstatus: accepted\n---\n') }],
      ['docs/decisions/0002-b.md', { bytes: utf8('---\nid: ADR-002\ntype: adr\ntitle: B\nstatus: accepted\n---\n') }],
    ])
    const moved = new Map(base)
    moved.set('docs/decisions/0002-b.md', { bytes: utf8('---\nid: ADR-002\ntype: adr\ntitle: B2\nstatus: accepted\n---\n') })
    let head = COMMIT
    const gh = fakeGitHub(base, { commits: new Map([[next, moved]]), head: () => head })
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage(), pollMs: 1000 })

    const first = await client.getProject()
    const h = handlers()
    const stop = client.subscribe(h)
    expect(h.log).toEqual(['open', 'hello:1'])

    await vi.advanceTimersByTimeAsync(1000)
    expect(h.log.filter((x) => x.startsWith('changed'))).toEqual([])

    head = next
    await vi.advanceTimersByTimeAsync(1000)
    expect(h.log).toContain(`changed:${first.rev + 1}`)
    stop()

    const rawBefore = gh.calls.filter((c) => c.includes('raw.githubusercontent.com')).length
    const second = await client.getProject()
    expect(second.rev).toBe(first.rev + 1)
    expect(second.docs.find((d) => d.card?.id === 'ADR-002')?.card?.title).toBe('B2')
    const rawAfter = gh.calls.filter((c) => c.includes('raw.githubusercontent.com')).slice(rawBefore)
    expect(rawAfter).toEqual([`https://raw.githubusercontent.com/${OWNER}/${REPO}/${next}/docs/decisions/0002-b.md`])
  })

  it('spends two API requests per commit without a token and one per idle poll', async () => {
    vi.useFakeTimers()
    const next = 'd'.repeat(40)
    const files = await diskFiles(DEMO)
    const moved = new Map(files)
    let head = COMMIT
    const gh = fakeGitHub(files, { commits: new Map([[next, moved]]), head: () => head })
    const api = () => gh.calls.filter((c) => c.startsWith('https://api.github.com/'))
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage(), pollMs: 1000 })

    const first = await client.getProject()
    expect(api()).toEqual([
      `https://api.github.com/repos/${OWNER}/${REPO}/commits/main`,
      `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${COMMIT}?recursive=1`,
    ])

    const loaded = gh.calls.length
    await client.getProject()
    await client.getRaw(first.docs[0].docKey)
    await client.getArchitecture()
    await client.putLayout(first.layout.revision, { 'ADR-001': { x: 1, y: 1 } })
    expect(gh.calls.slice(loaded)).toEqual([])

    const stop = client.subscribe(handlers())
    await vi.advanceTimersByTimeAsync(3000)
    expect(gh.calls.slice(loaded)).toEqual(Array(3).fill(`https://api.github.com/repos/${OWNER}/${REPO}/commits/main`))

    head = next
    await vi.advanceTimersByTimeAsync(1000)
    stop()
    const beforeReload = gh.calls.length
    await client.getProject()
    const reload = gh.calls.slice(beforeReload)
    expect(reload.filter((c) => c.startsWith('https://api.github.com/'))).toEqual([
      `https://api.github.com/repos/${OWNER}/${REPO}/git/trees/${next}?recursive=1`,
    ])
    expect(reload.filter((c) => c.startsWith('https://raw.githubusercontent.com/'))).toEqual([])
  })

  it('with a token, fetches each blob through the API once', async () => {
    const files = await diskFiles(DEMO)
    const gh = fakeGitHub(files)
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage(), token: 't' })
    await client.getProject()
    const blobs = gh.calls.filter((c) => c.includes('/git/blobs/'))
    expect(gh.calls.filter((c) => c.startsWith('https://raw.githubusercontent.com/'))).toEqual([])
    expect(new Set(blobs).size).toBe(blobs.length)
    expect(gh.calls).toHaveLength(2 + blobs.length)
  })

  it('backs off until the rate limit resets', async () => {
    vi.useFakeTimers()
    vi.setSystemTime(Date.UTC(2026, 11, 20))
    const resetAt = Math.floor(Date.now() / 1000) + 600
    const fetch = vi.fn(async () => new Response('{}', { status: 403, headers: { 'x-ratelimit-remaining': '0', 'x-ratelimit-reset': String(resetAt) } }))
    const client = new GitHubProjectClient(target, { fetch, storage: memoryStorage(), pollMs: 1000 })
    const h = handlers()
    const stop = client.subscribe(h)
    await vi.advanceTimersByTimeAsync(1000)
    expect(fetch).toHaveBeenCalledTimes(1)
    expect(h.log).toContain('closed')
    await vi.advanceTimersByTimeAsync(5 * 60_000)
    expect(fetch).toHaveBeenCalledTimes(1)
    // the retry lands at the reset time, not one poll interval later
    await vi.advanceTimersByTimeAsync(5 * 60_000 - 1000 + 500)
    expect(fetch).toHaveBeenCalledTimes(2)
    stop()
  })

  it('drives ProjectSync to one applied snapshot', async () => {
    const gh = fakeGitHub(new Map([['docs/decisions/0001.md', { bytes: utf8('# x\n') }]]))
    const client = new GitHubProjectClient(target, { fetch: gh.fetch, storage: memoryStorage() })
    const applied: Envelope<ProjectPayload>[] = []
    const sync = new ProjectSync(client, { apply: (s) => applied.push(s), connection: () => {}, compromised: () => {}, switched: () => {}, error: (e) => { throw e } })
    sync.start()
    await vi.waitFor(() => expect(applied).toHaveLength(1))
    await new Promise((r) => setTimeout(r, 20))
    sync.stop()
    expect(applied).toHaveLength(1)
    expect(gh.calls.filter((c) => c.includes('/git/trees/'))).toHaveLength(1)
  })
})

describe('entry', () => {
  it('parses ?repo=owner/name&ref=', () => {
    expect(parseRepoParam('?repo=TinyWugaga/nodit&ref=feat/x')).toEqual({ owner: 'TinyWugaga', repo: 'nodit', ref: 'feat/x' })
    expect(parseRepoParam('?repo=a/b.git')).toEqual({ owner: 'a', repo: 'b', ref: null })
    expect(parseRepoParam('?repo=a/b&ref=')).toEqual({ owner: 'a', repo: 'b', ref: null })
    for (const bad of ['', '?repo=', '?repo=a', '?repo=a/b/c', '?repo=../x', '?repo=a/b%3Fq']) expect(parseRepoParam(bad)).toBeNull()
  })

  it('picks the GitHub client only for ?repo=', () => {
    expect(createClient('?repo=a/b')).toBeInstanceOf(GitHubProjectClient)
    vi.stubGlobal('document', { querySelector: () => null })
    try {
      expect(createClient('')).toBeInstanceOf(HttpProjectClient)
    } finally {
      vi.unstubAllGlobals()
    }
  })

  it('names the online viewer after the repo', () => {
    expect(new GitHubProjectClient({ owner: 'a', repo: 'b', ref: null }).label).toBe('a/b')
  })
})
