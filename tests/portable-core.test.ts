import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { build } from 'esbuild'
import { describe, expect, it } from 'vitest'
import { fromUtf8, sha1Hex } from '../core/bytes'
import { collectDocs, collectReviews, readLayoutFrom, type DocSource } from '../core/collect'
import { loadConfig } from '../core/config'
import { CARD_KINDS } from '../core/domain'
import { gitBlobHash } from '../core/parse'
import { fsSource, readLayout, scanDocs, scanReviews } from '../core/scan'

const ROOT = fileURLToPath(new URL('..', import.meta.url))

describe('sha1Hex', () => {
  const nodeSha1 = (b: Uint8Array) => createHash('sha1').update(b).digest('hex')

  it('matches node:crypto across padding boundaries and multi-byte text', () => {
    for (const len of [0, 1, 55, 56, 57, 63, 64, 65, 119, 120, 1000]) {
      const bytes = Uint8Array.from({ length: len }, (_, i) => (i * 131 + len) & 0xff)
      expect(sha1Hex(bytes)).toBe(nodeSha1(bytes))
    }
    expect(sha1Hex('卡片 ✓ 🚀')).toBe(createHash('sha1').update('卡片 ✓ 🚀').digest('hex'))
  })

  it('gives the git blob hash `git hash-object` gives', () => {
    expect(gitBlobHash(Buffer.from(''))).toBe('e69de29bb2d1d6434b8b29ae775ad8c2e48c5391')
    expect(gitBlobHash(Buffer.from('hello\n'))).toBe('ce013625030ba8dba906f756967f9e9ca394464a')
  })
})

describe('fromUtf8', () => {
  it('decodes like Buffer#toString, keeping a BOM and replacing invalid bytes', () => {
    const bytes = Buffer.from([0xef, 0xbb, 0xbf, 0x61, 0xff, 0x62])
    expect(fromUtf8(bytes)).toBe(bytes.toString('utf8'))
  })
})

describe('browser-safe core', () => {
  it('bundles collect, mutate, github and projectConfig for the browser without Node built-ins', async () => {
    const result = await build({
      entryPoints: ['collect', 'mutate', 'github', 'projectConfig'].map((m) => join(ROOT, `core/${m}.ts`)),
      bundle: true,
      platform: 'browser',
      format: 'esm',
      write: false,
      outdir: 'out',
      logLevel: 'silent',
    })
    expect(result.errors).toEqual([])
  })

  it('reads the same project through an in-memory source as through the file system', async () => {
    const root = join(ROOT, 'examples/demo')
    const { config } = await loadConfig(root)
    const disk = fsSource(root)
    const files = new Map<string, Uint8Array>()
    for (const dir of [...CARD_KINDS.map((k) => config.paths[k]), config.paths.review]) {
      for (const rel of await disk.list(dir)) {
        const full = `${dir.replace(/\/+$/, '')}/${rel}`
        const buf = await disk.read(full).catch(() => null)
        if (buf) files.set(full, new Uint8Array(buf))
      }
    }
    files.set(config.paths.layout, new Uint8Array(await readFile(join(root, config.paths.layout))))
    const memory: DocSource = {
      async list(dir) {
        const prefix = dir.replace(/\/+$/, '') + '/'
        return [...files.keys()].filter((p) => p.startsWith(prefix)).map((p) => p.slice(prefix.length))
      },
      async read(rel) {
        return files.get(rel) ?? null
      },
    }

    const [docs, viaMemory] = [await scanDocs(root, config), await collectDocs(memory, config)]
    expect(docs.length).toBeGreaterThan(0)
    expect(viaMemory).toEqual(docs)
    expect(await collectReviews(memory, config)).toEqual(await scanReviews(root, config))
    expect(await readLayoutFrom(memory, config.paths.layout)).toEqual(await readLayout(root, config.paths.layout))
  })
})
