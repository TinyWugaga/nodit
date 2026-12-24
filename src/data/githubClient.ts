import { fromUtf8 } from '../../core/bytes'
import { GitHubError, githubProjectId, githubSource, resolveCommit, type BlobCache, type GitHubRepo, type GitHubSource } from '../../core/github'
import { toClientDoc } from '../../core/parse'
import { CONFIG_INVALID, loadConfigFrom } from '../../core/projectConfig'
import type { Envelope, MutationResult, ProjectPayload } from '../../core/protocol'
import { scanProject } from '../../core/snapshot'
import { recordRecentRepo, repoLabel, type RepoTarget } from './repoTarget'
import type { DeleteResult, DirListing, Failure, ImportResult, InitPlanView, LayoutResult, ProjectClient, RecentProjects, ReviewResult, SubscribeHandlers } from './client'

export const READ_ONLY_MESSAGE = '線上版目前是唯讀，要修改請在本地用 Nodit 開啟這個 repo'

const TOKEN_KEY = 'nodit:github-token'

export function readToken(): string | undefined {
  try {
    return sessionStorage.getItem(TOKEN_KEY) || undefined
  } catch {
    return undefined
  }
}

export function saveToken(token: string | null) {
  if (token) sessionStorage.setItem(TOKEN_KEY, token)
  else sessionStorage.removeItem(TOKEN_KEY)
}

export { parseRepoParam, type RepoTarget } from './repoTarget'

/** Polling HEAD costs one API request; without a token the hourly budget is 60, shared with loading. */
const POLL_MS = { anonymous: 60_000, token: 15_000 }

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

export type GitHubClientOptions = {
  token?: string
  fetch?: GitHubRepo['fetch']
  storage?: Storage
  pollMs?: number
  now?: () => number
}

/**
 * Read-only `ProjectClient` over a GitHub repo. Every write fails with `auth`; layout moves stay in
 * localStorage. `subscribe` polls the branch HEAD and reports a new rev when it moves.
 */
export class GitHubProjectClient implements ProjectClient {
  readonly readOnly = true
  connGen = 0
  sessionId: string | null
  private readonly repo: GitHubRepo
  private readonly cache: BlobCache = new Map()
  private readonly storage: Storage | undefined
  private readonly pollMs: number
  private readonly now: () => number
  private ref: string
  private commit: string | null = null
  private rev = 0
  private resolving: Promise<string> | null = null
  private building: { commit: string; promise: Promise<Envelope<ProjectPayload>> } | null = null
  private loaded: { commit: string; source: GitHubSource; snapshot: Envelope<ProjectPayload> } | null = null

  constructor(
    readonly target: RepoTarget,
    opts: GitHubClientOptions = {},
  ) {
    this.repo = { owner: target.owner, repo: target.repo, token: opts.token, fetch: opts.fetch }
    this.ref = target.ref ?? 'HEAD'
    this.sessionId = `github:${target.owner}/${target.repo}@${this.ref}`
    this.storage = opts.storage ?? (typeof localStorage === 'undefined' ? undefined : localStorage)
    this.pollMs = opts.pollMs ?? (opts.token ? POLL_MS.token : POLL_MS.anonymous)
    this.now = opts.now ?? Date.now
  }

  get label() {
    return repoLabel(this.target)
  }

  private get layoutKey() {
    return `nodit:layout:${this.sessionId}`
  }

  /** Resolves HEAD once per poll; concurrent callers share the request. */
  private head(): Promise<string> {
    this.resolving ??= resolveCommit(this.repo, this.ref).finally(() => (this.resolving = null))
    return this.resolving
  }

  private envelope<T extends object>(projectId: string, payload: T): Envelope<T> {
    return { projectId, sessionId: this.sessionId!, rev: this.rev, ...payload }
  }

  private localLayout(): Record<string, { x: number; y: number }> | null {
    try {
      const text = this.storage?.getItem(this.layoutKey)
      const data = text ? JSON.parse(text) : null
      return data && typeof data === 'object' ? data : null
    } catch {
      return null
    }
  }

  async getProject(): Promise<Envelope<ProjectPayload>> {
    const commit = this.commit ?? (this.commit = await this.head())
    if (this.loaded?.commit === commit) return this.withLocalLayout(this.loaded.snapshot)
    // the sync's first fetch and its hello refetch arrive together; build each commit once
    if (this.building?.commit !== commit) {
      const promise = this.build(commit)
      this.building = { commit, promise }
      promise.catch(() => this.building?.promise === promise && (this.building = null))
    }
    return this.withLocalLayout(await this.building.promise)
  }

  private async build(commit: string): Promise<Envelope<ProjectPayload>> {
    const source = githubSource({ ...this.repo, commit, cache: this.cache })
    const loaded = await loadConfigFrom(source, githubProjectId(this.target.owner, this.target.repo))
    const { config } = loaded
    const configInvalid = loaded.diagnostics.some((d) => d.code === CONFIG_INVALID)
    await source.prefetch([...(['adr', 'milestone', 'task', 'spec', 'review'] as const).map((k) => config.paths[k])])
    const scan = await scanProject(source, config, { exists: loaded.exists, configInvalid })
    if (this.loaded) this.rev++
    else {
      this.rev = 1
      // only a repo that actually loaded goes into the switcher's history
      recordRecentRepo(this.target, this.now(), this.storage)
    }
    const snapshot = this.envelope(config.projectId, {
      name: this.target.repo,
      root: this.sessionId!,
      initialized: loaded.exists,
      config,
      status: scan.status,
      docs: scan.docs.map((d) => ({ ...toClientDoc(d), writable: false })),
      reviews: scan.reviews.map((r) => ({ ...r, writable: false })),
      layout: scan.layout,
      architecture: { path: config.paths.architecture, revision: scan.architectureRevision },
      diagnostics: [...loaded.diagnostics, ...scan.layoutDiagnostics, ...scan.crossDiagnostics, ...scan.reviewDiagnostics],
    })
    this.loaded = { commit, source, snapshot }
    return snapshot
  }

  /** Positions dragged in this browser win over the repo's layout file; the revision tells them apart. */
  private withLocalLayout(snapshot: Envelope<ProjectPayload>): Envelope<ProjectPayload> {
    const local = this.localLayout()
    if (!local) return snapshot
    return { ...snapshot, layout: { revision: `local:${snapshot.layout.revision}`, data: { ...snapshot.layout.data, ...local } } }
  }

  private readOnlyFailure(): Failure {
    return { ok: false, reason: 'auth', message: READ_ONLY_MESSAGE }
  }

  private async mutation(): Promise<MutationResult> {
    return { ok: false, reason: 'auth', message: READ_ONLY_MESSAGE }
  }

  patchDoc = () => this.mutation()
  putRaw = () => this.mutation()
  patchLinks = () => this.mutation()

  async deleteDoc(): Promise<DeleteResult> {
    return this.readOnlyFailure()
  }

  async createCard() {
    return this.readOnlyFailure()
  }

  async patchReview(): Promise<ReviewResult> {
    return this.readOnlyFailure()
  }

  async putLayout(_baseRevision: string, data: Record<string, { x: number; y: number }>): Promise<LayoutResult> {
    const snapshot = this.loaded?.snapshot
    if (!snapshot) return { ok: false, reason: 'error', message: '專案尚未載入' }
    try {
      this.storage?.setItem(this.layoutKey, JSON.stringify(data))
    } catch (err) {
      return { ok: false, reason: 'error', message: `無法存到瀏覽器：${(err as Error).message}` }
    }
    // a fresh rev so the store accepts the response as newer than the snapshot it holds
    this.rev++
    return { ok: true, revision: `local:${snapshot.layout.revision}`, meta: { projectId: snapshot.projectId, sessionId: this.sessionId!, rev: this.rev } }
  }

  async getRaw(docKey: string) {
    const doc = this.loaded?.snapshot.docs.find((d) => d.docKey === docKey)
    const buf = doc && (await this.loaded!.source.read(doc.path))
    if (!doc || !buf) throw new Error('找不到這份文件')
    return { revision: doc.revision, text: fromUtf8(buf) }
  }

  async getArchitecture() {
    if (!this.loaded) await this.getProject()
    const { source, snapshot } = this.loaded!
    const path = snapshot.config.paths.architecture
    const buf = await source.read(path)
    return { path, revision: snapshot.architecture.revision, markdown: buf ? fromUtf8(buf) : null }
  }

  async getInitPlan(): Promise<InitPlanView> {
    throw new Error(READ_ONLY_MESSAGE)
  }

  async applyInit() {
    return this.readOnlyFailure()
  }

  async importLegacy(): Promise<ImportResult> {
    return this.readOnlyFailure()
  }

  startIdeas = async () => this.readOnlyFailure()
  cancelIdeas = async () => this.readOnlyFailure()
  startReview = async () => this.readOnlyFailure()
  cancelReview = async () => this.readOnlyFailure()

  async listDir(): Promise<DirListing> {
    throw new Error(READ_ONLY_MESSAGE)
  }

  async recentProjects(): Promise<RecentProjects> {
    throw new Error(READ_ONLY_MESSAGE)
  }

  async switchProject() {
    return this.readOnlyFailure()
  }

  /**
   * Polls HEAD instead of a server stream. A rate-limited poll waits for the reset time; a hidden
   * tab skips its turn so an idle tab does not spend the hourly budget.
   */
  subscribe(h: SubscribeHandlers) {
    let timer: ReturnType<typeof setTimeout> | undefined
    let stopped = false
    const schedule = (ms: number) => {
      if (!stopped) timer = setTimeout(poll, ms)
    }
    const poll = async () => {
      if (typeof document !== 'undefined' && document.hidden) return schedule(this.pollMs)
      try {
        const sha = await this.head()
        if (stopped) return
        h.status('open')
        if (sha !== this.commit) {
          this.commit = sha
          // the next getProject builds the new commit; rev + 1 is what it will carry
          h.changed({ projectId: this.loaded?.snapshot.projectId ?? '', sessionId: this.sessionId!, rev: this.rev + 1, changed: [] })
        }
        schedule(this.pollMs)
      } catch (err) {
        if (stopped) return
        h.status('closed')
        const wait = err instanceof GitHubError && err.code === 'rate-limited' && err.resetAt ? err.resetAt * 1000 - Date.now() : this.pollMs
        schedule(Math.max(wait, this.pollMs))
      }
    }
    this.connGen++
    h.status('open')
    h.hello({ projectId: '', sessionId: this.sessionId!, rev: this.rev })
    schedule(this.pollMs)
    return () => {
      stopped = true
      clearTimeout(timer)
    }
  }
}
