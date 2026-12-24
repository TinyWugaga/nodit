import { createElement, type ComponentProps } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { describe, expect, it, vi } from 'vitest'
import type { ReviewJob } from '../core/protocol'
import { noteAiReviews } from '../src/reviews'

// the store connects to the server as soon as it is imported
vi.stubGlobal(
  'EventSource',
  class {
    addEventListener() {}
    close() {}
  },
)
vi.stubGlobal('fetch', () => new Promise(() => {}))
vi.stubGlobal('document', { querySelector: () => null })
const { ReviewRequestView } = await import('../src/components/ReviewRequest')

const noop = () => {}
const html = (props: Partial<ComponentProps<typeof ReviewRequestView>> = {}) =>
  renderToStaticMarkup(createElement(ReviewRequestView, { cardId: 'ADR-001', suggest: false, available: true, start: noop, cancel: noop, read: noop, ...props }))
const at = { id: 'j', target: 'ADR-001', startedAt: '2026-12-25T00:00:00.000Z' }
const succeeded: ReviewJob = { ...at, status: 'succeeded', docKey: 'k', path: 'docs/reviews/a.md', costUsd: 0.234, denied: 2, dropped: ['<b>status</b>'], unticked: 1 }

describe('the request button', () => {
  it('stands out only for an ADR without a review', () => {
    expect(html({ suggest: true })).toMatch(/還沒有評估.*btn--primary/)
    expect(html()).not.toMatch(/還沒有評估|btn--primary/)
  })
  it('says whose account it uses', () => expect(html()).toContain('使用本機 claude 帳號'))
  it('becomes a command to copy without the CLI, and claims nothing before the server knows', () => {
    const page = html({ available: false })
    expect(page).toContain('複製評估指令')
    expect(page).toContain('/nodit-review ADR-001')
    expect(page).not.toContain('請 AI 評估')
    expect(html({ available: null })).not.toMatch(/<button|找不到 claude/)
  })
  it('can be cancelled while running but not while writing', () => {
    expect(html({ job: { ...at, status: 'running' } })).toMatch(/正在評估.*取消/)
    const writing = html({ job: { ...at, status: 'writing' } })
    expect(writing).toContain('正在寫入')
    expect(writing).not.toMatch(/取消|再評估/)
  })
  it('reports what the server corrected, as plain text', () => {
    const page = html({ job: succeeded })
    for (const text of ['US$0.23', '2 次操作', '1 項 finding', '&lt;b&gt;status', '閱讀評估', '再評估一次']) expect(page).toContain(text)
  })
  it('shows why a run failed', () => {
    const page = html({ job: { ...at, status: 'failed', message: 'claude 執行失敗（exit 1）', detail: 'no credits', costUsd: 0.1 } })
    for (const text of ['claude 執行失敗（exit 1）', 'no credits', 'US$0.10', '再評估一次']) expect(page).toContain(text)
  })
})

describe('noteAiReviews', () => {
  it('marks a finished job once and keeps what was already opened', () => {
    const noted = noteAiReviews({}, 'p', [succeeded, { ...at, status: 'running' }])
    expect(noted).toEqual({ 'p:docs/reviews/a.md': 'new' })
    const opened = { 'p:docs/reviews/a.md': 'opened' as const }
    expect(noteAiReviews(opened, 'p', [succeeded])).toBe(opened)
  })
})
