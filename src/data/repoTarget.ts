export type RepoTarget = { owner: string; repo: string; ref: string | null }

export type RecentRepo = RepoTarget & { openedAt: number }

type Storage = Pick<globalThis.Storage, 'getItem' | 'setItem'>

export const RECENT_REPOS_KEY = 'nodit:recent-repos'
const RECENT_LIMIT = 10

const OWNER = /^[A-Za-z0-9-]+$/
const NAME = /^[A-Za-z0-9._-]+$/

function target(owner: string, name: string, ref: string | null): RepoTarget | null {
  const repo = name.replace(/\.git$/, '')
  if (!OWNER.test(owner) || !NAME.test(repo) || repo === '.' || repo === '..') return null
  return { owner, repo, ref: ref?.trim() || null }
}

/**
 * What a person types or pastes: `owner/name`, `owner/name.git`, or a github.com URL. A
 * `/tree/<ref>` URL carries its ref unless the ref field says otherwise.
 */
export function parseRepoInput(input: string, ref = ''): RepoTarget | null {
  const text = input.trim().replace(/^(?:https?:\/\/)?(?:www\.)?github\.com\//i, '').replace(/[?#].*$/, '').replace(/\/+$/, '')
  const [owner = '', name = '', ...rest] = text.split('/')
  const urlRef = rest[0] === 'tree' && rest.length > 1 ? decodeURIComponent(rest.slice(1).join('/')) : null
  if (rest.length && !urlRef) return null
  return target(owner, name, ref.trim() || urlRef)
}

/** `?repo=owner/name&ref=branch`; null when absent or malformed. */
export function parseRepoParam(search: string): RepoTarget | null {
  const params = new URLSearchParams(search)
  const [owner = '', name = '', ...rest] = (params.get('repo') ?? '').trim().split('/')
  return rest.length ? null : target(owner, name, params.get('ref'))
}

export function repoSearch(t: RepoTarget): string {
  const params = new URLSearchParams({ repo: `${t.owner}/${t.repo}` })
  if (t.ref) params.set('ref', t.ref)
  return `?${params}`
}

export function repoLabel(t: RepoTarget): string {
  return `${t.owner}/${t.repo}${t.ref ? `@${t.ref}` : ''}`
}

/** GitHub names are case-insensitive; refs are not. */
export function sameRepo(a: RepoTarget, b: RepoTarget): boolean {
  return a.owner.toLowerCase() === b.owner.toLowerCase() && a.repo.toLowerCase() === b.repo.toLowerCase() && (a.ref ?? null) === (b.ref ?? null)
}

const defaultStorage = (): Storage | undefined => (typeof localStorage === 'undefined' ? undefined : localStorage)

/** Newest first. Malformed entries are dropped; never holds a token. */
export function readRecentRepos(storage = defaultStorage()): RecentRepo[] {
  try {
    const data: unknown = JSON.parse(storage?.getItem(RECENT_REPOS_KEY) ?? '[]')
    if (!Array.isArray(data)) return []
    return data.flatMap((e) => {
      if (!e || typeof e !== 'object' || typeof e.owner !== 'string' || typeof e.repo !== 'string' || typeof e.openedAt !== 'number') return []
      const t = target(e.owner, e.repo, typeof e.ref === 'string' ? e.ref : null)
      return t ? [{ ...t, openedAt: e.openedAt }] : []
    })
  } catch {
    return []
  }
}

/** Moves the repo (same owner/name and ref) to the top; keeps the last ten. */
export function recordRecentRepo(t: RepoTarget, now = Date.now(), storage = defaultStorage()): RecentRepo[] {
  const entry: RecentRepo = { owner: t.owner, repo: t.repo, ref: t.ref, openedAt: now }
  const list = [entry, ...readRecentRepos(storage).filter((r) => !sameRepo(r, t))].slice(0, RECENT_LIMIT)
  try {
    storage?.setItem(RECENT_REPOS_KEY, JSON.stringify(list))
  } catch {
    // a full or blocked storage only loses the history
  }
  return list
}
