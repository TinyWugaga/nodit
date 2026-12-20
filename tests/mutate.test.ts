import { describe, expect, it } from 'vitest'
import { utf8 } from '../core/bytes'
import {
  applyDocPatch,
  applyLinkChange,
  applyReviewStatus,
  checkRawText,
  duplicateId,
  newCardPath,
  parseResult,
  renderLayout,
  renderNewCard,
  slugify,
  validateNewCard,
  ValidationError,
  type NewCard,
} from '../core/mutate'
import { parseDoc } from '../core/parse'
import { parseReview } from '../core/review'

const ADR_PATH = 'docs/decisions/ADR-001-a.md'
const ADR = '---\nid: ADR-001\ntype: adr\ntitle: A\nstatus: accepted\n---\n\n## Context\n\nold context\n\n## Decision\n\nold decision\n\n## Notes\n\nkeep me\n'
const TASK_PATH = 'docs/tasks/T-001-a.md'
const TASK = '---\nid: T-001\ntype: task\ntitle: T\nstatus: todo\nrelates: [ADR-001]\n---\n\n## Description\n\nd\n'
const REVIEW_PATH = 'docs/reviews/2026-10-25-ADR-001-codex-abc123.md'
const REVIEW = '---\ntype: review\ntarget: [ADR-001]\nreviewer: codex\ndate: 2026-10-25\nverdict: changes\nstatus: open\n---\n\n## Summary\n\ns\n'

const adr = (text = ADR) => parseDoc(ADR_PATH, utf8(text), 'adr')
const task = (text = TASK) => parseDoc(TASK_PATH, utf8(text), 'task')
const review = (text = REVIEW) => parseReview(REVIEW_PATH, utf8(text))

function codes(fn: () => unknown): string[] {
  try {
    fn()
  } catch (err) {
    if (err instanceof ValidationError) return err.diagnostics.map((d) => d.code)
    throw err
  }
  throw new Error('expected a ValidationError')
}

describe('slugify', () => {
  it('keeps ascii words and falls back to card', () => {
    expect(slugify('Use React Flow!')).toBe('use-react-flow')
    expect(slugify('Café  au lait')).toBe('cafe-au-lait')
    expect(slugify('卡片節點元件')).toBe('card')
    expect(slugify('a'.repeat(60))).toHaveLength(48)
  })
})

describe('applyDocPatch', () => {
  it('replaces a managed section and keeps the rest byte for byte', () => {
    const next = applyDocPatch(adr(), ADR, { sections: { Decision: 'new decision' } })
    expect(next).toBe(ADR.replace('old decision', 'new decision'))
  })

  it('sets and clears fields; empty string removes the key', () => {
    const next = applyDocPatch(task(), TASK, { fields: { status: 'doing', priority: 'high', assignee: '' } })
    const parsed = task(next)
    expect(parsed.card?.status).toBe('doing')
    expect(next).toContain('priority: high')
    expect(next).not.toContain('assignee')
    expect(next).toContain('## Description\n\nd\n')
  })

  it('returns the same text when nothing changes', () => {
    expect(applyDocPatch(adr(), ADR, {})).toBe(ADR)
  })

  it('keeps CRLF line endings', () => {
    const crlf = ADR.replace(/\n/g, '\r\n')
    const next = applyDocPatch(adr(crlf), crlf, { sections: { Context: 'c2' }, fields: { title: 'B' } })
    expect(next.replace(/\r\n/g, '')).not.toContain('\n')
    expect(adr(next).card?.title).toBe('B')
  })

  it.each([
    [{ fields: { id: 'ADR-009' } }, 'field-unknown'],
    [{ fields: { title: '' } }, 'field-required'],
    [{ fields: { status: null } }, 'field-required'],
    [{ fields: { title: '   ' } }, 'title-missing'],
    [{ fields: { status: 'doing' } }, 'status-invalid'],
    [{ fields: { date: '2026/01/01' } }, 'date-format'],
    [{ fields: { title: 1 as unknown as string } }, 'field-type'],
    [{ sections: { Notes: 'x' } }, 'section-unknown'],
    [{ sections: { Consequences: 'x' } }, 'section-missing'],
  ])('refuses %j with %s', (patch, code) => {
    expect(codes(() => applyDocPatch(adr(), ADR, patch))).toEqual([code])
  })

  it('rejects an invalid priority on a task', () => {
    expect(codes(() => applyDocPatch(task(), TASK, { fields: { priority: 'urgent' } }))).toEqual(['priority-invalid'])
  })

  it('refuses a section that appears twice', () => {
    const dup = ADR + '\n## Decision\n\nagain\n'
    expect(codes(() => applyDocPatch(adr(dup), dup, { sections: { Decision: 'x' } }))).toEqual(['section-duplicate'])
  })

  it('collects every problem before refusing', () => {
    expect(codes(() => applyDocPatch(adr(), ADR, { fields: { status: 'x', date: 'y' }, sections: { Notes: 'z' } }))).toEqual([
      'status-invalid',
      'date-format',
      'section-unknown',
    ])
  })

  it('refuses a document that is not writable', () => {
    const legacy = '# A\n\nno frontmatter\n'
    const d = adr(legacy)
    expect(d.writable).toBe(false)
    expect(() => applyDocPatch(d, legacy, { fields: { title: 'B' } })).toThrow(ValidationError)
  })
})

describe('applyLinkChange', () => {
  it('adds and removes list links without duplicates', () => {
    const next = applyLinkChange(task(), TASK, {
      add: [
        { rel: 'depends', to: 'T-002' },
        { rel: 'relates', to: 'ADR-001' },
      ],
      remove: [{ rel: 'relates', to: 'ADR-001' }],
    })
    const links = task(next!).card!.links
    expect(links.depends).toEqual(['T-002'])
    expect(links.relates).toEqual(['ADR-001'])
  })

  it('replaces the single milestone and removes it only when it matches', () => {
    const withMs = applyLinkChange(task(), TASK, { add: [{ rel: 'part-of', to: 'MS-01' }] })!
    expect(task(withMs).card!.links.milestone).toBe('MS-01')
    const moved = applyLinkChange(task(withMs), withMs, { add: [{ rel: 'part-of', to: 'MS-02' }] })!
    expect(task(moved).card!.links.milestone).toBe('MS-02')
    expect(applyLinkChange(task(moved), moved, { remove: [{ rel: 'part-of', to: 'MS-01' }] })).toBeNull()
    const cleared = applyLinkChange(task(moved), moved, { remove: [{ rel: 'part-of', to: 'MS-02' }] })!
    expect(cleared).not.toContain('milestone')
  })

  it('drops the key when the last link goes', () => {
    const next = applyLinkChange(task(), TASK, { remove: [{ rel: 'relates', to: 'ADR-001' }] })!
    expect(next).not.toContain('relates')
  })

  it('returns null when nothing changes', () => {
    expect(applyLinkChange(task(), TASK, { add: [{ rel: 'relates', to: 'ADR-001' }] })).toBeNull()
    expect(applyLinkChange(task(), TASK, { remove: [{ rel: 'depends', to: 'T-404' }] })).toBeNull()
  })

  it('refuses unsupported relations and self links', () => {
    expect(
      codes(() =>
        applyLinkChange(adr(), ADR, {
          add: [
            { rel: 'depends', to: 'ADR-002' },
            { rel: 'relates', to: 'ADR-001' },
          ],
        }),
      ),
    ).toEqual(['link-unsupported', 'link-self'])
  })
})

describe('applyReviewStatus', () => {
  it('changes only the status value', () => {
    const out = applyReviewStatus(review(), REVIEW, 'addressed')!
    expect(out.text).toBe(REVIEW.replace('status: open', 'status: addressed'))
    expect(out.review.review?.status).toBe('addressed')
  })

  it('returns null for the current status', () => {
    expect(applyReviewStatus(review(), REVIEW, 'open')).toBeNull()
  })

  it('refuses an unknown status', () => {
    expect(codes(() => applyReviewStatus(review(), REVIEW, 'closed'))).toEqual(['status-invalid'])
  })
})

describe('checkRawText and duplicateId', () => {
  it('accepts a valid replacement', () => {
    const { parsed, errors } = checkRawText(adr(), ADR.replace('title: A', 'title: Z'))
    expect(errors).toEqual([])
    expect(parsed.card?.title).toBe('Z')
  })

  it('requires frontmatter', () => {
    expect(checkRawText(adr(), '# no frontmatter\n').errors.map((d) => d.code)).toContain('frontmatter-required')
  })

  it('reports parse errors', () => {
    expect(checkRawText(adr(), ADR.replace('status: accepted', 'status: nope')).errors.length).toBeGreaterThan(0)
  })

  it('names who holds the id', () => {
    expect(duplicateId(adr(), 'ADR-002', 'docs/decisions/ADR-002-b.md')).toMatchObject({
      level: 'error',
      code: 'id-duplicate',
      path: ADR_PATH,
      message: 'ID ADR-002 已被 docs/decisions/ADR-002-b.md 使用',
    })
  })
})

describe('new cards', () => {
  const input: NewCard = {
    type: 'task',
    title: 'Write tests',
    fields: { priority: 'high', assignee: '' },
    sections: { Description: 'cover mutate' },
    links: [
      { rel: 'part-of', to: 'MS-01' },
      { rel: 'depends', to: 'T-001' },
      { rel: 'depends', to: 'T-002' },
    ],
  }

  it('validates type, fields and links', () => {
    expect(() => validateNewCard(input)).not.toThrow()
    expect(codes(() => validateNewCard({ ...input, type: 'note' as never }))).toEqual(['type-invalid'])
    expect(codes(() => validateNewCard({ ...input, title: ' ' }))).toEqual(['title-missing'])
    expect(codes(() => validateNewCard({ type: 'adr', title: 'x', links: [{ rel: 'part-of', to: 'MS-01' }] }))).toEqual(['link-unsupported'])
  })

  it('picks the next id of the same kind', () => {
    expect(newCardPath(input, ['T-001', 'T-009', 'ADR-050', 'T-x'], 'docs/tasks')).toEqual({
      id: 'T-010',
      rel: 'docs/tasks/T-010-write-tests.md',
    })
    expect(newCardPath({ type: 'milestone', title: '里程碑' }, [], 'docs/milestones/')).toEqual({
      id: 'MS-01',
      rel: 'docs/milestones/MS-01-card.md',
    })
  })

  it('renders a card that parses back to the input', () => {
    const { id, rel } = newCardPath(input, ['T-001'], 'docs/tasks')
    const { text, doc } = renderNewCard(input, id, rel)
    expect(doc.path).toBe(rel)
    expect(doc.card).toMatchObject({ id: 'T-002', title: 'Write tests', status: 'todo' })
    expect(doc.card!.links).toMatchObject({ milestone: 'MS-01', depends: ['T-001', 'T-002'] })
    expect(text).toContain('priority: high')
    expect(text).not.toContain('assignee')
    expect(text).toContain('cover mutate')
    expect(doc.diagnostics.filter((d) => d.level === 'error')).toEqual([])
  })

  it('parseResult refuses text with errors', () => {
    expect(() => parseResult(ADR_PATH, 'adr', ADR.replace('status: accepted', 'status: nope'))).toThrow(ValidationError)
  })
})

describe('renderLayout', () => {
  it('rounds coordinates and drops non-finite points', () => {
    const out = renderLayout({
      'ADR-001': { x: 10.4, y: -2.6 },
      'T-001': { x: Number.NaN, y: 0 },
      'T-002': { x: 1, y: Infinity },
      'MS-01': null as never,
    })
    expect(out.data).toEqual({ 'ADR-001': { x: 10, y: -3 } })
    expect(out.text).toBe('{\n  "ADR-001": {\n    "x": 10,\n    "y": -3\n  }\n}\n')
  })
})
