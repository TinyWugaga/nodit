import { fromUtf8, joinPosix } from './bytes'
import type { NoditConfig } from './projectConfig'
import { CARD_KINDS, LINK_FIELD, SUPERSEDED_STATUS, type CardKind } from './domain'
import { claimedIds, docKeyOf, parseDoc, sha1, type ParsedDoc } from './parse'
import type { ClientReview, Diagnostic } from './protocol'
import { parseReview } from './review'
import { linkSpecs } from './spec'

/** A read that is refused for a known reason; any other thrown error is reported as `read-failed`. */
export class UnreadableError extends Error {
  constructor(
    public code: 'path-outside',
    message: string,
  ) {
    super(message)
  }
}

/**
 * Where project files come from: the local file system for the CLI server, a GitHub tree online.
 * Paths are posix and relative to the project root.
 */
export type DocSource = {
  /** every file under `dir`, relative to `dir`; a missing folder is empty, any other failure throws */
  list(dir: string): Promise<string[]>
  /** null when the file does not exist */
  read(rel: string): Promise<Uint8Array | null>
}

async function listMarkdown(source: DocSource, dir: string): Promise<string[]> {
  return (await source.list(dir))
    .filter((e) => e.endsWith('.md') && !e.split('/').some((seg) => seg.startsWith('.')))
    .map((e) => joinPosix(dir, e))
    .sort()
}

export function kindForPath(config: NoditConfig, rel: string): CardKind | undefined {
  return CARD_KINDS.find((k) => rel.startsWith(config.paths[k].replace(/\/$/, '') + '/'))
}

/** Placeholder for a file that cannot be read (or must not be): listed with a diagnostic only. */
function unreadableDoc(rel: string, kind: CardKind, code: string, message: string): ParsedDoc {
  const docKey = docKeyOf(rel)
  return {
    docKey,
    path: rel,
    kind,
    revision: code,
    sectionStates: {},
    sections: {},
    diagnostics: [{ level: 'error', code, message, docKey, path: rel }],
    legacy: false,
    inferred: [],
    reservedIds: claimedIds(rel, kind),
    writable: false,
  }
}

export async function readDocFrom(source: DocSource, rel: string, kind: CardKind): Promise<ParsedDoc | null> {
  let buf: Uint8Array | null
  try {
    buf = await source.read(rel)
  } catch (err) {
    if (err instanceof UnreadableError) return unreadableDoc(rel, kind, err.code, err.message)
    return unreadableDoc(rel, kind, 'read-failed', `無法讀取檔案：${(err as Error).message}`)
  }
  return buf ? parseDoc(rel, buf, kind) : null
}

export async function collectDocs(source: DocSource, config: NoditConfig): Promise<ParsedDoc[]> {
  const docs: ParsedDoc[] = []
  for (const kind of CARD_KINDS) {
    for (const rel of await listMarkdown(source, config.paths[kind])) {
      const doc = await readDocFrom(source, rel, kind)
      if (doc) docs.push(doc)
    }
  }
  return docs
}

export async function collectReviews(source: DocSource, config: NoditConfig): Promise<ClientReview[]> {
  const out: ClientReview[] = []
  for (const rel of await listMarkdown(source, config.paths.review)) {
    let buf: Uint8Array | null
    try {
      buf = await source.read(rel)
    } catch (err) {
      const message = err instanceof UnreadableError ? err.message : `無法讀取檔案：${(err as Error).message}`
      out.push({
        docKey: docKeyOf(rel),
        path: rel,
        revision: 'unreadable',
        targets: [],
        body: '',
        diagnostics: [{ level: 'error', code: 'read-failed', message, path: rel }],
        writable: false,
      })
      continue
    }
    if (buf) out.push(parseReview(rel, buf))
  }
  return out
}

/**
 * Project-wide checks that depend on more than one document. Returns the docs with
 * cross-document diagnostics folded in (duplicate ids also disable metadata writes).
 */
export function crossValidate(docs: ParsedDoc[]): { docs: ParsedDoc[]; diagnostics: Diagnostic[] } {
  const byId = new Map<string, ParsedDoc[]>()
  for (const d of docs) {
    if (!d.card) continue
    const list = byId.get(d.card.id) ?? []
    list.push(d)
    byId.set(d.card.id, list)
  }
  const diagnostics: Diagnostic[] = []
  const supersededBy = new Map<string, string[]>()
  for (const d of docs) {
    if (!d.card || !SUPERSEDED_STATUS[d.card.type]) continue
    for (const old of d.card.links.supersedes) supersededBy.set(old, [...(supersededBy.get(old) ?? []), d.card.id])
  }
  const out = docs.map((d) => {
    const extra: Diagnostic[] = []
    const by = d.card && supersededBy.get(d.card.id)
    const expected = d.card && SUPERSEDED_STATUS[d.card.type]
    if (d.card && expected && by && d.card.status !== expected) {
      extra.push({
        level: 'warning',
        code: 'supersede-status',
        message: `已被 ${by.join('、')} 取代，但 status 仍是 ${d.card.status}`,
        docKey: d.docKey,
        path: d.path,
      })
    }
    if (d.card) {
      const dupes = byId.get(d.card.id)!
      if (dupes.length > 1) {
        extra.push({
          level: 'error',
          code: 'id-duplicate',
          message: `ID ${d.card.id} 重複：${dupes.map((x) => x.path).join('、')}`,
          docKey: d.docKey,
          path: d.path,
        })
      }
      const l = d.card.links
      const refs: [string, string][] = [
        ...l.implements.map((t) => [LINK_FIELD.implements, t] as [string, string]),
        ...l.depends.map((t) => [LINK_FIELD.depends, t] as [string, string]),
        ...l.supersedes.map((t) => [LINK_FIELD.supersedes, t] as [string, string]),
        ...l.relates.map((t) => [LINK_FIELD.relates, t] as [string, string]),
        ...(l.milestone ? [[LINK_FIELD['part-of'], l.milestone] as [string, string]] : []),
      ]
      for (const [field, target] of refs) {
        if (!byId.has(target)) {
          extra.push({ level: 'warning', code: 'link-dangling', message: `${field} 指向不存在的 ${target}`, docKey: d.docKey, path: d.path })
        }
      }
    }
    if (!extra.length) return d
    diagnostics.push(...extra)
    return {
      ...d,
      diagnostics: [...d.diagnostics, ...extra],
      writable: d.writable && !extra.some((x) => x.level === 'error'),
    }
  })
  const specs = linkSpecs(out)
  return { docs: specs.docs, diagnostics: [...diagnostics, ...specs.diagnostics] }
}

export type LayoutFile = { revision: string; data: Record<string, { x: number; y: number }> }

export async function readLayoutFrom(source: DocSource, rel: string): Promise<{ layout: LayoutFile; diagnostics: Diagnostic[] }> {
  let buf: Uint8Array | null = null
  try {
    buf = await source.read(rel)
  } catch (err) {
    const diagnostics: Diagnostic[] =
      err instanceof UnreadableError ? [{ level: 'error', code: err.code, message: err.message, path: rel }] : []
    return { layout: { revision: 'absent', data: {} }, diagnostics }
  }
  if (!buf) return { layout: { revision: 'absent', data: {} }, diagnostics: [] }
  try {
    const data = JSON.parse(fromUtf8(buf))
    return { layout: { revision: sha1(buf), data: data && typeof data === 'object' ? data : {} }, diagnostics: [] }
  } catch {
    return {
      layout: { revision: sha1(buf), data: {} },
      diagnostics: [{ level: 'warning', code: 'layout-invalid', message: `${rel} 不是有效的 JSON，座標改用自動排列`, path: rel }],
    }
  }
}
