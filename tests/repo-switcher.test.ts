// @vitest-environment jsdom
import { createElement } from 'react'
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { utf8 } from '../core/bytes'
import { GitHubProjectClient } from '../src/data/githubClient'
import { parseRepoInput, readRecentRepos, RECENT_REPOS_KEY, recordRecentRepo, repoSearch } from '../src/data/repoTarget'
import { fakeGitHub, OWNER, REPO } from './fixtures/fakeGitHub'

function memoryStorage() {
  const m = new Map<string, string>()
  return { getItem: (k: string) => m.get(k) ?? null, setItem: (k: string, v: string) => void m.set(k, v), m }
}

describe('parseRepoInput', () => {
  it('accepts owner/name and pasted GitHub URLs', () => {
    const nodit = { owner: 'TinyWugaga', repo: 'nodit', ref: null }
    for (const input of [
      'TinyWugaga/nodit',
      '  TinyWugaga/nodit/ ',
      'TinyWugaga/nodit.git',
      'https://github.com/TinyWugaga/nodit',
      'https://github.com/TinyWugaga/nodit.git',
      'http://www.github.com/TinyWugaga/nodit/',
      'github.com/TinyWugaga/nodit?tab=readme#top',
    ])
      expect(parseRepoInput(input), input).toEqual(nodit)
  })

  it('takes the ref from the field, else from a /tree/ URL', () => {
    expect(parseRepoInput('a/b', ' dev ')).toEqual({ owner: 'a', repo: 'b', ref: 'dev' })
    expect(parseRepoInput('https://github.com/a/b/tree/feat/x')).toEqual({ owner: 'a', repo: 'b', ref: 'feat/x' })
    expect(parseRepoInput('https://github.com/a/b/tree/feat/x', 'main')).toEqual({ owner: 'a', repo: 'b', ref: 'main' })
  })

  it('rejects what is not a repo', () => {
    for (const bad of ['', 'a', 'a/', '/b', 'a/b/c', 'https://github.com/a/b/blob/main/x.md', 'https://gitlab.com/a/b', '../x', 'a/..', 'a b/c'])
      expect(parseRepoInput(bad), bad).toBeNull()
  })

  it('round-trips through the URL the switcher navigates to', () => {
    expect(repoSearch({ owner: 'a', repo: 'b', ref: 'feat/x' })).toBe('?repo=a%2Fb&ref=feat%2Fx')
    expect(repoSearch({ owner: 'a', repo: 'b', ref: null })).toBe('?repo=a%2Fb')
  })
})

describe('recent repos', () => {
  it('keeps the newest first, one entry per repo and ref, ten at most', () => {
    const s = memoryStorage()
    recordRecentRepo({ owner: 'a', repo: 'one', ref: null }, 1, s)
    recordRecentRepo({ owner: 'a', repo: 'two', ref: null }, 2, s)
    recordRecentRepo({ owner: 'a', repo: 'one', ref: 'dev' }, 3, s)
    recordRecentRepo({ owner: 'A', repo: 'ONE', ref: null }, 4, s)
    expect(readRecentRepos(s)).toEqual([
      { owner: 'A', repo: 'ONE', ref: null, openedAt: 4 },
      { owner: 'a', repo: 'one', ref: 'dev', openedAt: 3 },
      { owner: 'a', repo: 'two', ref: null, openedAt: 2 },
    ])
    for (let i = 0; i < 12; i++) recordRecentRepo({ owner: 'a', repo: `r${i}`, ref: null }, 10 + i, s)
    const list = readRecentRepos(s)
    expect(list).toHaveLength(10)
    expect(list[0].repo).toBe('r11')
  })

  it('stores no token and drops what it cannot read', () => {
    const s = memoryStorage()
    recordRecentRepo({ owner: 'a', repo: 'b', ref: null, token: 'ghp_secret' } as never, 1, s)
    expect(s.m.get(RECENT_REPOS_KEY)).not.toContain('ghp_secret')
    s.setItem(RECENT_REPOS_KEY, JSON.stringify([{ owner: 'a', repo: 'b', ref: null, openedAt: 1 }, { owner: '../x', repo: 'b', openedAt: 2 }, 'x', null]))
    expect(readRecentRepos(s)).toEqual([{ owner: 'a', repo: 'b', ref: null, openedAt: 1 }])
    s.setItem(RECENT_REPOS_KEY, '{not json')
    expect(readRecentRepos(s)).toEqual([])
  })

  it('records a repo once it loads, not when loading fails', async () => {
    const s = memoryStorage()
    const gh = fakeGitHub(new Map([['docs/decisions/0001.md', { bytes: utf8('# x\n') }]]))
    await new GitHubProjectClient({ owner: OWNER, repo: REPO, ref: 'main' }, { fetch: gh.fetch, storage: s, now: () => 42 }).getProject()
    await expect(new GitHubProjectClient({ owner: OWNER, repo: 'missing', ref: null }, { fetch: gh.fetch, storage: s }).getProject()).rejects.toThrow()
    expect(readRecentRepos(s)).toEqual([{ owner: OWNER, repo: REPO, ref: 'main', openedAt: 42 }])
  })
})

describe('header switcher', () => {
  let root: Root | null = null
  const container = () => document.body

  beforeEach(() => {
    vi.resetModules()
    localStorage.clear()
    ;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true
    vi.stubGlobal('EventSource', class {
      static CLOSED = 2
      readyState = 1
      addEventListener() {}
      close() {}
    })
  })

  afterEach(() => {
    act(() => root?.unmount())
    root = null
    document.body.innerHTML = ''
    history.replaceState(null, '', '/')
    vi.unstubAllGlobals()
  })

  async function mount() {
    const [{ useProject }, { ProjectSwitcher }] = await Promise.all([import('../src/store'), import('../src/components/ProjectSwitcher')])
    root = createRoot(document.body.appendChild(document.createElement('div')))
    act(() => root!.render(createElement(ProjectSwitcher)))
    return useProject
  }

  it('online: opens a repo picker with the recent repos', async () => {
    history.replaceState(null, '', `/?repo=${OWNER}/${REPO}&ref=main`)
    recordRecentRepo({ owner: 'other', repo: 'project', ref: null }, Date.now() - 5 * 60_000)
    const gh = fakeGitHub(new Map([['docs/decisions/0001.md', { bytes: utf8('# x\n') }]]))
    vi.stubGlobal('fetch', gh.fetch)
    const useProject = await mount()
    await vi.waitFor(() => expect(useProject.getState().meta).not.toBeNull())
    expect(useProject.getState().readOnly).toBe(true)
    expect(useProject.getState().unsavedDrafts()).toBe(0)

    await act(async () => useProject.getState().setSwitcherOpen(true))
    expect(useProject.getState().switcherOpen).toBe(true)
    const dialog = container().querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('開啟 GitHub repo')
    expect(dialog.querySelector('input[placeholder^="owner/name"]')).not.toBeNull()
    expect(dialog.querySelector('input[type="password"]')).not.toBeNull()
    const rows = [...dialog.querySelectorAll('.switch-list button')].map((b) => ({ text: b.textContent, disabled: (b as HTMLButtonElement).disabled }))
    expect(rows).toEqual([
      { text: `${OWNER}/${REPO}@main目前開啟`, disabled: true },
      { text: 'other/project5 分鐘前', disabled: false },
    ])

    const input = dialog.querySelector<HTMLInputElement>('input[placeholder^="owner/name"]')!
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'not a repo')
      input.dispatchEvent(new Event('input', { bubbles: true }))
    })
    await act(async () => dialog.querySelector('form')!.requestSubmit())
    expect(dialog.querySelector('[role="alert"]')?.textContent).toContain('owner/name')
  })

  it('local: keeps the folder switcher', async () => {
    vi.stubGlobal('fetch', async () => new Response('{}', { status: 503 }))
    const useProject = await mount()
    expect(useProject.getState().readOnly).toBe(false)
    await act(async () => useProject.getState().setSwitcherOpen(true))
    expect(useProject.getState().switcherOpen).toBe(true)
    const dialog = container().querySelector('[role="dialog"]')!
    expect(dialog.getAttribute('aria-label')).toBe('開啟專案')
    expect(dialog.querySelector('input[placeholder="/Users/me/code/my-repo"]')).not.toBeNull()
    expect(dialog.textContent).toContain('Browse')
    expect(dialog.querySelector('input[type="password"]')).toBeNull()
  })
})
