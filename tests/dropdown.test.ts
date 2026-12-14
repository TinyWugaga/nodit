import { describe, expect, it } from 'vitest'
import { filterOptions, groupOptions, moveActive, type DropdownOption } from '../src/dropdown'

const opts: DropdownOption[] = [
  { value: 'a', code: 'ADR-001', label: '前端技術棧：React', group: 'ADR' },
  { value: 't2', code: 'T-002', label: '專案骨架', group: 'Tasks' },
  { value: 's1', code: 'SPEC-001', label: '資料模型與 theme token', group: 'Specs' },
  { value: 't3', code: 'T-003', label: 'Button 元件', group: 'Tasks' },
]

describe('filterOptions', () => {
  it('matches code or label, case-insensitive, all tokens required', () => {
    expect(filterOptions(opts, 'spec').map((o) => o.value)).toEqual(['s1'])
    expect(filterOptions(opts, 't-00').map((o) => o.value)).toEqual(['t2', 't3'])
    expect(filterOptions(opts, 'react adr').map((o) => o.value)).toEqual(['a'])
    expect(filterOptions(opts, 'react spec')).toEqual([])
    expect(filterOptions(opts, '  ')).toBe(opts)
  })
})

describe('groupOptions', () => {
  it('keeps first-appearance order and gathers non-adjacent items', () => {
    const g = groupOptions(opts)
    expect(g.map((x) => x.group)).toEqual(['ADR', 'Tasks', 'Specs'])
    expect(g[1].items.map((o) => o.value)).toEqual(['t2', 't3'])
  })
})

describe('moveActive', () => {
  const items = [{}, { disabled: true }, {}, {}, { disabled: true }]
  it('skips disabled items and clamps at the ends', () => {
    expect(moveActive(items, 0, 1)).toBe(2)
    expect(moveActive(items, 2, -1)).toBe(0)
    expect(moveActive(items, 3, 1)).toBe(3)
    expect(moveActive(items, 0, -1)).toBe(0)
  })
  it('starts from the matching end when nothing is active', () => {
    expect(moveActive(items, -1, 1)).toBe(0)
    expect(moveActive(items, -1, -1)).toBe(3)
  })
  it('jumps to the first and last enabled item', () => {
    expect(moveActive(items, 2, -Infinity)).toBe(0)
    expect(moveActive(items, 0, Infinity)).toBe(3)
  })
  it('is -1 when nothing is selectable', () => {
    expect(moveActive([{ disabled: true }], -1, 1)).toBe(-1)
    expect(moveActive([], 0, 1)).toBe(-1)
  })
})
