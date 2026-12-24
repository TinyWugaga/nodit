import { describe, expect, it } from 'vitest'
import type { CardRecord } from '../core/domain'
import type { ClientDoc, ClientReview } from '../core/protocol'
import { renderArchitecture } from '../core/templates'
import { buildReport, firstText, flowCommand, moodOf, projectIntro } from '../src/assistant/report'

const TODAY = '2026-12-25'

type Input = Partial<CardRecord> & Pick<CardRecord, 'id' | 'type' | 'status'>

function doc(card: Input, links: Partial<CardRecord['links']> = {}, sections: Record<string, string> = {}, extra: Partial<ClientDoc> = {}): ClientDoc {
  return {
    docKey: card.id,
    path: `${card.id}.md`,
    kind: card.type,
    revision: 'r',
    card: { title: `title ${card.id}`, ...card, links: { implements: [], depends: [], supersedes: [], relates: [], ...links } },
    sections: Object.fromEntries(Object.entries(sections).map(([k, text]) => [k, { state: 'ok', text }])),
    diagnostics: [],
    legacy: false,
    inferred: [],
    writable: true,
    ...extra,
  }
}

const task = (id: string, status: string, links: Partial<CardRecord['links']> = {}, card: Partial<CardRecord> = {}) =>
  doc({ id, type: 'task', status: status as never, ...card }, links)
const spec = (id: string, status: string, criteria = '', links: Partial<CardRecord['links']> = {}, extra: Partial<ClientDoc> = {}) =>
  doc({ id, type: 'spec', status: status as never }, links, { 'Acceptance Criteria': criteria }, extra)
const milestone = (id: string, status: string, due?: string) => doc({ id, type: 'milestone', status: status as never, due })

const review = (target: string, body: string, status = 'open'): ClientReview => ({
  docKey: `review-${target}`,
  path: 'r.md',
  revision: 'r',
  review: { targets: [target], verdict: 'changes', status, targetRev: {} },
  targets: [],
  body,
  diagnostics: [],
  writable: true,
})

const suggestion = (docs: ClientDoc[], id: string, reviews: ClientReview[] = []) => buildReport(docs, reviews, TODAY).suggestions.find((s) => s.id === id)

describe('project guide', () => {
  it('takes the opening of ARCHITECTURE.md as plain text', () => {
    expect(projectIntro('# Architecture\n\n**Nodit** 是[關聯圖](x)工具。給開發者用。第三句。\n')).toBe('Nodit 是關聯圖工具。給開發者用。')
  })
  it('does not present the init template or a missing file as an introduction', () => {
    expect(projectIntro(renderArchitecture())).toBeNull()
    expect(projectIntro(null)).toBeNull()
    expect(projectIntro('# Architecture\n')).toBeNull()
  })
  it('groups features by how far they are and leaves outdated ones out', () => {
    const r = buildReport([spec('SPEC-001', 'implemented'), spec('SPEC-002', 'approved'), spec('SPEC-003', 'draft'), spec('SPEC-004', 'outdated')], [], TODAY)
    expect([r.features.done, r.features.building, r.features.planned].map((l) => l.map((i) => i.id))).toEqual([['SPEC-001'], ['SPEC-002'], ['SPEC-003']])
  })
  it('describes a feature with the first sentence of its scope', () => {
    const r = buildReport([doc({ id: 'SPEC-001', type: 'spec', status: 'draft' }, {}, { Scope: '涵蓋：匯出 `JSON`。還有匯入。\n\n不涵蓋：同步。' })], [], TODAY)
    expect(r.features.planned[0].note).toBe('匯出 JSON。')
    expect(firstText('- 第一項\n- 第二項')).toBe('第一項')
  })
})

describe('progress', () => {
  it('says how many tasks are done, moving and stuck', () => {
    const r = buildReport([task('T-001', 'done'), task('T-002', 'doing'), task('T-003', 'blocked'), task('T-004', 'todo')], [], TODAY)
    expect(r.headline).toBe('4 個任務完成了 1 個，1 個正在進行，1 個卡住了。')
  })
  it('offers only tasks whose dependencies are done, most important first', () => {
    const docs = [
      task('T-001', 'done'),
      task('T-002', 'todo', { depends: ['T-001'] }, { priority: 'low' }),
      task('T-003', 'todo', { depends: ['T-002'] }, { priority: 'high' }),
      task('T-004', 'todo', { depends: ['T-404'] }),
      task('T-005', 'todo', {}, { priority: 'high' }),
      task('T-006', 'todo'),
    ]
    expect(buildReport(docs, [], TODAY).tasks.next.map((i) => i.id)).toEqual(['T-005', 'T-006', 'T-002'])
  })
  it('is overdue only after the due date and only while unfinished', () => {
    const r = buildReport([milestone('MS-01', 'active', '2026-12-24'), milestone('MS-02', 'active', TODAY), milestone('MS-03', 'done', '2026-01-01'), milestone('MS-04', 'active')], [], TODAY)
    expect(r.goals.map((g) => g.overdue)).toEqual([true, false, false, false])
  })
})

describe('suggestions', () => {
  it('asks to verify finished work until every criterion is checked, then to close it', () => {
    const done = task('T-001', 'done', { implements: ['SPEC-001'] })
    expect(suggestion([spec('SPEC-001', 'approved', '- [x] a\n- [ ] b'), done], 'verify')?.command).toBe('/nodit-verify SPEC-001')
    const closed = [spec('SPEC-001', 'approved', '- [x] a'), done]
    expect(suggestion(closed, 'verify')).toBeUndefined()
    expect(suggestion(closed, 'close-spec')?.cards).toEqual(['SPEC-001'])
  })
  it('suggests planning an approved feature only while it has no task', () => {
    expect(suggestion([spec('SPEC-001', 'approved')], 'plan')?.command).toBe('/nodit-plan SPEC-001')
    expect(suggestion([spec('SPEC-001', 'approved'), task('T-001', 'todo', { implements: ['SPEC-001'] })], 'plan')).toBeUndefined()
  })
  it('groups the cards of one kind of problem into one suggestion', () => {
    const s = suggestion([task('T-001', 'blocked'), task('T-002', 'blocked')], 'blocked')
    expect(s?.cards).toEqual(['T-001', 'T-002'])
    expect(s?.title).toBe('處理卡住的任務：「title T-001」等 2 項')
  })
  it('counts a review only while it is open and has unchecked findings', () => {
    const docs = [doc({ id: 'ADR-001', type: 'adr', status: 'accepted' })]
    expect(suggestion(docs, 'reviews', [review('ADR-001', '## Findings\n\n- [ ] a')])?.cards).toEqual(['ADR-001'])
    expect(suggestion(docs, 'reviews', [review('ADR-001', '## Findings\n\n- [x] a')])).toBeUndefined()
    expect(suggestion(docs, 'reviews', [review('ADR-001', '## Findings\n\n- [ ] a', 'dismissed')])).toBeUndefined()
  })
  it('reports specs whose ADR changed, except outdated ones', () => {
    const specAdrs = [{ id: 'ADR-001', state: 'stale' as const }]
    expect(suggestion([spec('SPEC-001', 'approved', '', {}, { specAdrs })], 'stale')?.cards).toEqual(['SPEC-001'])
    expect(suggestion([spec('SPEC-001', 'outdated', '', {}, { specAdrs })], 'stale')).toBeUndefined()
  })
  it('never presents a guessed status as fact', () => {
    const legacy = { legacy: true, inferred: ['id', 'title', 'status'] }
    const docs = [doc({ id: 'ADR-001', type: 'adr', status: 'proposed' }, {}, {}, legacy), spec('SPEC-001', 'draft', '', {}, legacy)]
    const r = buildReport(docs, [], TODAY)
    expect(r.suggestions.map((s) => s.id)).toEqual(['unknown-status', 'first-goal'])
    expect(r.suggestions[0].cards).toEqual(['ADR-001', 'SPEC-001'])
    expect(r.features.planned).toEqual([])
    expect(r.features.unknown.map((i) => i.id)).toEqual(['SPEC-001'])
  })
  it('stays quiet about an empty project', () => {
    expect(buildReport([], [], TODAY).suggestions).toEqual([])
  })
})

describe('mood', () => {
  const mood = (...docs: ClientDoc[]) => moodOf(buildReport(docs, [], TODAY))
  it('follows the state of the project', () => {
    expect(mood()).toBe('sleepy')
    expect(mood(task('T-001', 'todo'))).toBe('smile')
    expect(mood(task('T-001', 'done'))).toBe('joy')
    expect(mood(task('T-001', 'done'), task('T-002', 'blocked'))).toBe('worried')
    expect(mood(task('T-001', 'done'), milestone('MS-01', 'active', '2026-12-01'))).toBe('worried')
  })
})

describe('flowCommand', () => {
  it('keeps the idea on one line and is empty without one', () => {
    expect(flowCommand('  到期\n提醒 ')).toBe('/nodit-flow 到期 提醒')
    expect(flowCommand(' \n')).toBe('')
  })
})
