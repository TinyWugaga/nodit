import { createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it } from 'vitest'
import type { IdeasJob, IdeasState } from '../core/protocol'
import { Ideas } from '../src/assistant/Ideas'
import type { Report } from '../src/assistant/report'

const report: Report = {
  empty: false,
  headline: '',
  goals: [],
  features: { done: [], building: [], planned: [], unknown: [] },
  tasks: { done: 0, total: 0, doing: [], blocked: [], next: [] },
  suggestions: [{ id: 'verify', group: 'adjust', title: '驗收做完的功能', why: '還沒確認。', cards: ['SPEC-001'], command: '/nodit-verify SPEC-001' }],
}
const noop = () => {}
const html = (ai: IdeasState | null, readOnly = false) =>
  renderToStaticMarkup(createElement(Ideas, { report, open: noop, readOnly, ai, start: noop, cancel: noop, idea: '想法', setIdea: noop }))
const at = { id: 'j', startedAt: '2026-12-25T00:00:00.000Z' }
const local = (job: IdeasJob | null) => html({ available: true, job })
const done: IdeasJob = {
  ...at,
  status: 'done',
  costUsd: 0.234,
  denied: 2,
  ideas: [{ kind: 'add', title: '到期提醒', benefit: '[連結](https://evil.test) <img src=x>', effort: 'small', cards: ['T-003'], recommended: true }],
}

describe('online', () => {
  it.each([null, { available: true, job: done }])('offers nothing that needs an AI, whatever the state', (ai) => {
    const page = html(ai, true)
    expect(page).toContain('驗收做完的功能')
    expect(page).toContain('SPEC-001')
    expect(page).not.toMatch(/複製|AI|claude|\/nodit-|<textarea/i)
  })
})

describe('local', () => {
  it('says what a run uses before it starts', () => {
    const page = local(null)
    expect(page).toContain('請 AI 幫我想')
    expect(page).toContain('會消耗額度')
    expect(page).not.toContain('複製給 AI 的提問')
  })
  it('falls back to copying the question without the CLI', () => {
    const page = html({ available: false, job: null })
    expect(page).toContain('複製給 AI 的提問')
    expect(page).not.toContain('會消耗額度')
  })
  it.each([null, { available: null, job: null }])('does not claim the CLI is missing before the server knows', (ai) => {
    const page = html(ai)
    expect(page).toContain('正在確認')
    expect(page).not.toMatch(/找不到 claude|複製給 AI 的提問/)
  })
  it('can be cancelled while running', () => {
    const page = local({ ...at, status: 'running' })
    expect(page).toContain('<progress')
    expect(page).toContain('取消')
    expect(page).not.toContain('再想一次')
  })
  it('shows the ideas as plain text with their cost', () => {
    const page = local(done)
    for (const text of ['最推薦', '到期提醒', '工作量小', 'T-003', 'US$0.23', '2 次操作', '再想一次', '/nodit-flow 到期提醒']) expect(page).toContain(text)
    expect(page).not.toMatch(/<a |<img/)
  })
  it('shows why a run failed', () => {
    const page = local({ ...at, status: 'failed', message: 'claude 執行失敗（exit 1）', detail: 'Please run /login' })
    expect(page).toContain('claude 執行失敗（exit 1）')
    expect(page).toContain('Please run /login')
    expect(page).toContain('再想一次')
  })
})
