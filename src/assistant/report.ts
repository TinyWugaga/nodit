import { Lexer, type Token } from 'marked'
import { PRIORITIES, type CardKind, type CardRecord } from '../../core/domain'
import type { ClientDoc, ClientReview } from '../../core/protocol'
import { countFindings, isValidReview } from '../reviews'
import { criteriaCount, worstAdrState } from '../specs'

export type Item = { id: string; title: string; note?: string }
export type Goal = Item & { done: number; total: number; finished: boolean; overdue: boolean; due?: string }

export type Suggestion = {
  id: string
  group: 'adjust' | 'add'
  title: string
  why: string
  cards: string[]
  /** Claude Code command that carries the suggestion out */
  command?: string
}

export type Report = {
  empty: boolean
  headline: string
  goals: Goal[]
  features: { done: Item[]; building: Item[]; planned: Item[]; unknown: Item[] }
  tasks: { done: number; total: number; doing: Item[]; blocked: Item[]; next: Item[] }
  suggestions: Suggestion[]
}

export type Mood = 'smile' | 'joy' | 'worried' | 'sleepy' | 'dizzy' | 'scan' | 'idea'

type Card = { card: CardRecord; doc: ClientDoc }

const NEXT_LIMIT = 3
/** `nodit init` writes this into a new ARCHITECTURE.md; it describes the file, not the project */
const TEMPLATE_INTRO = 'Nodit 的 Architecture 頁會渲染它'

function inlineText(tokens: Token[]): string {
  return tokens.map((t) => ('tokens' in t && t.tokens ? inlineText(t.tokens) : t.type === 'br' ? ' ' : 'text' in t ? String(t.text) : '')).join('')
}

/** First paragraph or first list item of a markdown fragment, without markup. */
export function firstText(markdown: string): string {
  for (const t of new Lexer({ gfm: true }).lex(markdown)) {
    if (t.type === 'paragraph') return inlineText(t.tokens ?? []).replace(/\s+/g, ' ').trim()
    if (t.type === 'list') return inlineText(t.items[0]?.tokens ?? []).replace(/\s+/g, ' ').trim()
  }
  return ''
}

export function sentences(text: string, count: number): string {
  return (text.match(/[^。！？]+[。！？]?/g) ?? []).slice(0, count).join('').trim()
}

/** What ARCHITECTURE.md says the project is, or `null` when nobody has written it yet. */
export function projectIntro(markdown: string | null): string | null {
  const text = markdown ? firstText(markdown) : ''
  return text && !text.includes(TEMPLATE_INTRO) ? sentences(text, 2) : null
}

const section = (doc: ClientDoc, name: string) => {
  const s = doc.sections[name]
  return s?.state === 'ok' ? s.text : ''
}

const byId = (a: Card, b: Card) => a.card.id.localeCompare(b.card.id, undefined, { numeric: true })
const priority = (c: Card) => PRIORITIES.indexOf(c.card.priority ?? 'medium')
const ids = (cards: Card[]) => cards.map((c) => c.card.id)
const named = (cards: Card[]) => `「${cards[0].card.title}」${cards.length > 1 ? `等 ${cards.length} 項` : ''}`

/** Reads saved files only, like the Tasks statistics: an unsaved draft changes nothing here. */
export function buildReport(docs: ClientDoc[], reviews: ClientReview[], today: string): Report {
  const cards = docs.flatMap((doc) => (doc.card ? [{ card: doc.card, doc }] : [])).sort(byId)
  const of = (kind: CardKind) => cards.filter((c) => c.card.type === kind)
  const [adrs, specs, milestones, tasks] = [of('adr'), of('spec'), of('milestone'), of('task')]
  /** a file without frontmatter gets a guessed status, which says nothing about the project */
  const guessed = (c: Card) => c.doc.inferred.includes('status')
  const is =
    (...statuses: string[]) =>
    (c: Card) =>
      !guessed(c) && statuses.includes(c.card.status)
  const implementing = (list: Card[], id: string) => list.filter((c) => c.card.links.implements.includes(id))

  const finished = new Set(ids(tasks.filter(is('done'))))
  const ready = (c: Card) => c.card.links.depends.every((d) => finished.has(d))
  const item = (c: Card, note = ''): Item => ({ id: c.card.id, title: c.card.title, note: note || undefined })

  const goals: Goal[] = milestones.map((m) => {
    const own = tasks.filter((t) => t.card.links.milestone === m.card.id)
    return {
      ...item(m, sentences(firstText(section(m.doc, 'Goal')), 1)),
      done: own.filter(is('done')).length,
      total: own.length,
      finished: m.card.status === 'done',
      overdue: m.card.status !== 'done' && Boolean(m.card.due) && m.card.due! < today,
      due: m.card.due,
    }
  })
  const goalsWhere = (test: (g: Goal) => boolean) => milestones.filter((_, i) => test(goals[i]))

  const feature = (c: Card) => item(c, sentences(firstText(section(c.doc, 'Scope')).replace(/^涵蓋：/, ''), 1))
  const blocked = tasks.filter(is('blocked'))
  const doing = tasks.filter(is('doing'))
  const next = tasks
    .filter((t) => is('todo')(t) && ready(t))
    .sort((a, b) => priority(b) - priority(a) || byId(a, b))
    .slice(0, NEXT_LIMIT)

  const suggestions: Suggestion[] = []
  const suggest = (group: Suggestion['group'], id: string, found: Card[], text: (first: string) => Pick<Suggestion, 'title' | 'why' | 'command'>) => {
    if (found.length) suggestions.push({ group, id, cards: ids(found), ...text(found[0].card.id) })
  }

  suggest('adjust', 'blocked', blocked, () => ({
    title: `處理卡住的任務：${named(blocked)}`,
    why: '先弄清楚卡在哪裡，或拆成更小的任務，讓後面的工作可以繼續。',
  }))

  const overdue = goalsWhere((g) => g.overdue)
  suggest('adjust', 'overdue', overdue, () => ({
    title: `重新安排過期的階段：${named(overdue)}`,
    why: '期限已經過了。可以延後期限，或把還沒做的任務移到下一個階段。',
  }))

  const early = doing.filter((t) => !ready(t))
  suggest('adjust', 'early', early, () => ({
    title: `確認前置工作：${named(early)}`,
    why: '任務已經開始，但它依賴的任務還沒完成。',
  }))

  const openReviews = reviews.filter((r) => isValidReview(r) && r.review!.status === 'open' && countFindings(r.body)?.open !== 0)
  const reviewed = cards.filter((c) => openReviews.some((r) => r.review!.targets.includes(c.card.id)))
  suggest('adjust', 'reviews', reviewed, () => ({
    title: `回應評估意見：${named(reviewed)}`,
    why: `有 ${openReviews.length} 份評估還沒處理完。`,
    command: '/nodit-review-resolve',
  }))

  const stale = specs.filter((s) => s.card.status !== 'outdated' && worstAdrState(s.doc.specAdrs ?? []) === 'stale')
  suggest('adjust', 'stale', stale, (first) => ({
    title: `更新功能規格：${named(stale)}`,
    why: '規格寫好之後，它依據的技術決策又改過，內容可能已經對不上。',
    command: `/nodit-spec 依最新的 ADR 檢查並更新 ${first}`,
  }))

  const built = specs.filter((s) => {
    const own = implementing(tasks, s.card.id)
    return s.card.status === 'approved' && own.length > 0 && own.every(is('done'))
  })
  const accepted = (s: Card) => {
    const c = criteriaCount(section(s.doc, 'Acceptance Criteria'))
    return Boolean(c && c.done === c.total)
  }
  const unverified = built.filter((s) => !accepted(s))
  suggest('adjust', 'verify', unverified, (first) => ({
    title: `驗收做完的功能：${named(unverified)}`,
    why: '任務都完成了，但驗收條件還沒全部確認。',
    command: `/nodit-verify ${first}`,
  }))
  const verified = built.filter(accepted)
  suggest('adjust', 'close-spec', verified, () => ({
    title: `更新功能狀態：${named(verified)}`,
    why: '任務和驗收都完成了，可以把狀態改成 Implemented。',
  }))

  const unknown = cards.filter(guessed)
  suggest('adjust', 'unknown-status', unknown, () => ({
    title: `補上文件狀態：${named(unknown)}`,
    why: '這些文件沒有標明狀態，我看不出它們完成了沒有。打開卡片，用 raw 編輯補上 frontmatter 就能追蹤。',
  }))

  const reached = goalsWhere((g) => !g.finished && g.total > 0 && g.done === g.total)
  suggest('adjust', 'close-goal', reached, () => ({
    title: `收尾這個階段：${named(reached)}`,
    why: '底下的任務都完成了。確認目標達成後，可以把狀態改成 Done。',
  }))

  if (cards.length && !milestones.length) {
    suggestions.push({
      group: 'add',
      id: 'first-goal',
      title: '寫下第一個階段目標',
      why: '有了目標和期限，才看得出專案離完成還有多遠。',
      cards: [],
      command: '/nodit-milestone 依目前的卡片建立第一個階段目標',
    })
  }

  const unplanned = specs.filter((s) => s.card.status === 'approved' && !implementing(tasks, s.card.id).length)
  suggest('add', 'plan', unplanned, (first) => ({
    title: `開始做已確認的功能：${named(unplanned)}`,
    why: '規格已經確認，還沒有拆成任務。',
    command: `/nodit-plan ${first}`,
  }))

  const drafts = specs.filter(is('draft'))
  suggest('add', 'draft', drafts, () => ({
    title: `確認草稿中的功能：${named(drafts)}`,
    why: '規格還是草稿，確認範圍和驗收條件後就能開始做。',
  }))

  const undecided = adrs.filter(is('proposed'))
  suggest('add', 'decide', undecided, (first) => ({
    title: `決定技術方向：${named(undecided)}`,
    why: '這個提案還沒有定案，先比較優缺點再決定要不要採用。',
    command: `/nodit-review ${first}`,
  }))

  const unbuilt = adrs.filter((a) => a.card.status === 'accepted' && !implementing([...specs, ...tasks, ...milestones], a.card.id).length)
  suggest('add', 'unbuilt', unbuilt, (first) => ({
    title: `把決策變成功能：${named(unbuilt)}`,
    why: '已經決定要做，但沒有功能或任務接著實作。如果早就做完了，補上關聯就好。',
    command: `/nodit-spec 依 ${first} 撰寫`,
  }))

  const idle = goalsWhere((g) => !g.finished && !g.total)
  suggest('add', 'empty-goal', idle, (first) => ({
    title: `替階段安排任務：${named(idle)}`,
    why: '目標已經寫好，底下還沒有任務。',
    command: `/nodit-task 替 ${first} 規劃任務`,
  }))

  return {
    empty: !cards.length,
    headline: headline(cards.length, tasks.length, tasks.filter(is('done')).length, doing.length, blocked.length),
    goals,
    features: {
      done: specs.filter(is('implemented')).map(feature),
      building: specs.filter(is('approved')).map(feature),
      planned: drafts.map(feature),
      unknown: specs.filter(guessed).map(feature),
    },
    tasks: {
      done: tasks.filter(is('done')).length,
      total: tasks.length,
      doing: doing.map((t) => item(t, t.card.assignee && `負責人：${t.card.assignee}`)),
      blocked: blocked.map((t) => item(t, t.card.assignee && `負責人：${t.card.assignee}`)),
      next: next.map((t) => item(t)),
    },
    suggestions,
  }
}

function headline(cards: number, total: number, done: number, doing: number, blocked: number): string {
  if (!cards) return '這個專案還沒有卡片，我暫時沒有東西可以報告。'
  if (!total) return '專案裡還沒有任務，所以還算不出進度。'
  if (done === total) return `${total} 個任務全部完成了！`
  const parts = [`${total} 個任務完成了 ${done} 個`]
  if (doing) parts.push(`${doing} 個正在進行`)
  if (blocked) parts.push(`${blocked} 個卡住了`)
  return `${parts.join('，')}。`
}

export function moodOf(report: Report): Mood {
  if (report.empty) return 'sleepy'
  if (report.tasks.blocked.length || report.goals.some((g) => g.overdue)) return 'worried'
  if (report.tasks.total && report.tasks.done === report.tasks.total) return 'joy'
  return 'smile'
}

/** Turns what the user typed into the command that starts the Nodit workflow. */
export function flowCommand(idea: string): string {
  const text = idea.replace(/\s+/g, ' ').trim()
  return text ? `/nodit-flow ${text}` : ''
}

export const BRAINSTORM_PROMPT =
  '請讀這個專案的 docs/ 與主要程式碼，用非工程師也看得懂的話，建議 3 個值得新增的功能和 3 個值得調整的既有功能。每項說明對使用者的好處、大概的工作量，並指出你最推薦的一項。先不要修改任何檔案。'
