import { execFile, spawn, type ChildProcess } from 'node:child_process'

export const AGENT_TIMEOUT = 10 * 60_000
const KILL_GRACE = 5000
const MAX_OUTPUT = 4 * 1024 * 1024
const TAIL = 2000
/** process groups do not exist on Windows; there only the main process is signalled */
const GROUPS = process.platform !== 'win32'

export class AgentError extends Error {
  constructor(
    message: string,
    /** what the CLI printed last, for the user to diagnose */
    public detail?: string,
  ) {
    super(message)
  }
}

export class AgentCancelled extends Error {}

export type AgentResult = { output: unknown; costUsd?: number; denied: number }
export type AgentRun = { result: Promise<AgentResult>; cancel: () => void }
export type AgentOptions = { bin: string; cwd: string; prompt: string; schema: object; timeoutMs?: number; killGraceMs?: number }

/**
 * Read-only agent, see SPEC-003: no repo settings, hooks or MCP servers, no writes, shell or network,
 * and nothing outside the working directory. The prompt must directly follow `-p`, otherwise the
 * variadic `--disallowedTools` swallows it.
 */
export function agentArgs(prompt: string, schema: object): string[] {
  return [
    '-p',
    prompt,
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
    JSON.stringify(schema),
  ]
}

export function agentAvailable(bin: string): Promise<boolean> {
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 15_000 }, (err) => resolve(!err))
  })
}

const tail = (text: string) => text.trim().slice(-TAIL)

function parseOutput(stdout: string, stderr: string): AgentResult {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(stdout)
  } catch {
    throw new AgentError('claude 的輸出不是預期的 JSON 格式', [tail(stdout), tail(stderr)].filter(Boolean).join('\n'))
  }
  if (!data || typeof data !== 'object' || data.is_error === true || !data.structured_output) {
    const said = typeof data?.result === 'string' ? tail(data.result) : ''
    throw new AgentError('claude 沒有產生可用的結果', [said, tail(stderr)].filter(Boolean).join('\n') || undefined)
  }
  return {
    output: data.structured_output,
    costUsd: typeof data.total_cost_usd === 'number' ? data.total_cost_usd : undefined,
    denied: Array.isArray(data.permission_denials) ? data.permission_denials.length : 0,
  }
}

/** On failure the CLI may still print its JSON envelope; show the message inside it, not the envelope. */
function failureDetail(stdout: string, stderr: string) {
  let said = tail(stdout)
  try {
    const result = (JSON.parse(stdout) as { result?: unknown }).result
    if (typeof result === 'string') said = tail(result)
  } catch {
    // plain text
  }
  return [said, tail(stderr)].filter(Boolean).join('\n') || undefined
}

function signal(child: ChildProcess, sig: NodeJS.Signals) {
  if (!child.pid) return
  try {
    if (GROUPS) process.kill(-child.pid, sig)
    else child.kill(sig)
  } catch {
    // already gone
  }
}

/** Runs the CLI in its own process group, so cancelling also ends the child processes it starts. */
export function runAgent({ bin, cwd, prompt, schema, timeoutMs = AGENT_TIMEOUT, killGraceMs = KILL_GRACE }: AgentOptions): AgentRun {
  const child = spawn(bin, agentArgs(prompt, schema), { cwd, detached: GROUPS, stdio: ['ignore', 'pipe', 'pipe'] })
  /** why we stopped it; the exit code cannot tell */
  let stopped: Error | null = null
  let killTimer: NodeJS.Timeout | undefined

  const stop = (reason: Error) => {
    if (stopped) return
    stopped = reason
    signal(child, 'SIGTERM')
    killTimer = setTimeout(() => {
      signal(child, 'SIGKILL')
      // a process that left the group can hold the pipes open; closing them lets `close` fire
      killTimer = setTimeout(() => {
        child.stdout!.destroy()
        child.stderr!.destroy()
      }, 1000)
    }, killGraceMs)
  }

  const result = new Promise<AgentResult>((resolve, reject) => {
    const out: Buffer[] = []
    let size = 0
    let stderr = ''
    const timeout = setTimeout(() => stop(new AgentError(`超過 ${Math.round(timeoutMs / 60_000)} 分鐘還沒完成，已停止`)), timeoutMs)
    const settle = () => {
      clearTimeout(timeout)
      clearTimeout(killTimer)
    }
    child.stdout!.on('data', (chunk: Buffer) => {
      size += chunk.length
      if (size > MAX_OUTPUT) stop(new AgentError('claude 的輸出過大，已停止'))
      else out.push(chunk)
    })
    child.stderr!.on('data', (chunk: Buffer) => {
      stderr = (stderr + chunk.toString('utf8')).slice(-2 * TAIL)
    })
    child.on('error', (err) => {
      settle()
      reject(stopped ?? new AgentError('無法啟動 claude', err.message))
    })
    child.on('close', (code) => {
      settle()
      if (stopped) {
        // the main process is gone, but a child of it may have ignored SIGTERM
        signal(child, 'SIGKILL')
        return reject(stopped)
      }
      const stdout = Buffer.concat(out).toString('utf8')
      if (code !== 0) return reject(new AgentError(`claude 執行失敗（exit ${code}）`, failureDetail(stdout, stderr)))
      try {
        resolve(parseOutput(stdout, stderr))
      } catch (err) {
        reject(err)
      }
    })
  })

  return { result, cancel: () => stop(new AgentCancelled('cancelled')) }
}
