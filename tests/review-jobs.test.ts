import { mkdir, mkdtemp, readdir, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { DEFAULT_PATHS, type NoditConfig } from '../core/projectConfig'
import { gitBlobHash } from '../core/parse'
import type { ReviewJob } from '../core/protocol'
import { renderReviewPrompt, renderSkill } from '../core/templates'
import { agentArgs } from '../server/agent'
import { parseAgentReview } from '../server/reviewJobs'
import { start, type RunningServer } from '../server/server'
import { alive, copyDemo, fakeClaude, hangs, openTab, prints, readPids, sender, until } from './helpers/agent'

const REVIEW = '---\nverdict: changes\n---\n\n## Summary\n\n可行。\n\n## Findings\n\n- [ ] **P1** 補上測試。\n'
const says = (result: unknown, extra = {}) => ({ is_error: false, result, total_cost_usd: 0.3, permission_denials: [], ...extra })

// each test starts real processes, which can take seconds on a busy machine
vi.setConfig({ testTimeout: 15_000 })

let base: string
let root: string
let bin: string
let srv: RunningServer | undefined
let tabs: (() => Promise<void>)[] = []

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'nodit-review-jobs-')))
  root = path.join(base, 'alpha')
  bin = path.join(base, 'claude')
  await mkdir(root)
})

afterEach(async () => {
  for (const close of tabs.splice(0)) await close()
  await srv?.close()
  srv = undefined
  await rm(base, { recursive: true, force: true })
})

describe('agent flags', () => {
  it('puts the prompt right after -p and keeps the flags of SPEC-003', () => {
    expect(agentArgs('hi')).toEqual(
      ['-p', 'hi', '--restricted', '--strict-mcp-config', '--tools', 'Read,Grep,Glob', '--disallowedTools', 'Read(./.env*)', '--permission-mode', 'dontAsk', '--no-session-persistence', '--output-format', 'json'],
    )
  })
})

describe('writing rules', () => {
  const config = { paths: DEFAULT_PATHS } as NoditConfig
  const prompt = renderReviewPrompt(config, { id: 'ADR-001', path: 'docs/decisions/ADR-001-a.md' })
  it('are the same for the button and the skill', () => {
    const skill = renderSkill('review', config)
    for (const rule of ['每個要求修改、補充或做決定的事項', '方向有根本問題寫 `reject`', '優先序與期限寫在項目開頭，例如', '其他段落只放背景']) {
      const line = skill.split('\n').find((l) => l.includes(rule))!
      expect(prompt).toContain(line.replace(/^\d+\. |^- /, ''))
    }
  })
  it('leave out how the manual flow creates its file', () => {
    expect(prompt).toContain('不要嘗試寫檔')
    expect(prompt).not.toMatch(/target_rev|openssl|set -C|shasum/)
  })
})

describe('parseAgentReview', () => {
  it('keeps the verdict and the text, and drops every other field', () => {
    const r = parseAgentReview(REVIEW.replace('verdict: changes', 'verdict: approve\nstatus: addressed\ntarget: [ADR-002]'))
    expect(r).toMatchObject({ verdict: 'approve', dropped: ['status', 'target'], unticked: 0 })
    expect(r.body.startsWith('## Summary')).toBe(true)
  })
  it('sets every ticked item back to open', () => {
    const list = ['- [x] a', '  - [X] b', '* [x] c', '+ [x] d', '1. [x] e', '2) [x] f', '> - [x] g', '- - [x] h', '-\t[x] i', '-', '  [x] j', '- [ ] k']
    const r = parseAgentReview(`---\r\nverdict: changes\r\n---\r\n## Findings\r\n\r\n${list.join('\r\n')}`)
    expect(r.unticked).toBe(10)
    expect(r.body).not.toMatch(/\[x\]/i)
  })
  it('leaves links and prose alone', () => {
    const body = '## Findings\n\n[x](https://a.test) 與 a[x] 不是勾選。'
    expect(parseAgentReview(`---\nverdict: approve\n---\n${body}`)).toMatchObject({ unticked: 0, body })
  })
  it.each([
    ['no frontmatter', '## Findings\n\n- [ ] a', 'verdict'],
    ['an unknown verdict', REVIEW.replace('changes', 'maybe'), 'verdict'],
    ['no verdict', REVIEW.replace('verdict: changes', 'status: open'), 'verdict'],
    ['broken YAML', REVIEW.replace('verdict: changes', 'verdict: [changes'), 'verdict'],
    ['no Findings', REVIEW.replace('## Findings', '### Findings'), 'Findings'],
    ['Findings only inside a code block', '---\nverdict: approve\n---\n```\n## Findings\n```', 'Findings'],
  ])('rejects %s and shows how the answer began', (_, output, message) => {
    expect(() => parseAgentReview(output)).toThrow(message)
    try {
      parseAgentReview(output)
    } catch (err) {
      expect((err as { detail?: string }).detail).toBe(output.trim())
    }
  })
})

describe('review jobs API', () => {
  const go = () => path.join(base, 'go')
  /** answers once the test creates the `go` file */
  const waitsThen = (body: string) => `const t = setInterval(() => { if (fs.existsSync(${JSON.stringify(go())})) { clearInterval(t); ${body} } }, 10)`
  const release = () => writeFile(go(), '')
  const pidFile = () => path.join(base, 'pids')
  const send = (...args: Parameters<ReturnType<typeof sender>>) => sender(srv!)(...args)
  const review = (target: unknown, headers = {}) => send('POST', '/api/reviews/jobs', { target }, headers)
  const code = async (res: Response) => [res.status, (await res.json()).code]
  const tab = async () => {
    const t = await openTab(srv!.port, 'review-job', 'reviewJobs')
    tabs.push(t.close)
    return t
  }
  type Tab = Awaited<ReturnType<typeof tab>>
  const jobIn = async (t: Tab, target: string, ...statuses: ReviewJob['status'][]) => {
    const pick = (jobs: ReviewJob[]) => jobs.find((j) => j.target === target && statuses.includes(j.status))
    return pick((await t.next((s) => pick(s.jobs))).jobs)!
  }
  const ended = (t: Tab, target = 'ADR-001') => jobIn(t, target, 'succeeded', 'failed', 'cancelled')
  const files = async (dir = root) => (await readdir(path.join(dir, 'docs/reviews'))).filter((f) => f.includes('-claude-')).sort()
  let before: string[]
  const added = async () => (await files()).filter((f) => !before.includes(f))

  async function serve(body: string, agent = {}) {
    await copyDemo(root)
    before = await files()
    await fakeClaude(bin, body)
    srv = await start({ root, port: 0, browseRoot: base, agent: { bin, killGraceMs: 200, ...agent } })
    const t = await tab()
    await t.next((s) => s.available)
    return t
  }
  /** holds the job in `writing`: the file exists, the snapshot does not know it yet */
  function holdWrite() {
    let open!: () => void
    const gate = new Promise<void>((r) => (open = r))
    const { project } = srv!
    const original = project.applyReviewWritten.bind(project)
    project.applyReviewWritten = async (r) => {
      await gate
      return original(r)
    }
    return open
  }

  it('writes a review whose metadata is the server’s own', async () => {
    const answer = REVIEW.replace('verdict: changes', 'verdict: changes\nreviewer: mallory\ntarget_rev: {}').replace('- [ ]', '- [x]')
    const t = await serve(prints(says(answer, { permission_denials: [{}] })))
    const card = srv!.project.snapshot().docs.find((d) => d.card?.id === 'ADR-001')!
    const rev = gitBlobHash(await readFile(path.join(root, card.path)))
    const res = await review('ADR-001')
    expect(res.status).toBe(202)
    const { jobId } = await res.json()
    const job = await ended(t)
    expect(job).toMatchObject({ id: jobId, status: 'succeeded', costUsd: 0.3, denied: 1, dropped: ['reviewer', 'target_rev'], unticked: 1 })
    const [name, ...rest] = await added()
    expect(rest).toEqual([])
    expect(name).toMatch(/^\d{4}-\d{2}-\d{2}-ADR-001-claude-[0-9a-f]{6}\.md$/)
    const text = await readFile(path.join(root, 'docs/reviews', name), 'utf8')
    expect(text).toBe(
      `---\ntype: review\ntarget: [ADR-001]\nreviewer: claude\ndate: ${name.slice(0, 10)}\nverdict: changes\nstatus: open\ntarget_rev:\n  ADR-001: ${rev}\n---\n\n## Summary\n\n可行。\n\n## Findings\n\n- [ ] **P1** 補上測試。\n`,
    )
    const linked = srv!.project.snapshot().reviews.find((r) => r.path === `docs/reviews/${name}`)!
    expect(linked.targets).toMatchObject([{ id: 'ADR-001', state: 'current' }])
    expect(linked.docKey).toBe((job as { docKey: string }).docKey)
  })

  it('records the fingerprint from before the agent started', async () => {
    const t = await serve(waitsThen(prints(says(REVIEW))))
    const card = srv!.project.snapshot().docs.find((d) => d.card?.id === 'ADR-001')!
    const file = path.join(root, card.path)
    const old = await readFile(file)
    await review('ADR-001')
    await writeFile(file, `${old}\n補充。\n`)
    await srv!.project.rescan()
    await release()
    const job = await ended(t)
    const linked = srv!.project.getReview((job as { docKey: string }).docKey)!
    expect(linked.review!.targetRev['ADR-001']).toBe(gitBlobHash(old))
    expect(linked.targets[0].state).toBe('stale')
  })

  it.each([
    ['a non-zero exit', `console.error('no credits'); process.exitCode = 1`, 'no credits'],
    ['output that is not JSON', `console.log('hello'); console.error('odd')`, 'claude --version：0.0.0\nhello\nodd'],
    ['a result that is not text', `${prints(says({ a: 1 }))}; console.error('odd')`, 'claude --version：0.0.0\nodd'],
    ['is_error', `${prints(says('Please run /login', { is_error: true }))}; console.error('odd')`, 'Please run /login\nodd'],
    ['an unknown verdict', prints(says(REVIEW.replace('changes', 'maybe'))), REVIEW.replace('changes', 'maybe').trim()],
    ['no Findings', prints(says('---\nverdict: approve\n---\n好')), '---\nverdict: approve\n---\n好'],
  ])('fails on %s, says why and writes nothing', async (_, body, detail) => {
    const t = await serve(body)
    await review('ADR-001')
    expect(await ended(t)).toMatchObject({ status: 'failed', detail })
    expect(await added()).toEqual([])
    expect((await review('ADR-001')).status).toBe(202)
  })

  it('runs one job per card and two at most, and shows them to a tab that connects later', async () => {
    await serve(waitsThen(prints(says(REVIEW))))
    expect((await review('ADR-001')).status).toBe(202)
    expect(await code(await review('ADR-001'))).toEqual([409, 'review-busy'])
    expect((await review('ADR-002')).status).toBe(202)
    expect(await code(await review('ADR-003'))).toEqual([429, 'review-limit'])
    const later = await tab()
    expect((await later.hello()).jobs.map((j) => [j.target, j.status])).toEqual([['ADR-001', 'running'], ['ADR-002', 'running']])
    await release()
    expect((await ended(later)).status).toBe('succeeded')
    expect((await ended(later, 'ADR-002')).status).toBe('succeeded')
    expect(await added()).toHaveLength(2)
  })

  it('cannot be cancelled while the file is being written, nor afterwards', async () => {
    const t = await serve(prints(says(REVIEW)))
    const open = holdWrite()
    await review('ADR-001')
    const { id } = await jobIn(t, 'ADR-001', 'writing')
    expect(await code(await send('DELETE', `/api/reviews/jobs/${id}`))).toEqual([409, 'review-writing'])
    open()
    expect((await ended(t)).status).toBe('succeeded')
    expect(await code(await send('DELETE', `/api/reviews/jobs/${id}`))).toEqual([409, 'review-ended'])
    expect((await send('DELETE', '/api/reviews/jobs/00000000-0000-0000-0000-000000000000')).status).toBe(404)
  })

  it('ends every process on cancel and frees the slot', async () => {
    const t = await serve(hangs(pidFile()))
    const { jobId } = await (await review('ADR-001')).json()
    const both = await readPids(pidFile())
    expect((await send('DELETE', `/api/reviews/jobs/${jobId}`)).status).toBe(202)
    expect((await ended(t)).status).toBe('cancelled')
    await until(() => !both.some(alive))
    expect(await added()).toEqual([])
    expect((await review('ADR-001')).status).toBe(202)
  })

  it('writes nothing when the cancelled CLI still answers and exits 0', async () => {
    const answer = `process.on('SIGTERM', () => { ${prints(says(REVIEW))}; process.exit(0) }); fs.writeFileSync(${JSON.stringify(pidFile())}, process.pid + ' 0'); setInterval(() => {}, 1000)`
    const t = await serve(answer)
    const { jobId } = await (await review('ADR-001')).json()
    await readPids(pidFile())
    await send('DELETE', `/api/reviews/jobs/${jobId}`)
    expect((await ended(t)).status).toBe('cancelled')
    expect(await added()).toEqual([])
  })

  it('ends every process on timeout and writes nothing', async () => {
    const t = await serve(hangs(pidFile()), { timeoutMs: 4000 })
    await review('ADR-001')
    const both = await readPids(pidFile())
    expect(await ended(t)).toMatchObject({ status: 'failed', message: expect.stringContaining('已停止') })
    await until(() => !both.some(alive))
    expect(await added()).toEqual([])
  }, 15_000)

  it('cancels a running job when the project is switched, and the new project starts clean', async () => {
    await serve(hangs(pidFile()))
    const other = path.join(base, 'beta')
    await copyDemo(other)
    await review('ADR-001')
    const both = await readPids(pidFile())
    expect((await send('POST', '/api/project/switch', { path: other })).status).toBe(200)
    expect(both.some(alive)).toBe(false)
    expect(await added()).toEqual([])
    expect(await (await tab()).hello()).toEqual({ available: true, jobs: [] })
  })

  it('waits for a review being written before it leaves the project', async () => {
    const t = await serve(prints(says(REVIEW)))
    const other = path.join(base, 'beta')
    await copyDemo(other)
    const open = holdWrite()
    const old = srv!.project
    await review('ADR-001')
    await jobIn(t, 'ADR-001', 'writing')
    let switched = false
    const res = send('POST', '/api/project/switch', { path: other }).then((r) => ((switched = true), r))
    await new Promise((r) => setTimeout(r, 1000))
    expect(switched).toBe(false)
    expect(srv!.project).toBe(old)
    open()
    expect((await res).status).toBe(200)
    expect((await ended(t)).status).toBe('succeeded')
    expect(await added()).toHaveLength(1)
  })

  it('closes in order: the write finishes, the agents end, then the lock goes', async () => {
    // the first call answers, the second one hangs
    const once = path.join(base, 'once')
    const t = await serve(`if (!fs.existsSync(${JSON.stringify(once)})) { fs.writeFileSync(${JSON.stringify(once)}, ''); ${prints(says(REVIEW))} } else { ${hangs(pidFile())} }`)
    const open = holdWrite()
    await review('ADR-001')
    await jobIn(t, 'ADR-001', 'writing')
    await review('ADR-002')
    const both = await readPids(pidFile())
    const { owner, project } = srv!
    const seen: unknown[] = []
    const spy = <T extends object>(target: T, method: keyof T, name: string) => {
      const original = (target[method] as () => Promise<void>).bind(target)
      target[method] = (async () => {
        seen.push([name, both.some(alive), (await added()).length])
        return original()
      }) as T[keyof T]
    }
    spy(project, 'stop', 'stop')
    spy(owner, 'release', 'release')
    const closing = srv!.close()
    await new Promise((r) => setTimeout(r, 500))
    // still draining: the other agent has not been touched yet
    expect(both.every(alive)).toBe(true)
    expect(seen).toEqual([])
    open()
    await closing
    srv = undefined
    expect(seen).toEqual([
      ['stop', false, 1],
      ['release', false, 1],
    ])
  })

  it('needs the token, the session, a known card and the CLI', async () => {
    await serve(prints(says(REVIEW)))
    expect((await review('ADR-001', { 'X-Nodit-Token': 'nope' })).status).toBe(401)
    expect((await review('ADR-001', { 'X-Nodit-Session': 'old' })).status).toBe(412)
    expect((await review('../x')).status).toBe(400)
    expect((await review(undefined)).status).toBe(400)
    expect((await review('ADR-999')).status).toBe(404)
    const card = srv!.project.snapshot().docs.find((d) => d.card?.id === 'ADR-001')!
    await writeFile(path.join(root, 'docs/decisions/ADR-001-copy.md'), await readFile(path.join(root, card.path)))
    await srv!.project.rescan()
    expect((await review('ADR-001')).status).toBe(422)
    expect((await (await tab()).hello()).jobs).toEqual([])
  })

  it('refuses without the CLI', async () => {
    await copyDemo(root)
    srv = await start({ root, port: 0 })
    expect(await code(await review('ADR-001'))).toEqual([409, 'no-agent'])
  })
})
