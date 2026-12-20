import { useState, type FormEvent } from 'react'
import { readToken, saveToken } from '../data/githubClient'
import { parseRepoInput, repoSearch, type RepoTarget } from '../data/repoTarget'

/** Opening a repo is a full page load: the URL and the blob cache are the online build's whole state. */
export function openRepo(target: RepoTarget, token?: string | null) {
  if (token !== undefined) saveToken(token)
  location.search = repoSearch(target)
}

type RepoFormProps = {
  submitLabel: string
  autoFocus?: boolean
  /** return false to stay on this page, e.g. when the person keeps unsaved changes */
  confirm?: () => boolean
}

/** Repo, ref and token fields shared by the landing page and the header's switcher. */
export function RepoForm({ submitLabel, autoFocus, confirm }: RepoFormProps) {
  const [repo, setRepo] = useState('')
  const [ref, setRef] = useState('')
  const [token, setToken] = useState(readToken() ?? '')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const target = parseRepoInput(repo, ref)
    if (!target) {
      setError('格式是 owner/name 或 GitHub 網址，例如 TinyWugaga/nodit')
      return
    }
    if (confirm && !confirm()) return
    openRepo(target, token.trim() || null)
  }

  return (
    <form className="repo-form" onSubmit={submit}>
      <label className="field">
        <span className="label-caps">Repo</span>
        <input
          className="input mono"
          value={repo}
          placeholder="owner/name 或 https://github.com/…"
          spellCheck={false}
          autoFocus={autoFocus}
          required
          onChange={(e) => setRepo(e.target.value)}
        />
      </label>
      <label className="field">
        <span className="label-caps">Branch / tag（選填）</span>
        <input className="input mono" value={ref} placeholder="預設 branch" spellCheck={false} onChange={(e) => setRef(e.target.value)} />
      </label>
      <label className="field">
        <span className="label-caps">Token（私有 repo 才需要）</span>
        <input className="input mono" type="password" value={token} autoComplete="off" placeholder="fine-grained PAT，只存在這個分頁" onChange={(e) => setToken(e.target.value)} />
      </label>
      {error && (
        <p className="repo-picker__error" role="alert">
          {error}
        </p>
      )}
      <button type="submit" className="btn btn--primary">
        {submitLabel}
      </button>
    </form>
  )
}

/** Landing page of the online build: pick a GitHub repo, optionally with a token for private repos. */
export function RepoPicker() {
  return (
    <main className="repo-picker">
      <div className="repo-picker__card">
        <h1>Nodit · GitHub</h1>
        <p className="muted">以唯讀方式開啟 GitHub repo 裡的 ADR、Milestone、Task 與 Spec。</p>
        <RepoForm submitLabel="開啟" autoFocus />
      </div>
    </main>
  )
}

/** Inline form for a repo that needs a token (private) or ran out of anonymous quota. */
export function TokenForm() {
  const [token, setToken] = useState('')
  return (
    <form
      className="token-form"
      onSubmit={(e) => {
        e.preventDefault()
        if (!token.trim()) return
        saveToken(token.trim())
        location.reload()
      }}
    >
      <input className="input mono" type="password" value={token} autoComplete="off" placeholder="貼上 GitHub token" onChange={(e) => setToken(e.target.value)} />
      <button type="submit" className="btn btn--primary">
        使用 token
      </button>
    </form>
  )
}
