import { randomBytes } from 'node:crypto'
import { mkdir, readFile, rename, rm, unlink, writeFile } from 'node:fs/promises'
import path from 'node:path'
import type { NoditConfig } from './projectConfig'
import { CARD_KINDS, kindOfId, type CardKind } from './domain'
import {
  applyDocPatch,
  applyLinkChange,
  applyReviewStatus,
  checkRawText,
  ConflictError,
  duplicateId,
  newCardPath,
  parseResult,
  renderLayout,
  renderNewCard,
  ValidationError,
  validateNewCard,
  type DocPatch,
  type LinkChange,
  type NewCard,
} from './mutate'
import type { Owner } from './owner'
import { parseDoc, revisionOf, sha1, type ParsedDoc } from './parse'
import type { ClientReview, Diagnostic } from './protocol'
import { parseReview } from './review'
import { scanDocs, TMP_MARK } from './scan'
import { resolveInScope, ScopeError } from './scope'

export { ConflictError, slugify, ValidationError, type DocPatch, type LinkChange, type NewCard } from './mutate'

const REVIEW_NAME_ATTEMPTS = 5

export type InitOps = {
  read: (rel: string) => Promise<Buffer | null>
  /** atomic replace of an existing (or missing) file */
  replace: (rel: string, text: string) => Promise<void>
  /** exclusive create; fails with EEXIST if the file appeared meanwhile */
  create: (rel: string, text: string) => Promise<void>
  mkdir: (rel: string) => Promise<void>
}

/**
 * Single write queue for one project. Every write re-reads the file, compares the base revision,
 * validates the result, writes a temp file in the same directory and renames it into place.
 */
export class Writer {
  private chain: Promise<unknown> = Promise.resolve()

  private getConfig: () => NoditConfig

  /**
   * `configProblems` returns the reasons the config must not be written against (an unreadable
   * or invalid nodit.config.json that was never accepted). Every queued write checks it, so the
   * server, offline CLI, init and import share one gate.
   */
  constructor(
    private root: string,
    config: NoditConfig | (() => NoditConfig),
    private owner: Owner,
    private configProblems: () => Diagnostic[] = () => [],
  ) {
    this.getConfig = typeof config === 'function' ? config : () => config
  }

  private get config() {
    return this.getConfig()
  }

  /**
   * Run a multi-file job (init) inside the same queue. Every path is checked against `allowed`.
   */
  exclusive<T>(allowed: string[], job: (ops: InitOps) => Promise<T>): Promise<T> {
    return this.enqueue(() => {
      const ops: InitOps = {
        read: async (rel) => {
          const abs = await resolveInScope(this.root, rel, allowed)
          try {
            return await readFile(abs)
          } catch (err) {
            if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null
            throw err
          }
        },
        replace: async (rel, text) => this.atomicWrite(await resolveInScope(this.root, rel, allowed), text),
        create: async (rel, text) => {
          const abs = await resolveInScope(this.root, rel, allowed)
          await mkdir(path.dirname(abs), { recursive: true })
          await resolveInScope(this.root, rel, allowed)
          this.owner.assertWritable()
          await writeFile(abs, text, { flag: 'wx' })
        },
        mkdir: async (rel) => {
          const abs = await resolveInScope(this.root, rel, allowed)
          this.owner.assertWritable()
          await mkdir(abs, { recursive: true })
        },
      }
      return job(ops)
    })
  }

  private enqueue<T>(job: () => Promise<T>): Promise<T> {
    const run = this.chain.then(() => {
      this.owner.assertWritable()
      const problems = this.configProblems()
      if (problems.length) throw new ValidationError(problems)
      return job()
    })
    this.chain = run.catch(() => {})
    return run
  }

  private cardDirs() {
    return CARD_KINDS.map((k) => this.config.paths[k])
  }

  private async atomicWrite(abs: string, text: string) {
    await mkdir(path.dirname(abs), { recursive: true })
    const tmp = path.join(path.dirname(abs), `${TMP_MARK}${path.basename(abs)}.${randomBytes(4).toString('hex')}`)
    await writeFile(tmp, text, { flag: 'wx' })
    try {
      this.owner.assertWritable()
      await rename(tmp, abs)
    } catch (err) {
      await rm(tmp, { force: true })
      throw err
    }
  }

  private async readCurrent(doc: Pick<ParsedDoc, 'path' | 'kind'>, baseRevision: string) {
    const abs = await resolveInScope(this.root, doc.path, this.cardDirs())
    let buf: Buffer
    try {
      buf = await readFile(abs)
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new ConflictError(null)
      throw err
    }
    const current = parseDoc(doc.path, buf, doc.kind)
    if (revisionOf(buf) !== baseRevision) throw new ConflictError(current)
    return { abs, buf, current, raw: buf.toString('utf8') }
  }

  /** ids used by every other card document currently on disk (includes files written by AI or humans) */
  private async idsInUse(excludePath: string) {
    const docs = await scanDocs(this.root, this.config)
    return new Map(docs.filter((d) => d.card && d.path !== excludePath).map((d) => [d.card!.id, d.path]))
  }

  private async finish(abs: string, pathRel: string, kind: CardKind, raw: string, next: string, current: ParsedDoc) {
    if (next === raw) return { doc: current, changed: false }
    const parsed = parseResult(pathRel, kind, next)
    await this.atomicWrite(abs, next)
    return { doc: parsed, changed: true }
  }

  updateDoc(doc: ParsedDoc, baseRevision: string, patch: DocPatch): Promise<{ doc: ParsedDoc; changed: boolean }> {
    return this.enqueue(async () => {
      const { abs, current, raw } = await this.readCurrent(doc, baseRevision)
      return this.finish(abs, doc.path, doc.kind, raw, applyDocPatch(current, raw, patch), current)
    })
  }

  /**
   * Change a review's status, splicing only that value. Guards Nodit's own concurrent writes and
   * external edits made before this write starts; an editor saving between read and rename can
   * still be overwritten.
   */
  updateReviewStatus(review: Pick<ClientReview, 'path'>, baseRevision: string, status: string): Promise<{ review: ClientReview; changed: boolean }> {
    return this.enqueue(async () => {
      const abs = await resolveInScope(this.root, review.path, [this.config.paths.review])
      let buf: Buffer
      try {
        buf = await readFile(abs)
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') throw new ConflictError(null)
        throw err
      }
      const current = parseReview(review.path, buf)
      if (revisionOf(buf) !== baseRevision) throw new ConflictError(current)
      const result = applyReviewStatus(current, buf.toString('utf8'), status)
      if (!result) return { review: current, changed: false }
      await this.atomicWrite(abs, result.text)
      return { review: result.review, changed: true }
    })
  }

  /**
   * Create a review file for one card. `text` is the whole file and must parse cleanly before
   * anything is written; the name never contains text from a request beyond a known card id.
   */
  createReview(target: string, reviewer: 'claude', date: string, text: string): Promise<ClientReview> {
    return this.enqueue(async () => {
      if (!kindOfId(target)) throw new ScopeError(`不是卡片 ID：${target}`)
      const buf = Buffer.from(text, 'utf8')
      for (let attempt = 1; ; attempt++) {
        const rel = `${this.config.paths.review}/${date}-${target}-${reviewer}-${randomBytes(3).toString('hex')}.md`
        const abs = await resolveInScope(this.root, rel, [this.config.paths.review])
        const review = parseReview(rel, buf)
        const errors = review.diagnostics.filter((d) => d.level === 'error')
        if (errors.length) throw new ValidationError(errors)
        await mkdir(path.dirname(abs), { recursive: true })
        await resolveInScope(this.root, rel, [this.config.paths.review])
        this.owner.assertWritable()
        try {
          await writeFile(abs, buf, { flag: 'wx' })
          return review
        } catch (err) {
          if ((err as NodeJS.ErrnoException).code !== 'EEXIST' || attempt === REVIEW_NAME_ATTEMPTS) throw err
        }
      }
    })
  }

  /** Replace the whole file. Refuses anything that would not parse cleanly or would duplicate an id. */
  writeRaw(doc: Pick<ParsedDoc, 'path' | 'kind' | 'docKey'>, baseRevision: string, text: string) {
    return this.enqueue(async () => {
      const { abs, current, raw } = await this.readCurrent(doc, baseRevision)
      const { parsed, errors } = checkRawText(doc, text)
      if (parsed.card) {
        const taken = (await this.idsInUse(doc.path)).get(parsed.card.id)
        if (taken) errors.push(duplicateId(doc, parsed.card.id, taken))
      }
      if (errors.length) throw new ValidationError(errors)
      return this.finish(abs, doc.path, doc.kind, raw, text, current)
    })
  }

  patchLinks(doc: ParsedDoc, baseRevision: string, change: { add?: LinkChange[]; remove?: LinkChange[] }) {
    return this.enqueue(async () => {
      const { abs, current, raw } = await this.readCurrent(doc, baseRevision)
      const next = applyLinkChange(current, raw, change)
      if (next === null) return { doc: current, changed: false }
      return this.finish(abs, doc.path, doc.kind, raw, next, current)
    })
  }

  deleteDoc(doc: Pick<ParsedDoc, 'path' | 'kind'>, baseRevision: string) {
    return this.enqueue(async () => {
      const { abs } = await this.readCurrent(doc, baseRevision)
      this.owner.assertWritable()
      await unlink(abs)
    })
  }

  /** Allocate the next id inside the queue (max on disk + 1, counting files that are not valid cards) and create the file exclusively. */
  createCard(input: NewCard): Promise<ParsedDoc> {
    return this.enqueue(async () => {
      validateNewCard(input)
      const used = (await scanDocs(this.root, this.config)).flatMap((d) => d.reservedIds ?? [])
      const { id, rel } = newCardPath(input, used, this.config.paths[input.type])
      const abs = await resolveInScope(this.root, rel, this.cardDirs())
      const { text, doc } = renderNewCard(input, id, rel)

      await mkdir(path.dirname(abs), { recursive: true })
      await resolveInScope(this.root, rel, this.cardDirs())
      this.owner.assertWritable()
      await writeFile(abs, text, { flag: 'wx' })
      return doc
    })
  }

  /** Layout file; `absent` as base means the file must not exist yet. */
  writeLayout(baseRevision: string, data: Record<string, { x: number; y: number }>) {
    return this.enqueue(async () => {
      const rel = this.config.paths.layout
      const abs = await resolveInScope(this.root, rel, [rel])
      let current = 'absent'
      try {
        current = sha1(await readFile(abs))
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code !== 'ENOENT') throw err
      }
      if (current !== baseRevision) throw new ConflictError(null)
      const layout = renderLayout(data)
      await this.atomicWrite(abs, layout.text)
      return { revision: sha1(Buffer.from(layout.text, 'utf8')), data: layout.data }
    })
  }
}
