import { execFile, spawn, type ChildProcess } from 'node:child_process'

const AGENT_TIMEOUT = 10 * 60_000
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
    /** the CLI answered in a shape we do not know, so its version matters */
    public unknownFormat = false,
  ) {
    super(message)
  }
}

export class AgentCancelled extends Error {}

/** Shared by every open project: which CLI to run and whether it answered `--version` (`null` while still asking). */
export type AgentInfo = { bin: string; available: boolean | null; timeoutMs?: number; killGraceMs?: number }

/** `output` is the structured output when a schema was given, otherwise the agent's last message. */
type AgentResult = { output: unknown; costUsd?: number; denied: number }
export type AgentRun = { result: Promise<AgentResult>; cancel: () => void }
type AgentOptions = { bin: string; cwd: string; prompt: string; schema?: object; timeoutMs?: number; killGraceMs?: number }

/**
 * Read-only agent, see SPEC-003: no repo settings, hooks or MCP servers, no writes, shell or network,
 * and nothing outside the working directory. The prompt must directly follow `-p`, otherwise the
 * variadic `--disallowedTools` swallows it.
 */
export function agentArgs(prompt: string, schema?: object): string[] {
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
    ...(schema ? ['--json-schema', JSON.stringify(schema)] : []),
  ]
}

/** `null` when the CLI cannot be run. */
export function agentVersion(bin: string): Promise<string | null> {
  return new Promise((resolve) => {
    execFile(bin, ['--version'], { timeout: 15_000 }, (err, stdout) => resolve(err ? null : stdout.trim()))
  })
}

const tail = (text: string) => text.trim().slice(-TAIL)

function parseOutput(stdout: string, stderr: string, structured: boolean): AgentResult {
  let data: Record<string, unknown>
  try {
    data = JSON.parse(stdout)
  } catch {
    throw new AgentError('claude 的輸出不是預期的 JSON 格式', [tail(stdout), tail(stderr)].filter(Boolean).join('\n'), true)
  }
  const output = structured ? data?.structured_output : data?.result
  if (!data || typeof data !== 'object' || data.is_error === true || (structured ? !output : typeof output !== 'string')) {
    const said = typeof data?.result === 'string' ? tail(data.result) : ''
    throw new AgentError('claude 沒有產生可用的結果', [said, tail(stderr)].filter(Boolean).join('\n') || undefined, data?.is_error !== true)
  }
  return {
    output,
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

/** SIGKILL takes effect a moment after it is sent; wait for it, but never longer than `ms`. */
async function groupGone(child: ChildProcess, ms = 1000) {
  if (!GROUPS || !child.pid) return
  for (const end = Date.now() + ms; Date.now() < end; await new Promise((r) => setTimeout(r, 10))) {
    try {
      process.kill(-child.pid, 0)
    } catch (err) {
      // EPERM: only processes that already ended are left (macOS)
      if (['ESRCH', 'EPERM'].includes((err as NodeJS.ErrnoException).code!)) return
    }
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
        const reason = stopped
        void groupGone(child).then(() => reject(reason))
        return
      }
      const stdout = Buffer.concat(out).toString('utf8')
      if (code !== 0) return reject(new AgentError(`claude 執行失敗（exit ${code}）`, failureDetail(stdout, stderr)))
      try {
        resolve(parseOutput(stdout, stderr, Boolean(schema)))
      } catch (err) {
        reject(err)
      }
    })
  })

  return { result, cancel: () => stop(new AgentCancelled('cancelled')) }
}
