import { describe, expect, it } from 'vitest'
import { arrangeLanes, edgeLook, groupLanes, isContextual, laneBoxes, laneOf, lanesOverlap, slotInLane } from '../src/specLanes'
import type { CardNode } from '../src/types'

function node(code: string, kind: 'adr' | 'milestone' | 'task' | 'spec', over: Record<string, unknown> = {}, position = { x: 0, y: 0 }): CardNode {
  return {
    id: `k:${code}`,
    type: 'card',
    position,
    measured: { width: 320, height: 160 },
    data: { kind, code, title: code, depends: [], ...over },
  } as unknown as CardNode
}

describe('Spec lanes', () => {
  it('puts a task in the lane of the first SPEC it implements', () => {
    expect(laneOf(['ADR-001', 'SPEC-002', 'SPEC-001'])).toBe('SPEC-002')
    expect(laneOf(['ADR-001'])).toBeUndefined()
  })

  it('draws task links on focus only, except task dependencies', () => {
    expect(isContextual('depends', 'task', 'task')).toBe(false)
    expect(isContextual('implements', 'task', 'spec')).toBe(true)
    expect(isContextual('part-of', 'task', 'milestone')).toBe(true)
    expect(isContextual('relates', 'adr', 'task')).toBe(true)
    expect(isContextual('implements', 'spec', 'adr')).toBe(false)
  })

  it('shows a contextual link once one of its cards is focused, and fades the rest', () => {
    const e = { source: 'a', target: 'b', contextual: true }
    expect(edgeLook([], e, false)).toBe('hidden')
    expect(edgeLook([], e, true)).toBe('normal')
    expect(edgeLook(['b'], e, false)).toBe('focus')
    expect(edgeLook(['c'], e, false)).toBe('hidden')
    expect(edgeLook(['c'], { ...e, contextual: false }, false)).toBe('faded')
    expect(edgeLook(['c'], { ...e, selected: true }, false)).toBe('focus')
  })

  it('groups specs with their tasks, tasks without a spec last', () => {
    const nodes = [
      node('SPEC-002', 'spec'),
      node('SPEC-001', 'spec'),
      node('T-001', 'task', { spec: 'SPEC-001' }),
      node('T-002', 'task'),
      node('T-003', 'task', { spec: 'SPEC-002' }),
    ]
    expect(groupLanes(nodes).map((g) => [g.spec, g.tasks.map((t) => t.data.code)])).toEqual([
      ['SPEC-001', ['T-001']],
      ['SPEC-002', ['T-003']],
      [null, ['T-002']],
    ])
  })

  it('arranges lanes that do not overlap, dependencies before dependants', () => {
    const nodes = [
      node('ADR-001', 'adr'),
      node('SPEC-001', 'spec'),
      node('SPEC-002', 'spec'),
      ...['T-001', 'T-002', 'T-003', 'T-004'].map((c) => node(c, 'task', { spec: 'SPEC-001', depends: c === 'T-001' ? ['T-004'] : [] })),
      node('T-005', 'task', { spec: 'SPEC-002' }),
      node('T-006', 'task'),
    ]
    const pos = arrangeLanes(nodes)
    const placed = nodes.map((n) => ({ ...n, position: pos[n.data.code] }))
    const boxes = laneBoxes(placed)
    expect(boxes.map((b) => b.spec)).toEqual(['SPEC-001', 'SPEC-002', null])
    expect(lanesOverlap(boxes)).toBe(false)
    expect(pos['T-004'].x).toBeLessThan(pos['T-001'].x)
    expect(pos['SPEC-001'].x).toBeLessThan(pos['T-004'].x)
  })

  it('flags lanes that overlap in an old layout', () => {
    const nodes = [node('T-001', 'task', { spec: 'SPEC-001' }, { x: 0, y: 0 }), node('T-002', 'task', { spec: 'SPEC-002' }, { x: 0, y: 100 })]
    expect(lanesOverlap(laneBoxes(nodes))).toBe(true)
  })

  it('places a new task below the lowest card of its lane', () => {
    const nodes = [node('SPEC-001', 'spec', {}, { x: 900, y: 0 }), node('T-001', 'task', { spec: 'SPEC-001' }, { x: 1260, y: 40 })]
    expect(slotInLane(nodes, 'SPEC-001')).toEqual({ x: 1260, y: 232 })
    expect(slotInLane(nodes, 'SPEC-009')).toBeUndefined()
  })
})
