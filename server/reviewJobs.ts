import { randomUUID } from 'node:crypto'
import { parseDocument } from 'yaml'
import { REVIEW_VERDICTS } from '../core/domain'
import { splitDoc } from '../core/frontmatter'
import type { ClientReview, ReviewJob, ReviewJobsState } from '../core/protocol'
import { findHeadings } from '../core/sections'
import { ValidationError } from '../core/writer'
import { AgentCancelled, AgentError, agentVersion, runAgent, type AgentInfo, type AgentRun } from './agent'

const MAX_JOBS = 2
const HEAD = 600
/** a ticked checkbox at the start of a line, behind any mix of quote, bullet and number markers */
const TICKED = /^([ \t>]*(?:(?:[-*+]|\d{1,9}[.)])[ \t>]+)*)\[[xX]\](?=\s)/gm

type AgentReview = { verdict: string; body: string; dropped: string[]; unticked: number }

/** Only the verdict and the text are the agent's; everything else it put in the frontmatter is dropped. */
export function parseAgentReview(output: string): AgentReview {
  const text = output.replace(/\r\n?/g, '\n').trim()
  const reject = (message: string) => new AgentError(message, text.slice(0, HEAD) || undefined)
  const split = splitDoc(text)
  const doc = split.fm && parseDocument(text.slice(split.fm.start, split.fm.end))
  const data: unknown = doc && !doc.errors.length ? doc.toJS() : null
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw reject('claude 的評估開頭沒有可讀的 verdict')
  const { verdict, ...rest } = data as Record<string, unknown>
  if (typeof verdict !== 'string' || !(REVIEW_VERDICTS as readonly string[]).includes(verdict)) {
    throw reject(`claude 的 verdict 不是 ${REVIEW_VERDICTS.join('、')} 其中之一`)
  }
  let unticked = 0
  const body = text.slice(split.bodyStart).replace(TICKED, (_, lead: string) => {
    unticked++
    return `${lead}[ ]`
  })
  if (!findHeadings(body).some((h) => h.level === 2 && h.name === 'Findings')) throw reject('claude 的評估沒有 ## Findings 段落')
  return { verdict, body: body.trim(), dropped: Object.keys(rest), unticked }
}

export function renderReviewFile(review: Pick<AgentReview, 'verdict' | 'body'>, meta: { target: string; date: string; rev: string }): string {
  return `---
type: review
target: [${meta.target}]
reviewer: claude
date: ${meta.date}
verdict: ${review.verdict}
status: open
target_rev:
  ${meta.target}: ${meta.rev}
---

${review.body}
`
}

type Request = {
  target: string
  /** fingerprint of the card before the agent started; never recomputed, see SPEC-003 */
  rev: string
  prompt: string
}

type Source = {
  root: string
  /** counts the write as in flight, or refuses it because the project is closing; must not await */
  enter: () => boolean
  leave: () => void
  write: (target: string, date: string, text: string) => Promise<ClientReview>
}

type Entry = { job: ReviewJob; run: AgentRun; cancelled: boolean; settled: Promise<void> }

const active = (e: Entry) => e.job.status === 'running' || e.job.status === 'writing'
/** local date as YYYY-MM-DD */
const today = () => new Date().toLocaleDateString('sv')

/** Evaluations of one project. In memory only; the latest job of each card is kept so a reload still shows it. */
export class ReviewJobs {
  private entries = new Map<string, Entry>()
  private closed = false

  constructor(
    private agent: AgentInfo,
    private source: Source,
    private onChange: () => void,
  ) {}

  state(): ReviewJobsState {
    return { available: this.agent.available, jobs: [...this.entries.values()].map((e) => e.job) }
  }

  start(req: Request): ReviewJob | 'busy' | 'limit' {
    const running = [...this.entries.values()].filter(active)
    if (running.some((e) => e.job.target === req.target)) return 'busy'
    if (running.length >= MAX_JOBS) return 'limit'
    const { bin, timeoutMs, killGraceMs } = this.agent
    const run = runAgent({ bin, cwd: this.source.root, prompt: req.prompt, timeoutMs, killGraceMs })
    const job: ReviewJob = { id: randomUUID(), target: req.target, startedAt: new Date().toISOString(), status: 'running' }
    const entry: Entry = { job, run, cancelled: false, settled: Promise.resolve() }
    this.entries.set(req.target, entry)
    entry.settled = this.finish(entry, req)
    this.onChange()
    return job
  }

  cancel(id: string): 'ok' | 'unknown' | 'writing' | 'ended' {
    const entry = [...this.entries.values()].find((e) => e.job.id === id)
    if (!entry) return 'unknown'
    if (entry.job.status === 'writing') return 'writing'
    if (entry.job.status !== 'running') return 'ended'
    this.stop(entry)
    return 'ok'
  }

  /** Cancels what still runs and resolves once every process has ended. */
  async close() {
    this.closed = true
    const all = [...this.entries.values()]
    for (const e of all) if (e.job.status === 'running') this.stop(e)
    await Promise.all(all.map((e) => e.settled))
  }

  /** Remembered here because the exit code cannot tell: a cancelled CLI may still exit 0. */
  private stop(entry: Entry) {
    entry.cancelled = true
    entry.run.cancel()
  }

  private set(entry: Entry, job: ReviewJob) {
    entry.job = job
    if (!this.closed) this.onChange()
  }

  private async finish(entry: Entry, req: Request) {
    const { id, target, startedAt } = entry.job
    const base = { id, target, startedAt }
    let spent: { costUsd?: number; denied?: number } = {}
    try {
      const result = await entry.run.result
      const { costUsd, denied } = result
      spent = { costUsd, denied }
      const review = parseAgentReview(result.output as string)
      const date = today()
      const text = renderReviewFile(review, { target, date, rev: req.rev })
      if (entry.cancelled || !this.source.enter()) return this.set(entry, { ...base, status: 'cancelled' })
      try {
        this.set(entry, { ...base, status: 'writing' })
        const { docKey, path } = await this.source.write(target, date, text)
        const { dropped, unticked } = review
        this.set(entry, { ...base, status: 'succeeded', docKey, path, costUsd, denied, dropped, unticked })
      } finally {
        this.source.leave()
      }
    } catch (err) {
      if (err instanceof AgentCancelled || entry.cancelled) return this.set(entry, { ...base, status: 'cancelled' })
      this.set(entry, { ...base, status: 'failed', ...spent, ...(await this.explain(err)) })
    }
  }

  private async explain(err: unknown): Promise<{ message: string; detail?: string }> {
    if (err instanceof AgentError) {
      if (!err.unknownFormat) return { message: err.message, detail: err.detail }
      const version = await agentVersion(this.agent.bin)
      return { message: err.message, detail: [`claude --version：${version ?? '無法取得'}`, err.detail].filter(Boolean).join('\n') }
    }
    if (err instanceof ValidationError) return { message: '評估結果不符合 review 格式，沒有寫入', detail: err.diagnostics.map((d) => d.message).join('\n') }
    console.error('[nodit] review job failed:', err)
    return { message: '寫入 review 時發生錯誤', detail: (err as Error).message }
  }
}
