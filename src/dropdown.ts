import type { CardKind } from './types'

export interface DropdownOption<V extends string = string> {
  value: V
  label: string
  code?: string
  kind?: CardKind
  group?: string
  hint?: string
  disabled?: boolean
}

export interface DropdownGroup<V extends string = string> {
  group?: string
  items: DropdownOption<V>[]
}

/** every whitespace-separated token must appear in code or label */
export function filterOptions<V extends string>(options: DropdownOption<V>[], query: string): DropdownOption<V>[] {
  const tokens = query.trim().toLowerCase().split(/\s+/).filter(Boolean)
  if (!tokens.length) return options
  return options.filter((o) => {
    const hay = `${o.code ?? ''} ${o.label}`.toLowerCase()
    return tokens.every((t) => hay.includes(t))
  })
}

/** groups in order of first appearance; flattening the result gives the visual (and keyboard) order */
export function groupOptions<V extends string>(options: DropdownOption<V>[]): DropdownGroup<V>[] {
  const groups: DropdownGroup<V>[] = []
  for (const o of options) {
    const g = groups.find((x) => x.group === o.group)
    if (g) g.items.push(o)
    else groups.push({ group: o.group, items: [o] })
  }
  return groups
}

/** next enabled index from `current`, clamped at the ends; -1 when nothing is selectable */
export function moveActive(items: { disabled?: boolean }[], current: number, delta: number): number {
  if (!items.some((o) => !o.disabled)) return -1
  if (Math.abs(delta) === Infinity) {
    const order = delta > 0 ? [...items.keys()].reverse() : [...items.keys()]
    return order.find((i) => !items[i].disabled) ?? -1
  }
  const step = Math.sign(delta)
  let i = current < 0 ? (step > 0 ? -1 : items.length) : current
  for (let n = 0; n < Math.abs(delta); n++) {
    let j = i + step
    while (j >= 0 && j < items.length && items[j].disabled) j += step
    if (j < 0 || j >= items.length) break
    i = j
  }
  return i >= 0 && i < items.length && !items[i].disabled ? i : moveActive(items, -1, 1)
}
