import { spawn } from 'node:child_process'
import { chmod, cp, mkdir, mkdtemp, readFile, realpath, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { Envelope, IdeasState } from '../core/protocol'
import { agentArgs, agentAvailable, runAgent } from '../server/agent'
import { IDEAS_SCHEMA, ideasPrompt, parseIdeas } from '../server/ideas'
import { start, type RunningServer } from '../server/server'

const DEMO = path.resolve(__dirname, '../examples/demo')
const IDEA = { kind: 'add', title: '到期提醒', benefit: '不會錯過期限。', effort: 'small', cards: ['T-003', 'T-999'], recommended: true }
const ENVELOPE = { is_error: false, structured_output: { ideas: [IDEA] }, total_cost_usd: 0.12, permission_denials: [{}] }

let base: string
let root: string
let bin: string
let srv: RunningServer | undefined

/** Stands in for the `claude` CLI: `--version` works, any other call runs `body`. */
async function fakeClaude(body: string) {
  await writeFile(
    bin,
    `#!${process.execPath}
const { spawn } = require('node:child_process')
const fs = require('node:fs')
if (process.argv.includes('--version')) { console.log('0.0.0'); process.exit(0) }
${body}
`,
  )
  await chmod(bin, 0o755)
}

const prints = (value: unknown) => `console.log(${JSON.stringify(JSON.stringify(value))})`
/** hangs together with a child that ignores SIGTERM, and records both pids */
const hangs = () => `
const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); process.stdout.write('up')"], { stdio: ['ignore', 'pipe', 'ignore'] })
child.stdout.once('data', () => fs.writeFileSync(${JSON.stringify(path.join(base, 'pids'))}, process.pid + ' ' + child.pid))
setInterval(() => {}, 1000)`

const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function until<T>(probe: () => Promise<T | undefined | false> | T | undefined | false, ms = 8000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await probe()
    if (v) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

const pids = () =>
  until(async () => {
    const text = await readFile(path.join(base, 'pids'), 'utf8').catch(() => '')
    return text.includes(' ') && text.split(' ').map(Number)
  })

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
    expect(await agentAvailable(bin)).toBe(false)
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
  const origin = () => `http://127.0.0.1:${srv!.port}`
  const send = (method: string, url: string, body?: unknown, headers = {}) =>
    fetch(`${origin()}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: origin(), 'X-Nodit-Token': srv!.owner.token, 'X-Nodit-Session': srv!.project.sessionId, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
  const ideas = (method: string, headers = {}) => send(method, '/api/assistant/ideas', undefined, headers)

  type Update = { event: string; data: Envelope<{ ideas: IdeasState }> }
  let tabs: (() => Promise<void>)[] = []
  afterEach(async () => {
    for (const close of tabs) await close()
    tabs = []
  })

  /** One tab's event stream; `next` waits for the first update that passes, `hello` included. */
  async function tab() {
    const ctrl = new AbortController()
    const reader = (await fetch(`${origin()}/api/events`, { signal: ctrl.signal })).body!.getReader()
    const seen: Update[] = []
    const pump = (async () => {
      let buf = ''
      const decoder = new TextDecoder()
      for (let r = await reader.read(); !r.done; r = await reader.read()) {
        buf += decoder.decode(r.value, { stream: true })
        for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
          const frame = buf.slice(0, i)
          buf = buf.slice(i + 2)
          const event = /^event: (.*)$/m.exec(frame)?.[1]
          if (event === 'hello' || event === 'ideas-job') seen.push({ event, data: JSON.parse(/^data: (.*)$/m.exec(frame)![1]) })
        }
      }
    })().catch(() => {})
    tabs.push(async () => {
      ctrl.abort()
      await pump
    })
    const next = async (pass: (s: IdeasState) => unknown) => (await until(() => seen.find((u) => pass(u.data.ideas)))).data.ideas
    return { next, hello: () => next(() => true) }
  }
  const hello = async () => (await tab()).hello()
  const finished = async (t: Awaited<ReturnType<typeof tab>>) => (await t.next((s) => s.job && s.job.status !== 'running')).job!

  async function serve(body: string) {
    await cp(DEMO, root, { recursive: true, filter: (src) => !/[\\/]\.nodit[\\/](writer\.lock|owner\.json|token)/.test(src) })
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
    await cp(DEMO, root, { recursive: true, filter: (src) => !/[\\/]\.nodit[\\/](writer\.lock|owner\.json|token)/.test(src) })
    srv = await start({ root, port: 0 })
    expect(await hello()).toEqual({ available: false, job: null })
    const res = await ideas('POST')
    expect(res.status).toBe(409)
    expect((await res.json()).code).toBe('no-agent')
  })

  it('stops the job when the project is switched, and the new project starts clean', async () => {
    await serve(hangs())
    const other = path.join(base, 'beta')
    await cp(DEMO, other, { recursive: true, filter: (src) => !/[\\/]\.nodit[\\/](writer\.lock|owner\.json|token)/.test(src) })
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
    await cp(DEMO, root, { recursive: true, filter: (src) => !/[\\/]\.nodit[\\/](writer\.lock|owner\.json|token)/.test(src) })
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
