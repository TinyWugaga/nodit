// @vitest-environment jsdom
import type { MouseEvent } from 'react'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// the store connects to the server as soon as it is imported
vi.stubGlobal(
  'EventSource',
  class {
    addEventListener() {}
    close() {}
  },
)
const { externalUrl, followLink } = await import('../src/links')
const { useProject } = await import('../src/store')

const BASE = 'http://127.0.0.1:4319/'

describe('externalUrl', () => {
  it.each([
    ['https://evil.test/?d=secret', 'https://evil.test/?d=secret'],
    ['//evil.test/a', 'http://evil.test/a'],
    ['HTTPS://evil.test', 'https://evil.test/'],
    ['http://localhost:4319/', 'http://localhost:4319/'],
  ])('%s leaves Nodit', (href, url) => expect(externalUrl(href, BASE)).toBe(url))
  it.each(['#sec-a', 'docs/a.md', '/x', 'mailto:a@b.test', 'http://', ''])('%s does not', (href) => expect(externalUrl(href, BASE)).toBeNull())
})

describe('followLink', () => {
  const card = vi.fn()
  const click = (html: string, init: { type?: string; button?: number } = {}, onLocal?: (a: Element, href: string) => void) => {
    document.body.innerHTML = html
    const e = { type: 'click', button: 0, ...init, target: document.querySelector('[data-t]')!, preventDefault: vi.fn() }
    followLink(e as unknown as MouseEvent<HTMLElement>, card, onLocal)
    return e.preventDefault.mock.calls.length > 0
  }
  const leaving = () => useProject.getState().leaving
  beforeEach(() => {
    card.mockClear()
    useProject.getState().setLeaving(null)
  })

  it.each([
    ['a link', '<a href="https://evil.test/a"><b data-t>x</b></a>', {}],
    ['a middle click', '<a href="https://evil.test/a" data-t>x</a>', { type: 'auxclick', button: 1 }],
    ['an image map', '<map><area href="https://evil.test/a" data-t></map>', {}],
    ['a link in an SVG', '<svg><a xlink:href="https://evil.test/a"><text data-t>x</text></a></svg>', {}],
  ])('asks before %s leaves, also where local links are handled', (_, html, init) => {
    const local = vi.fn()
    expect(click(html, init, local)).toBe(true)
    expect(leaving()).toBe('https://evil.test/a')
    expect(local).not.toHaveBeenCalled()
  })
  it('opens cards directly', () => {
    expect(click('<a href="#card/ADR-001" data-card="ADR-001" data-t>x</a>')).toBe(true)
    expect(card).toHaveBeenCalledWith('ADR-001')
    expect(leaving()).toBeNull()
  })
  it('leaves the context menu alone', () => {
    expect(click('<a href="https://evil.test" data-t>x</a>', { type: 'auxclick', button: 2 })).toBe(false)
  })
  it('hands local links over, or swallows them', () => {
    const local = vi.fn()
    expect(click('<a href="#a" data-t>x</a>', {}, local)).toBe(false)
    expect(local.mock.calls[0][1]).toBe('#a')
    expect(click('<a href="docs/a.md" data-t>x</a>')).toBe(true)
  })
})
