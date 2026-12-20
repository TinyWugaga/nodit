import { useState, type FormEvent } from 'react'
import { parseRepoParam, readToken, saveToken } from '../data/githubClient'

/** Landing page of the online build: pick a GitHub repo, optionally with a token for private repos. */
export function RepoPicker() {
  const [repo, setRepo] = useState('')
  const [ref, setRef] = useState('')
  const [token, setToken] = useState(readToken() ?? '')
  const [error, setError] = useState<string | null>(null)

  const submit = (e: FormEvent) => {
    e.preventDefault()
    const params = new URLSearchParams({ repo: repo.trim().replace(/^https?:\/\/github\.com\//, '').replace(/\/+$/, '') })
    if (ref.trim()) params.set('ref', ref.trim())
    if (!parseRepoParam(`?${params}`)) {
      setError('格式是 owner/name，例如 TinyWugaga/nodit')
      return
    }
    saveToken(token.trim() || null)
    location.search = `?${params}`
  }

  return (
    <main className="repo-picker">
      <form className="repo-picker__card" onSubmit={submit}>
        <h1>Nodit · GitHub</h1>
        <p className="muted">以唯讀方式開啟 GitHub repo 裡的 ADR、Milestone、Task 與 Spec。</p>
        <label className="field">
          <span className="label-caps">Repo</span>
          <input className="input mono" value={repo} placeholder="owner/name" autoFocus required onChange={(e) => setRepo(e.target.value)} />
        </label>
        <label className="field">
          <span className="label-caps">Branch / tag（選填）</span>
          <input className="input mono" value={ref} placeholder="預設 branch" onChange={(e) => setRef(e.target.value)} />
        </label>
        <label className="field">
          <span className="label-caps">Token（私有 repo 才需要）</span>
          <input className="input mono" type="password" value={token} autoComplete="off" placeholder="fine-grained PAT，只存在這個分頁" onChange={(e) => setToken(e.target.value)} />
        </label>
        {error && <p className="repo-picker__error">{error}</p>}
        <button type="submit" className="btn btn--primary">
          開啟
        </button>
      </form>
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
