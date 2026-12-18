import path from 'node:path'
import {
  CARD_KINDS,
  FIELD_SCHEMA,
  REVIEW_STATUSES,
  formatId,
  ID_RULES,
  idNumber,
  isStatus,
  LINK_FIELD,
  LINK_SCHEMA,
  MANAGED_SECTIONS,
  PRIORITIES,
  STATUSES,
  type CardKind,
  type LinkKind,
} from './domain'
import { EditError, renderDoc, setFields } from './edit'
import { splitDoc } from './frontmatter'
import { parseDoc, type ParsedDoc } from './parse'
import type { ClientReview, Diagnostic, FieldPatch } from './protocol'
import { parseReview } from './review'
import { readSections, replaceSection } from './sections'

export class ConflictError extends Error {
  constructor(public current: ParsedDoc | ClientReview | null) {
    super('文件已在磁碟上被修改')
  }
}

export class ValidationError extends Error {
  constructor(public diagnostics: Diagnostic[]) {
    super(diagnostics[0]?.message ?? '驗證失敗')
  }
}

export type LinkChange = { rel: LinkKind; to: string }

export type DocPatch = { fields?: FieldPatch; sections?: Record<string, string> }

export type NewCard = {
  type: CardKind
  title: string
  fields?: FieldPatch
  sections?: Record<string, string>
  links?: LinkChange[]
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

function invalid(doc: Pick<ParsedDoc, 'docKey' | 'path'> | null, code: string, message: string): Diagnostic {
  return { level: 'error', code, message, docKey: doc?.docKey, path: doc?.path }
}

function errorsOf(diagnostics: Diagnostic[]) {
  return diagnostics.filter((d) => d.level === 'error')
}

function validateFields(kind: CardKind, doc: ParsedDoc | null, patch: FieldPatch): Diagnostic[] {
  const schema = FIELD_SCHEMA[kind]
  const out: Diagnostic[] = []
  for (const [key, value] of Object.entries(patch)) {
    const type = schema[key]
    if (!type) out.push(invalid(doc, 'field-unknown', `不能透過欄位 API 修改 ${key}`))
    else if (value === null || value === '') {
      if (key === 'title' || key === 'status') out.push(invalid(doc, 'field-required', `${key} 不能是空的`))
    } else if (typeof value !== 'string') out.push(invalid(doc, 'field-type', `${key} 必須是字串`))
    else if (type === 'status' && !isStatus(kind, value)) out.push(invalid(doc, 'status-invalid', `status 不合法：${value}`))
    else if (type === 'priority' && !(PRIORITIES as readonly string[]).includes(value)) out.push(invalid(doc, 'priority-invalid', `priority 不合法：${value}`))
    else if (type === 'date' && !DATE.test(value)) out.push(invalid(doc, 'date-format', `${key} 應為 YYYY-MM-DD`))
    else if (key === 'title' && !value.trim()) out.push(invalid(doc, 'title-missing', 'title 不能是空白'))
  }
  return out
}

function normalizeFields(patch: FieldPatch): Record<string, string | null> {
  return Object.fromEntries(Object.entries(patch).map(([k, v]) => [k, v === '' ? null : v]))
}

export function slugify(title: string) {
  const ascii = title
    .normalize('NFKD')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return ascii || 'card'
}

/** Parse the text a mutation produced; any error-level diagnostic refuses the write. */
export function parseResult(relPath: string, kind: CardKind, text: string): ParsedDoc {
  const parsed = parseDoc(relPath, Buffer.from(text, 'utf8'), kind)
  const errors = errorsOf(parsed.diagnostics)
  if (errors.length) throw new ValidationError(errors)
  return parsed
}

/** Field and managed-section edits applied to the current text. Returns the new text (equal to `raw` when nothing changes). */
export function applyDocPatch(current: ParsedDoc, raw: string, patch: DocPatch): string {
  if (!current.writable) throw new ValidationError(errorsOf(current.diagnostics))

  const problems = validateFields(current.kind, current, patch.fields ?? {})
  const managed = MANAGED_SECTIONS[current.kind]
  for (const name of Object.keys(patch.sections ?? {})) {
    if (!managed.includes(name)) problems.push(invalid(current, 'section-unknown', `${name} 不是受管段落`))
    else if (current.sectionStates[name]?.state === 'duplicate') {
      problems.push(invalid(current, 'section-duplicate', `## ${name} 出現多次，請改用 raw 編輯`))
    } else if (current.sectionStates[name]?.state !== 'ok') {
      problems.push(invalid(current, 'section-missing', `找不到 ## ${name}，請改用 raw 編輯新增`))
    }
  }
  if (problems.length) throw new ValidationError(problems)

  let next = raw
  const eol = splitDoc(raw).eol
  for (const [name, text] of Object.entries(patch.sections ?? {})) {
    const split = splitDoc(next)
    const state = readSections(next, split.bodyStart, [name])[name]
    if (state.state === 'ok') next = replaceSection(next, state, text, eol)
  }
  try {
    if (patch.fields && Object.keys(patch.fields).length) next = setFields(next, normalizeFields(patch.fields))
  } catch (err) {
    if (err instanceof EditError) throw new ValidationError([invalid(current, 'edit-failed', err.message)])
    throw err
  }
  return next
}

/** A review's status change, splicing only that value. Returns null when the text stays the same. */
export function applyReviewStatus(current: ClientReview, raw: string, status: string): { text: string; review: ClientReview } | null {
  const bad = (code: string, message: string): Diagnostic => ({ level: 'error', code, message, path: current.path })
  if (!current.writable) throw new ValidationError(errorsOf(current.diagnostics))
  if (!(REVIEW_STATUSES as readonly string[]).includes(status)) {
    throw new ValidationError([bad('status-invalid', `status 必須是 ${REVIEW_STATUSES.join(' / ')}`)])
  }
  let next: string
  try {
    next = setFields(raw, { status })
  } catch (err) {
    if (err instanceof EditError) throw new ValidationError([bad('edit-failed', err.message)])
    throw err
  }
  if (next === raw) return null
  const review = parseReview(current.path, Buffer.from(next, 'utf8'))
  const errors = errorsOf(review.diagnostics)
  if (errors.length) throw new ValidationError(errors)
  return { text: next, review }
}

/**
 * Checks a whole-file replacement on its own. The id-duplicate check needs the other documents,
 * so the caller looks up `parsed.card.id` and adds `duplicateId` to `errors` before throwing.
 */
export function checkRawText(doc: Pick<ParsedDoc, 'path' | 'kind' | 'docKey'>, text: string): { parsed: ParsedDoc; errors: Diagnostic[] } {
  const parsed = parseDoc(doc.path, Buffer.from(text, 'utf8'), doc.kind)
  const errors = errorsOf(parsed.diagnostics)
  if (parsed.legacy) errors.push(invalid(doc, 'frontmatter-required', '存檔內容必須包含 frontmatter'))
  return { parsed, errors }
}

export function duplicateId(doc: Pick<ParsedDoc, 'path' | 'docKey'>, id: string, takenBy: string): Diagnostic {
  return invalid(doc, 'id-duplicate', `ID ${id} 已被 ${takenBy} 使用`)
}

/** Link edits applied to the current text. Returns null when no link field changes. */
export function applyLinkChange(current: ParsedDoc, raw: string, change: { add?: LinkChange[]; remove?: LinkChange[] }): string | null {
  if (!current.writable || !current.card) throw new ValidationError(errorsOf(current.diagnostics))
  const schema = LINK_SCHEMA[current.kind]
  const links = current.card.links
  const lists: Record<string, string[]> = {
    implements: [...links.implements],
    depends: [...links.depends],
    supersedes: [...links.supersedes],
    relates: [...links.relates],
  }
  let milestone = links.milestone ?? null
  const problems: Diagnostic[] = []
  for (const r of change.remove ?? []) {
    if (r.rel === 'part-of') {
      if (milestone === r.to) milestone = null
    } else if (lists[LINK_FIELD[r.rel]]) lists[LINK_FIELD[r.rel]] = lists[LINK_FIELD[r.rel]].filter((x) => x !== r.to)
  }
  for (const a of change.add ?? []) {
    const rule = schema[a.rel]
    if (!rule) {
      problems.push(invalid(current, 'link-unsupported', `${current.kind} 不能有 ${a.rel} 關聯`))
      continue
    }
    if (a.to === current.card.id) {
      problems.push(invalid(current, 'link-self', '不能連到自己'))
      continue
    }
    if (rule.single) milestone = a.to
    else if (!lists[LINK_FIELD[a.rel]].includes(a.to)) lists[LINK_FIELD[a.rel]].push(a.to)
  }
  if (problems.length) throw new ValidationError(problems)

  const fields: Record<string, string | string[] | null> = {}
  for (const rel of Object.keys(schema) as LinkKind[]) {
    const field = LINK_FIELD[rel]
    if (rel === 'part-of') {
      if ((links.milestone ?? null) !== milestone) fields[field] = milestone
      continue
    }
    const before = (links as unknown as Record<string, string[]>)[field]
    const after = lists[field]
    if (before.join('\n') !== after.join('\n')) fields[field] = after.length ? after : null
  }
  if (!Object.keys(fields).length) return null
  return setFields(raw, fields)
}

/** Input checks that do not depend on which ids are taken. */
export function validateNewCard(input: NewCard) {
  const kind = input.type
  if (!CARD_KINDS.includes(kind)) throw new ValidationError([invalid(null, 'type-invalid', `type 不合法：${String(kind)}`)])
  const fields: FieldPatch = { title: input.title, status: STATUSES[kind][0], ...input.fields }
  const problems = validateFields(kind, null, fields)
  for (const l of input.links ?? []) {
    if (!LINK_SCHEMA[kind][l.rel]) problems.push(invalid(null, 'link-unsupported', `${kind} 不能有 ${l.rel} 關聯`))
  }
  if (problems.length) throw new ValidationError(problems)
}

/** Next id of the card's kind (max in `usedIds` + 1) and the file's relative path under `dir`. */
export function newCardPath(input: NewCard, usedIds: Iterable<string>, dir: string) {
  let max = 0
  for (const id of usedIds) {
    if (ID_RULES[input.type].pattern.test(id)) max = Math.max(max, idNumber(id) ?? 0)
  }
  const id = formatId(input.type, max + 1)
  return { id, rel: path.posix.join(dir, `${id}-${slugify(input.title)}.md`) }
}

/** Renders and validates a new card; call `validateNewCard` first. */
export function renderNewCard(input: NewCard, id: string, rel: string): { text: string; doc: ParsedDoc } {
  const kind = input.type
  const fields: FieldPatch = { title: input.title, status: STATUSES[kind][0], ...input.fields }
  const linkFields: Record<string, string | string[]> = {}
  for (const l of input.links ?? []) {
    const field = LINK_FIELD[l.rel]
    if (l.rel === 'part-of') linkFields[field] = l.to
    else linkFields[field] = [...((linkFields[field] as string[]) ?? []), l.to]
  }
  const clean = Object.fromEntries(Object.entries(normalizeFields(fields)).filter(([, v]) => v !== null)) as Record<string, string>
  const text = renderDoc({
    kind,
    fields: { id, type: kind, ...clean, ...linkFields },
    sections: input.sections,
  })
  return { text, doc: parseResult(rel, kind, text) }
}

/** Drops non-finite points and rounds coordinates; returns the file text as written. */
export function renderLayout(data: Record<string, { x: number; y: number }>) {
  const clean: Record<string, { x: number; y: number }> = {}
  for (const [id, p] of Object.entries(data)) {
    if (p && Number.isFinite(p.x) && Number.isFinite(p.y)) clean[id] = { x: Math.round(p.x), y: Math.round(p.y) }
  }
  return { text: JSON.stringify(clean, null, 2) + '\n', data: clean }
}
