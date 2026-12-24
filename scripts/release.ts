import { execFile } from 'node:child_process'
import { appendFile, readFile } from 'node:fs/promises'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

// semver.org's grammar without build metadata: npm drops `+build`, so two versions could publish as the same one
const SEMVER = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-((?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*)(?:\.(?:0|[1-9]\d*|\d*[a-zA-Z-][0-9a-zA-Z-]*))*))?$/

export class ReleaseError extends Error {}

export type Release = { version: string; distTag: string }

export type Plan =
  | { action: 'none' }
  | { action: 'tag'; commit: string }
  | { action: 'publish'; commit: string; distTag: string }

function core(version: string) {
  const m = SEMVER.exec(version)
  return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null
}

/** Validates package.json's version against the version npm currently serves as `latest`. */
export function checkRelease(version: string, latest: string | null): Release {
  const m = SEMVER.exec(version)
  if (!m) throw new ReleaseError(`package.json 的 version ${version} 不是合法的版本號（例：1.2.3、1.2.3-beta.1）`)

  const pre = m[4]
  if (pre) {
    const id = pre.split('.')[0]
    return { version, distTag: /^[a-zA-Z]/.test(id) ? id.toLowerCase() : 'next' }
  }

  const base = latest && core(latest)
  if (base) {
    const next = core(version)!
    const cmp = next.map((n, i) => n - base[i]).find((d) => d !== 0) ?? 0
    if (cmp <= 0) throw new ReleaseError(`${version} 沒有比 npm 上的 latest ${latest} 新`)
  }
  return { version, distTag: 'latest' }
}

/**
 * Decides what a push to main still has to do for package.json's version.
 * The tag is created last, so an existing tag means the release is complete.
 */
export function planRelease(state: {
  version: string
  head: string
  tagExists: boolean
  /** Commit the version was published from, or null when npm does not have it */
  publishedFrom: string | null
  latest: string | null
}): Plan {
  if (state.tagExists) return { action: 'none' }
  if (state.publishedFrom) return { action: 'tag', commit: state.publishedFrom }
  return { action: 'publish', commit: state.head, distTag: checkRelease(state.version, state.latest).distTag }
}

const run = promisify(execFile)

async function npmView(spec: string, field: string) {
  try {
    const { stdout } = await run('npm', ['view', spec, field])
    return stdout.trim()
  } catch (err) {
    if (/E404/.test(String((err as { stderr?: string }).stderr))) return null
    throw err
  }
}

async function main() {
  const { name, version } = JSON.parse(await readFile(new URL('../package.json', import.meta.url), 'utf8')) as { name: string; version: string }
  const [head, tagRef, publishedFrom, latest] = await Promise.all([
    run('git', ['rev-parse', 'HEAD']).then((r) => r.stdout.trim()),
    run('git', ['ls-remote', 'origin', `refs/tags/v${version}`]).then((r) => r.stdout.trim()),
    npmView(`${name}@${version}`, 'gitHead'),
    npmView(name, 'dist-tags.latest'),
  ])
  if (publishedFrom === '') throw new ReleaseError(`npm 上的 ${name}@${version} 沒有記錄 commit，請手動補 tag v${version}`)

  const plan = planRelease({ version, head, tagExists: tagRef !== '', publishedFrom, latest })
  if (plan.action === 'none') console.log(`v${version} 已發佈，不需要動作`)
  else if (plan.action === 'tag') console.log(`${name}@${version} 已在 npm 上，補上 tag v${version}（${plan.commit}）`)
  else console.log(`發佈 ${name}@${version} → dist-tag ${plan.distTag}`)

  if (process.env.GITHUB_OUTPUT) {
    const lines = Object.entries({ version, ...plan }).map(([key, value]) => `${key}=${value}\n`)
    await appendFile(process.env.GITHUB_OUTPUT, lines.join(''))
  }
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  main().catch((err) => {
    console.error(err instanceof ReleaseError ? `::error::${err.message}` : err)
    process.exit(1)
  })
}
