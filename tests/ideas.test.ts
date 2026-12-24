import { spawn } from 'node:child_process'
import { mkdir, mkdtemp, readFile, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { agentArgs, agentVersion, runAgent } from '../server/agent'
import { IDEAS_SCHEMA, ideasPrompt, parseIdeas } from '../server/ideas'
import { start, type RunningServer } from '../server/server'
import { alive, copyDemo, fakeClaude as fake, hangs as hang, openTab, prints, readPids, sender, until } from './helpers/agent'

const IDEA = { kind: 'add', title: '到期提醒', benefit: '不會錯過期限。', effort: 'small', cards: ['T-003', 'T-999'], recommended: true }
const ENVELOPE = { is_error: false, structured_output: { ideas: [IDEA] }, total_cost_usd: 0.12, permission_denials: [{}] }

// each test starts real processes, which can take seconds on a busy machine
vi.setConfig({ testTimeout: 15_000 })

let base: string
let root: string
let bin: string
let srv: RunningServer | undefined

const fakeClaude = (body: string) => fake(bin, body)
const hangs = () => hang(path.join(base, 'pids'))
const pids = () => readPids(path.join(base, 'pids'))

beforeEach(async () => {
  base = await realpath(await mkdtemp(path.join(tmpdir(), 'nodit-ideas-')))
  root = path.join(base, 'alpha')
  bin = path.join(base, 'claude')
  await mkdir(root)
})

afterEach(async () => {
  await srv?.close()
  srv = undefined
  await rm(base, { recursive: true, force: true })
})

describe('agentArgs', () => {
  it('puts the prompt right after -p and keeps the read-only flags of SPEC-003', () => {
    expect(agentArgs('hi', { type: 'object' })).toEqual([
      '-p',
      'hi',
      '--restricted',
      '--strict-mcp-config',
      '--tools',
      'Read,Grep,Glob',
      '--disallowedTools',
      'Read(./.env*)',
      '--permission-mode',
      'dontAsk',
      '--no-session-persistence',
      '--output-format',
      'json',
      '--json-schema',
      '{"type":"object"}',
    ])
  })
})

describe('runAgent', () => {
  const run = (extra = {}) => runAgent({ bin, cwd: root, prompt: 'p', schema: IDEAS_SCHEMA, killGraceMs: 200, ...extra })

  it('returns the structured output, the cost and the number of refused calls', async () => {
    await fakeClaude(prints(ENVELOPE))
    expect(await run().result).toEqual({ output: ENVELOPE.structured_output, costUsd: 0.12, denied: 1 })
  })
  it('runs in the project directory', async () => {
    await fakeClaude(`console.log(JSON.stringify({ structured_output: { cwd: process.cwd() } }))`)
    expect((await run().result).output).toEqual({ cwd: root })
  })
  it('reports a non-zero exit with what the CLI said', async () => {
    await fakeClaude(`${prints({ is_error: true, result: 'Please run /login' })}; console.error('boom'); process.exitCode = 1`)
    await expect(run().result).rejects.toMatchObject({ message: 'claude 執行失敗（exit 1）', detail: 'Please run /login\nboom' })
  })
  it.each([
    ['output that is not JSON', `console.log('hello')`],
    ['is_error', prints({ ...ENVELOPE, is_error: true })],
    ['no structured output', prints({ result: 'text only' })],
    ['null', prints(null)],
  ])('fails on %s', async (_, body) => {
    await fakeClaude(body)
    await expect(run().result).rejects.toThrow('claude')
  })
  it('fails when the CLI is missing', async () => {
    await expect(run().result).rejects.toThrow('無法啟動 claude')
    expect(await agentVersion(bin)).toBeNull()
  })
  it('ends the main process and its children on cancel', async () => {
    await fakeClaude(hangs())
    const r = run()
    const failed = expect(r.result).rejects.toThrow('cancelled')
    const both = await pids()
    r.cancel()
    await failed
    await until(() => !both.some(alive))
  })
  it('ends them on timeout too', async () => {
    await fakeClaude(hangs())
    // long enough for both processes to start on a busy machine
    const failed = expect(run({ timeoutMs: 4000 }).result).rejects.toThrow('已停止')
    const both = await pids()
    await failed
    await until(() => !both.some(alive))
  }, 15_000)
})

describe('parseIdeas', () => {
  const known = new Set(['T-003'])
  const parse = (...ideas: unknown[]) => parseIdeas({ ideas }, known)

  it('drops cards that do not exist and keeps a single recommendation', () => {
    const [a, b] = parse(IDEA, { ...IDEA, title: ' two\nlines ' })
    expect(a).toMatchObject({ cards: ['T-003'], recommended: true })
    expect(b).toMatchObject({ title: 'two lines', recommended: false })
  })
  it.each([
    ['no list', {}],
    ['an empty list', { ideas: [] }],
    ['too many', { ideas: Array(7).fill(IDEA) }],
    ['null item', { ideas: [null] }],
    ['unknown kind', { ideas: [{ ...IDEA, kind: 'delete' }] }],
    ['unknown effort', { ideas: [{ ...IDEA, effort: 'huge' }] }],
    ['blank title', { ideas: [{ ...IDEA, title: ' ' }] }],
    ['long benefit', { ideas: [{ ...IDEA, benefit: 'x'.repeat(301) }] }],
    ['missing cards', { ideas: [{ ...IDEA, cards: undefined }] }],
  ])('rejects %s', (_, output) => {
    expect(() => parseIdeas(output, known)).toThrow('格式不正確')
  })
  it('names the configured folders in the prompt', () => {
    expect(ideasPrompt(['docs/adr', 'work/tasks'], 'docs/ARCH.md')).toContain('docs/adr、work/tasks')
  })
})

describe('assistant ideas API', () => {
  const send = (...args: Parameters<ReturnType<typeof sender>>) => sender(srv!)(...args)
  const ideas = (method: string, headers = {}) => send(method, '/api/assistant/ideas', undefined, headers)

  const tabs: (() => Promise<void>)[] = []
  afterEach(async () => {
    for (const close of tabs.splice(0)) await close()
  })
  const tab = async () => {
    const t = await openTab(srv!.port, 'ideas-job', 'ideas')
    tabs.push(t.close)
    return t
  }
  const hello = async () => (await tab()).hello()
  const finished = async (t: Awaited<ReturnType<typeof tab>>) => (await t.next((s) => s.job && s.job.status !== 'running')).job!

  async function serve(body: string) {
    await copyDemo(root)
    await fakeClaude(body)
    srv = await start({ root, port: 0, browseRoot: base, agent: { bin, killGraceMs: 200 } })
    const t = await tab()
    await t.next((s) => s.available)
    return t
  }

  it('runs in the background and hands the result to a tab that connects later', async () => {
    const t = await serve(prints(ENVELOPE))
    const res = await ideas('POST')
    expect(res.status).toBe(202)
    expect((await res.json()).ideas.job.status).toBe('running')
    await finished(t)
    expect((await hello()).job).toMatchObject({ status: 'done', costUsd: 0.12, denied: 1, ideas: [{ title: '到期提醒', cards: ['T-003'] }] })
  })

  it('shows a running job to a reconnecting tab, refuses a second one, and cancels', async () => {
    const t = await serve(hangs())
    await ideas('POST')
    expect((await hello()).job?.status).toBe('running')
    const again = await ideas('POST')
    expect(again.status).toBe(409)
    expect((await again.json()).code).toBe('ideas-busy')
    const both = await pids()
    expect((await ideas('DELETE')).status).toBe(202)
    expect((await finished(t)).status).toBe('cancelled')
    await until(() => !both.some(alive))
  })

  it('keeps the reason of a failure and allows another try', async () => {
    const t = await serve(`console.error('no credits'); process.exitCode = 1`)
    await ideas('POST')
    expect(await finished(t)).toMatchObject({ status: 'failed', detail: 'no credits' })
    expect((await ideas('POST')).status).toBe(202)
  })

  it('needs the token and the current session', async () => {
    await serve(prints(ENVELOPE))
    expect((await ideas('POST', { 'X-Nodit-Token': 'nope' })).status).toBe(401)
    expect((await ideas('POST', { 'X-Nodit-Session': 'old' })).status).toBe(412)
    expect((await ideas('POST', { Origin: 'http://evil.test' })).status).toBe(403)
    expect((await hello()).job).toBeNull()
  })

  it('refuses to start without the CLI', async () => {
    await copyDemo(root)
    srv = await start({ root, port: 0 })
    expect(await hello()).toEqual({ available: false, job: null })
    const res = await ideas('POST')
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('no-agent')
  })

  it('stops the job when the project is switched, and the new project starts clean', async () => {
    await serve(hangs())
    const other = path.join(base, 'beta')
    await copyDemo(other)
    await ideas('POST')
    const both = await pids()
    expect((await send('POST', '/api/project/switch', { path: other })).status).toBe(200)
    await until(() => !both.some(alive))
    expect(await hello()).toEqual({ available: true, job: null })
  })

  it('stops the job when the server closes', async () => {
    await serve(hangs())
    await ideas('POST')
    const both = await pids()
    await srv!.close()
    srv = undefined
    await until(() => !both.some(alive))
  })

  it.each(['SIGHUP', 'SIGTERM'] as const)('stops the job when the CLI gets %s', async (sig) => {
    await copyDemo(root)
    await fakeClaude(hangs())
    const repo = path.resolve(__dirname, '..')
    const cli = spawn(process.execPath, ['--import', 'tsx', path.join(repo, 'server/cli.ts'), root, '--port', '0'], {
      cwd: repo,
      env: { ...process.env, HOME: base, PATH: `${base}${path.delimiter}${process.env.PATH}` },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    let both: number[] = []
    try {
      let out = ''
      cli.stdout.on('data', (d) => (out += d))
      const url = await until(() => /http:\S+/.exec(out)?.[0])
      const post = async () => {
        const { token } = JSON.parse(await readFile(path.join(root, '.nodit/token'), 'utf8'))
        const { sessionId } = await (await fetch(`${url}/api/health`)).json()
        const res = await fetch(`${url}/api/assistant/ideas`, { method: 'POST', headers: { Origin: url, 'X-Nodit-Token': token, 'X-Nodit-Session': sessionId } })
        return res.status === 202
      }
      await until(post)
      both = await pids()
      cli.kill(sig)
      await until(() => cli.exitCode !== null || cli.signalCode !== null, 10_000)
      await until(() => !both.some(alive), 3000)
    } finally {
      cli.kill('SIGKILL')
      for (const pid of both.filter(alive)) process.kill(pid, 'SIGKILL')
    }
  }, 20_000)
})
