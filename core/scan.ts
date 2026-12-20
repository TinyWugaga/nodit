import { readdir, readFile } from 'node:fs/promises'
import path from 'node:path'
import { collectDocs, collectReviews, readDocFrom, readLayoutFrom, UnreadableError, type DocSource } from './collect'
import type { NoditConfig } from './projectConfig'
import type { CardKind } from './domain'
import type { ParsedDoc } from './parse'
import type { ClientReview } from './protocol'
import { resolveReadable, ScopeError } from './scope'

export { crossValidate, kindForPath, type LayoutFile } from './collect'

export const TMP_MARK = '.nodit-tmp-'

/** The project folder on disk, reading only inside it (symlinks that leave it are refused). */
export function fsSource(root: string): DocSource {
  return {
    async list(dir) {
      try {
        const entries = (await readdir(path.join(root, dir), { recursive: true })) as string[]
        return entries.map((e) => e.split(path.sep).join('/'))
      } catch (err) {
        // a missing folder is empty; any other failure must not look like "all cards were deleted"
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return []
        throw err
      }
    },
    async read(rel) {
      try {
        return await readFile(await resolveReadable(root, rel))
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
        if (err instanceof ScopeError) throw new UnreadableError('path-outside', err.message)
        throw err
      }
    },
  }
}

export function readDoc(root: string, rel: string, kind: CardKind): Promise<ParsedDoc | null> {
  return readDocFrom(fsSource(root), rel, kind)
}

export function scanDocs(root: string, config: NoditConfig): Promise<ParsedDoc[]> {
  return collectDocs(fsSource(root), config)
}

export function scanReviews(root: string, config: NoditConfig): Promise<ClientReview[]> {
  return collectReviews(fsSource(root), config)
}

export function readLayout(root: string, rel: string) {
  return readLayoutFrom(fsSource(root), rel)
}
