import { Sparkles, X } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import type { Idea, IdeasJob, IdeasState } from '../../core/protocol'
import { CopyButton } from './CopyButton'
import { BRAINSTORM_PROMPT, flowCommand, type Report, type Suggestion } from './report'

export type OpenCard = (id: string) => void

const KIND = { add: '新增', adjust: '調整' }
const EFFORT = { small: '工作量小', medium: '工作量中', large: '工作量大' }

function CardRefs({ ids, open }: { ids: string[]; open: OpenCard }) {
  return ids.map((id) => (
    <button key={id} type="button" className="bot-ref mono" onClick={() => open(id)}>
      {id}
    </button>
  ))
}

function Suggestions({ title, list, open, readOnly }: { title: string; list: Suggestion[]; open: OpenCard; readOnly: boolean }) {
  if (!list.length) return null
  return (
    <section>
      <h3>{title}</h3>
      <ul className="bot-ideas">
        {list.map((s) => (
          <li key={s.id}>
            <b>{s.title}</b>
            <p>{s.why}</p>
            <div className="bot-acts">
              <CardRefs ids={s.cards.slice(0, 3)} open={open} />
              {s.command && !readOnly && <CopyButton text={s.command} label="複製指令" />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Elapsed({ since }: { since: string }) {
  const [now, setNow] = useState(Date.now)
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(t)
  }, [])
  const s = Math.max(0, Math.floor((now - Date.parse(since)) / 1000))
  return <span className="mono">{`${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`}</span>
}

/** The agent's words are untrusted: plain text only, never markdown or links. */
function AiIdea({ idea, open }: { idea: Idea; open: OpenCard }) {
  return (
    <li>
      <span className="bot-tags">
        {idea.recommended && <em>最推薦</em>}
        <span>{KIND[idea.kind]}</span>
        <span>{EFFORT[idea.effort]}</span>
      </span>
      <b>{idea.title}</b>
      <p>{idea.benefit}</p>
      <div className="bot-acts">
        <CardRefs ids={idea.cards} open={open} />
        <CopyButton text={flowCommand(`${idea.title}：${idea.benefit}`)} label="複製指令" />
      </div>
    </li>
  )
}

function outcome(job: IdeasJob | null) {
  if (job?.status === 'done') return `AI 想到 ${job.ideas.length} 個建議。`
  if (job?.status === 'failed') return `${job.message}。`
  if (job?.status === 'cancelled') return '已取消。'
  return ''
}

function AskAi({ ai, open, start, cancel }: { ai: IdeasState | null; open: OpenCard; start: () => void; cancel: () => void }) {
  const job = ai?.job ?? null
  const running = job?.status === 'running'
  const cancelRef = useRef<HTMLButtonElement>(null)
  const statusRef = useRef<HTMLParagraphElement>(null)
  /** the start or cancel button holds focus; React fires no blur when it removes the button */
  const held = useRef(false)
  const shown = useRef(job?.status)
  useEffect(() => {
    if (shown.current === job?.status) return
    shown.current = job?.status
    if (!held.current || document.activeElement !== document.body) return
    // never move focus onto the start button: a stray Space would spend quota on another run
    const next = running ? cancelRef.current : statusRef.current
    next?.focus()
  }, [job?.status, running])
  const hold = { onFocus: () => void (held.current = true), onBlur: () => void (held.current = false) }

  return (
    <section>
      <h3>請 AI 幫我想</h3>
      {!ai || ai.available === null ? (
        <p className="muted">正在確認這台電腦能不能執行 claude…</p>
      ) : ai.available ? (
        <>
          <p ref={statusRef} role="status" tabIndex={-1}>{outcome(job)}</p>
          {job?.status === 'failed' && job.detail && (
            <details className="bot-detail">
              <summary>錯誤內容</summary>
              <pre className="mono">{job.detail}</pre>
            </details>
          )}
          {job?.status === 'done' && (
            <>
              <ul className="bot-ideas">
                {job.ideas.map((i, n) => (
                  <AiIdea key={n} idea={i} open={open} />
                ))}
              </ul>
              <p className="bot-hint muted">
                {job.costUsd !== undefined && `這次花費估算 US$${job.costUsd.toFixed(2)}。`}
                {job.denied > 0 && `AI 有 ${job.denied} 次操作超出允許範圍，已擋下。`}
                建議由 AI 產生，採用前請先確認。
              </p>
            </>
          )}
          {running ? (
            <div className="bot-run">
              <label>
                <span>AI 正在讀專案</span> <Elapsed key={job.id} since={job.startedAt} />
                <progress />
              </label>
              <button key="cancel" ref={cancelRef} {...hold} type="button" className="btn bot-copy" onClick={cancel}>
                <X size={14} />
                取消
              </button>
            </div>
          ) : (
            <div className="bot-acts">
              <button key="start" {...hold} type="button" className="btn btn--primary bot-copy" onClick={start}>
                <Sparkles size={14} />
                {job ? '再想一次' : '請 AI 幫我想'}
              </button>
            </div>
          )}
          <p className="bot-hint muted">
            {running ? '可以先關掉這個面板，AI 會繼續想。' : '使用這台電腦的 claude 帳號，會消耗額度。AI 只讀專案檔案，不會修改。'}
          </p>
        </>
      ) : (
        <>
          <div className="bot-acts">
            <CopyButton text={BRAINSTORM_PROMPT} label="複製給 AI 的提問" />
          </div>
          <p className="bot-hint muted">這台電腦找不到 claude 指令，請把提問貼到你使用的 AI 工具。安裝後重新啟動 Nodit，就能在這裡直接執行。</p>
        </>
      )}
    </section>
  )
}

type IdeasProps = {
  report: Report
  open: OpenCard
  /** the online version: no AI and nothing to copy to one */
  readOnly: boolean
  ai: IdeasState | null
  start: () => void
  cancel: () => void
  idea: string
  setIdea: (v: string) => void
}

export function Ideas({ report, open, readOnly, ai, start, cancel, idea, setIdea }: IdeasProps) {
  return (
    <>
      <Suggestions title="建議調整" list={report.suggestions.filter((s) => s.group === 'adjust')} open={open} readOnly={readOnly} />
      <Suggestions title="建議新增" list={report.suggestions.filter((s) => s.group === 'add')} open={open} readOnly={readOnly} />
      {!readOnly && (
        <>
          <AskAi ai={ai} open={open} start={start} cancel={cancel} />
          <section>
            <h3>你有想法嗎？</h3>
            <label className="bot-idea">
              <span>用一句話寫下想新增或調整的功能，我會整理成 Claude Code 指令。</span>
              <textarea rows={2} value={idea} placeholder="例如：任務快到期時提醒我" onChange={(e) => setIdea(e.target.value)} />
            </label>
            <div className="bot-acts">
              <CopyButton text={flowCommand(idea)} label="複製指令" primary />
            </div>
            <p className="bot-hint muted">指令貼到 Claude Code 才會執行。/nodit 開頭的指令要先在專案完成 init。</p>
          </section>
        </>
      )}
    </>
  )
}
