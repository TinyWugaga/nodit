import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { describe, expect, it } from 'vitest'
import { ONLINE_CSP, ONLINE_META_CSP } from '../server/csp'
import pkg from '../package.json'

type VercelConfig = {
  buildCommand: string
  outputDirectory: string
  headers: { source: string; headers: { key: string; value: string }[] }[]
}

const vercel = JSON.parse(await readFile(fileURLToPath(new URL('../vercel.json', import.meta.url)), 'utf8')) as VercelConfig
const header = (key: string) => vercel.headers.find((h) => h.source === '/(.*)')?.headers.find((h) => h.key === key)?.value

describe('vercel.json', () => {
  it('builds the online viewer into the directory it serves', () => {
    expect(vercel.buildCommand).toBe('npm run build:online')
    expect(pkg.scripts['build:online']).toContain(`--outDir ${vercel.outputDirectory}`)
  })

  it('sends the online CSP from server/csp.ts on every path, including frame-ancestors', () => {
    expect(header('Content-Security-Policy'), 'copy ONLINE_CSP from server/csp.ts into vercel.json').toBe(ONLINE_CSP)
    expect(ONLINE_CSP).toContain("frame-ancestors 'none'")
  })

  it('keeps the in-page policy identical apart from frame-ancestors, which <meta> cannot carry', () => {
    expect(ONLINE_META_CSP).not.toContain('frame-ancestors')
    expect(ONLINE_CSP.replace("; frame-ancestors 'none'", '')).toBe(ONLINE_META_CSP)
  })
})
