import type { XYPosition } from '@xyflow/react'
import { kindOfId, type LinkKind } from '../core/domain'
import type { CardKind, CardNode } from './types'

export const LANE = {
  x: 920,
  pad: 24,
  head: 36,
  gap: 72,
  colW: 360,
  cols: 3,
  rowGap: 32,
  cardH: 190,
}

/** the Spec a task belongs to: the first SPEC it implements */
export function laneOf(implementsIds: readonly string[]): string | undefined {
  return implementsIds.find((id) => kindOfId(id) === 'spec')
}

/**
 * Edges a task carries towards a document (implements, part of, relates) are drawn only on focus:
 * the lane already shows which Spec a task belongs to. Task-to-task `depends` stays visible.
 */
export function isContextual(kind: LinkKind, source: CardKind, target: CardKind) {
  return kind !== 'depends' && (source === 'task' || target === 'task')
}

const height = (n: CardNode) => n.measured?.height ?? LANE.cardH

export type LaneGroup = { spec: string | null; specNode?: CardNode; tasks: CardNode[] }

export function groupLanes(nodes: CardNode[]): LaneGroup[] {
  const lanes = new Map<string | null, LaneGroup>()
  const lane = (spec: string | null) => {
    let g = lanes.get(spec)
    if (!g) lanes.set(spec, (g = { spec, tasks: [] }))
    return g
  }
  for (const n of nodes) if (n.data.kind === 'spec') lane(n.data.code).specNode ??= n
  for (const n of nodes) if (n.data.kind === 'task') lane(n.data.spec ?? null).tasks.push(n)
  const byCode = (a: string | null, b: string | null) => (a === null ? 1 : b === null ? -1 : a.localeCompare(b))
  return [...lanes.values()].filter((g) => g.spec !== null || g.tasks.length).sort((a, b) => byCode(a.spec, b.spec))
}

export type LaneBox = { spec: string | null; title: string; x: number; y: number; w: number; h: number }

/** frame around a Spec card and its tasks, computed from where they currently sit */
export function laneBoxes(nodes: CardNode[]): LaneBox[] {
  const out: LaneBox[] = []
  for (const g of groupLanes(nodes)) {
    const members = g.specNode ? [g.specNode, ...g.tasks] : g.tasks
    if (!g.tasks.length) continue
    let x0 = Infinity
    let y0 = Infinity
    let x1 = -Infinity
    let y1 = -Infinity
    for (const n of members) {
      x0 = Math.min(x0, n.position.x)
      y0 = Math.min(y0, n.position.y)
      x1 = Math.max(x1, n.position.x + (n.measured?.width ?? 320))
      y1 = Math.max(y1, n.position.y + height(n))
    }
    out.push({
      spec: g.spec,
      title: g.specNode?.data.title ?? (g.spec ? '找不到這份 Spec' : '未歸屬 Spec'),
      x: x0 - LANE.pad,
      y: y0 - LANE.pad - LANE.head,
      w: x1 - x0 + LANE.pad * 2,
      h: y1 - y0 + LANE.pad * 2 + LANE.head,
    })
  }
  return out
}

/**
 * One horizontal lane per Spec: the Spec card first, then its tasks in a grid (dependencies first).
 * ADRs and milestones keep their own columns on the left.
 */
export function arrangeLanes(nodes: CardNode[]): Record<string, XYPosition> {
  const out: Record<string, XYPosition> = {}
  const column = (kind: CardKind, x: number) => {
    let y = 0
    for (const n of nodes.filter((m) => m.data.kind === kind).sort((a, b) => a.data.code.localeCompare(b.data.code))) {
      out[n.data.code] = { x, y }
      y += height(n) + LANE.rowGap
    }
  }
  column('adr', 0)
  column('milestone', 460)

  let y = LANE.head + LANE.pad
  for (const g of groupLanes(nodes)) {
    let laneBottom = y
    let tx = LANE.x
    if (g.specNode) {
      out[g.specNode.data.code] = { x: LANE.x, y }
      laneBottom = y + height(g.specNode)
      tx += LANE.colW
    }
    const tasks = orderTasks(g.tasks)
    for (let r = 0; r * LANE.cols < tasks.length; r++) {
      const row = tasks.slice(r * LANE.cols, (r + 1) * LANE.cols)
      const rowY = r === 0 ? y : laneBottom + LANE.rowGap
      row.forEach((n, i) => (out[n.data.code] = { x: tx + i * LANE.colW, y: rowY }))
      laneBottom = Math.max(laneBottom, rowY + Math.max(...row.map(height)))
    }
    y = laneBottom + LANE.pad * 2 + LANE.head + LANE.gap
  }
  return out
}

/** dependencies before dependants, otherwise by id */
function orderTasks(tasks: CardNode[]): CardNode[] {
  const byCode = new Map(tasks.map((t) => [t.data.code, t]))
  const sorted = [...tasks].sort((a, b) => a.data.code.localeCompare(b.data.code))
  const seen = new Set<string>()
  const out: CardNode[] = []
  const visit = (t: CardNode, stack: Set<string>) => {
    if (seen.has(t.data.code) || stack.has(t.data.code)) return
    stack.add(t.data.code)
    for (const d of t.data.kind === 'task' ? t.data.depends : []) {
      const dep = byCode.get(d)
      if (dep) visit(dep, stack)
    }
    seen.add(t.data.code)
    out.push(t)
  }
  for (const t of sorted) visit(t, new Set())
  return out
}

/** where a task with no saved position goes: below the lowest card of its lane */
export function slotInLane(nodes: CardNode[], spec: string | undefined): XYPosition | undefined {
  const members = nodes.filter((n) => (n.data.kind === 'task' && (n.data.spec ?? null) === (spec ?? null)) || (spec && n.data.code === spec))
  if (!members.length) return undefined
  const tasks = members.filter((n) => n.data.kind === 'task')
  const x = Math.min(...(tasks.length ? tasks : members).map((n) => n.position.x)) + (tasks.length ? 0 : LANE.colW)
  const bottom = Math.max(...members.map((n) => n.position.y + height(n)))
  return { x, y: bottom + LANE.rowGap }
}

type FocusSource = { hoverId: string | null; nodes: CardNode[] }

/** cards the user is looking at: the hovered card, otherwise the selected ones */
export function focusIds(s: FocusSource): string[] {
  if (s.hoverId) return [s.hoverId]
  return s.nodes.filter((n) => n.selected).map((n) => n.id)
}

export type EdgeLook = 'hidden' | 'focus' | 'faded' | 'normal'

export function edgeLook(
  focus: readonly string[],
  edge: { source: string; target: string; contextual?: boolean; selected?: boolean },
  showAll: boolean,
): EdgeLook {
  const touches = focus.includes(edge.source) || focus.includes(edge.target)
  if (edge.selected) return 'focus'
  if (edge.contextual && !showAll && !touches) return 'hidden'
  if (!focus.length) return 'normal'
  return touches ? 'focus' : 'faded'
}

export function lanesOverlap(boxes: LaneBox[]) {
  return boxes.some((a, i) => boxes.slice(i + 1).some((b) => a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.h && b.y < a.y + a.h))
}
