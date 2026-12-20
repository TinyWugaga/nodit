import { fromUtf8 } from './bytes'
import { collectDocs, collectReviews, crossValidate, readLayoutFrom, type DocSource, type LayoutFile } from './collect'
import { CARD_KINDS } from './domain'
import { sha1, type ParsedDoc } from './parse'
import type { NoditConfig } from './projectConfig'
import type { ClientReview, ComponentState, Diagnostic, ProjectStatus } from './protocol'
import { linkReviews } from './review'
import { findBlock, SKILL_KINDS, skillPath } from './templates'

export const AI_PATHS = ['AGENTS.md', 'CLAUDE.md', ...SKILL_KINDS.map(skillPath)]

export type ProjectScan = {
  docs: ParsedDoc[]
  crossDiagnostics: Diagnostic[]
  reviews: ClientReview[]
  reviewDiagnostics: Diagnostic[]
  layout: LayoutFile
  layoutDiagnostics: Diagnostic[]
  architectureRevision: string
  status: ProjectStatus
}

export type ScanOptions = {
  exists: boolean
  configInvalid: boolean
  /** applied to each scanned doc before cross-document checks (the server keeps stale cards here) */
  mapDoc?: (doc: ParsedDoc) => ParsedDoc
  /** whether a card folder exists; defaults to "lists at least one file", which is all a git tree can tell */
  dirExists?: (dir: string) => Promise<boolean>
}

export async function fileRevision(source: DocSource, rel: string): Promise<string> {
  try {
    const buf = await source.read(rel)
    return buf ? sha1(buf) : 'absent'
  } catch {
    return 'absent'
  }
}

/** Everything a project snapshot derives from its files, the same for the local server and the online client. */
export async function scanProject(source: DocSource, config: NoditConfig, opts: ScanOptions): Promise<ProjectScan> {
  const mapDoc = opts.mapDoc ?? ((d) => d)
  const scanned = (await collectDocs(source, config)).map(mapDoc)
  const { docs, diagnostics: crossDiagnostics } = crossValidate(scanned)
  const linked = linkReviews(await collectReviews(source, config), docs)
  const { layout, diagnostics: layoutDiagnostics } = await readLayoutFrom(source, config.paths.layout)
  const architectureRevision = await fileRevision(source, config.paths.architecture)
  const dirExists = opts.dirExists ?? (async (dir: string) => (await source.list(dir).catch(() => [])).length > 0)
  const status = await readStatus(source, config, opts, architectureRevision, dirExists)
  return {
    docs,
    crossDiagnostics,
    reviews: linked.reviews,
    reviewDiagnostics: linked.diagnostics,
    layout,
    layoutDiagnostics,
    architectureRevision,
    status,
  }
}

async function readStatus(
  source: DocSource,
  config: NoditConfig,
  { exists, configInvalid }: ScanOptions,
  architectureRevision: string,
  dirExists: (dir: string) => Promise<boolean>,
): Promise<ProjectStatus> {
  const components: Record<string, ComponentState> = { config: configInvalid ? 'invalid' : exists ? 'ok' : 'missing' }
  for (const kind of CARD_KINDS) components[kind] = (await dirExists(config.paths[kind])) ? 'ok' : 'missing'
  components.architecture = architectureRevision === 'absent' ? 'missing' : 'ok'
  // installed = recorded by init and still present; shared files need exactly one complete block,
  // the same rule init uses to decide conflicts
  for (const file of AI_PATHS) {
    const key = file.endsWith('.md') && !file.includes('/') ? `${file}#nodit` : file
    const buf = config.managed[key] ? await source.read(file).catch(() => null) : null
    const text = buf ? fromUtf8(buf) : null
    const intact = text !== null && (key === file || typeof findBlock(text) === 'object')
    components[key] = intact ? 'ok' : text === null ? 'missing' : 'invalid'
  }
  return { initialized: exists && !configInvalid, components }
}
