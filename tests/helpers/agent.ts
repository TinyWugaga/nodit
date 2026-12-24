import { chmod, cp, readFile, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { Envelope, IdeasState, ReviewJobsState } from '../../core/protocol'
import type { RunningServer } from '../../server/server'

const DEMO = path.resolve(__dirname, '../../examples/demo')

export const copyDemo = (to: string) => cp(DEMO, to, { recursive: true, filter: (src) => !/[\\/]\.nodit[\\/](writer\.lock|owner\.json|token)/.test(src) })

/** Stands in for the `claude` CLI: `--version` works, any other call runs `body`. */
export async function fakeClaude(bin: string, body: string) {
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

export const prints = (value: unknown) => `console.log(${JSON.stringify(JSON.stringify(value))})`

/** Hangs together with a child that ignores SIGTERM, and records both pids. */
export const hangs = (pidFile: string) => `
const child = spawn(process.execPath, ['-e', "process.on('SIGTERM', () => {}); setInterval(() => {}, 1000); process.stdout.write('up')"], { stdio: ['ignore', 'pipe', 'ignore'] })
child.stdout.once('data', () => fs.writeFileSync(${JSON.stringify(pidFile)}, process.pid + ' ' + child.pid))
setInterval(() => {}, 1000)`

export const alive = (pid: number) => {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

export async function until<T>(probe: () => Promise<T | undefined | false> | T | undefined | false, ms = 8000): Promise<T> {
  const end = Date.now() + ms
  for (;;) {
    const v = await probe()
    if (v) return v
    if (Date.now() > end) throw new Error('timed out')
    await new Promise((r) => setTimeout(r, 20))
  }
}

export const readPids = (pidFile: string) =>
  until(async () => {
    const text = await readFile(pidFile, 'utf8').catch(() => '')
    return text.includes(' ') && text.split(' ').map(Number)
  })

export const sender = (srv: RunningServer) => {
  const origin = `http://127.0.0.1:${srv.port}`
  return (method: string, url: string, body?: unknown, headers = {}) =>
    fetch(`${origin}${url}`, {
      method,
      headers: { 'Content-Type': 'application/json', Origin: origin, 'X-Nodit-Token': srv.owner.token, 'X-Nodit-Session': srv.project.sessionId, ...headers },
      body: body === undefined ? undefined : JSON.stringify(body),
    })
}

type Payloads = { ideas: IdeasState; reviewJobs: ReviewJobsState }

/** One tab's event stream; `next` waits for the first update that passes, `hello` included. */
export async function openTab<K extends keyof Payloads>(port: number, event: string, key: K) {
  const ctrl = new AbortController()
  const reader = (await fetch(`http://127.0.0.1:${port}/api/events`, { signal: ctrl.signal })).body!.getReader()
  const seen: Payloads[K][] = []
  const pump = (async () => {
    let buf = ''
    const decoder = new TextDecoder()
    for (let r = await reader.read(); !r.done; r = await reader.read()) {
      buf += decoder.decode(r.value, { stream: true })
      for (let i = buf.indexOf('\n\n'); i >= 0; i = buf.indexOf('\n\n')) {
        const frame = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const name = /^event: (.*)$/m.exec(frame)?.[1]
        if (name === 'hello' || name === event) seen.push((JSON.parse(/^data: (.*)$/m.exec(frame)![1]) as Envelope<Payloads>)[key])
      }
    }
  })().catch(() => {})
  const next = (pass: (s: Payloads[K]) => unknown) => until(() => seen.find((s) => pass(s)))
  const close = async () => {
    ctrl.abort()
    await pump
  }
  return { next, hello: () => next(() => true), close }
}
