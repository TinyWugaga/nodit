import { Check, Copy, X } from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { Frame } from '../components/Frame'
import { client, useProject } from '../store'
import { BotFace } from './BotFace'
import { BRAINSTORM_PROMPT, buildReport, flowCommand, moodOf, projectIntro, type Goal, type Item, type Mood, type Report, type Suggestion } from './report'
import './assistant.css'

type Topic = 'guide' | 'progress' | 'ideas'

const TOPICS: { id: Topic; label: string }[] = [
  { id: 'guide', label: '這是什麼專案' },
  { id: 'progress', label: '做到哪了' },
  { id: 'ideas', label: '接下來做什麼' },
]

/** local date as YYYY-MM-DD, the format `due` uses */
const today = () => new Date().toLocaleDateString('sv')

function CopyButton({ text, label, primary }: { text: string; label: string; primary?: boolean }) {
  const [state, setState] = useState<'idle' | 'copied' | 'failed'>('idle')
  useEffect(() => {
    if (state !== 'copied') return
    const t = setTimeout(() => setState('idle'), 1600)
    return () => clearTimeout(t)
  }, [state])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
      setState('copied')
    } catch {
      setState('failed')
    }
  }
  return (
    <>
      <button type="button" className={`btn bot-copy${primary ? ' btn--primary' : ''}`} disabled={!text} title={text || undefined} onClick={() => void copy()}>
        {state === 'copied' ? <Check size={14} /> : <Copy size={14} />}
        <span aria-live="polite">{state === 'copied' ? '已複製' : label}</span>
      </button>
      {state === 'failed' && text && (
        <p className="bot-cmd" role="status">
          瀏覽器不允許複製，請手動選取：
          <code className="mono">{text}</code>
        </p>
      )}
    </>
  )
}

type OpenCard = (id: string) => void

function Items({ title, items, open }: { title: string; items: Item[]; open: OpenCard }) {
  if (!items.length) return null
  return (
    <section>
      <h3>{title}</h3>
      <ul className="bot-items">
        {items.map((i) => (
          <li key={i.id}>
            <button type="button" className="bot-item" onClick={() => open(i.id)}>
              <span>{i.title}</span>
              <span className="mono muted">{i.id}</span>
              {i.note && <small>{i.note}</small>}
            </button>
          </li>
        ))}
      </ul>
    </section>
  )
}

function goalNote(g: Goal) {
  const due = g.finished ? '已達成。' : g.overdue ? `已超過期限 ${g.due}。` : g.due ? `預計 ${g.due} 完成。` : ''
  return `${g.note ?? ''}${due}`
}

function Guide({ report, open }: { report: Report; open: OpenCard }) {
  const { done, building, planned, unknown } = report.features
  return (
    <>
      <Items title="目標" items={report.goals.map((g) => ({ ...g, note: goalNote(g) }))} open={open} />
      <Items title="已經有的功能" items={done} open={open} />
      <Items title="確認要做的功能" items={building} open={open} />
      <Items title="還在構想的功能" items={planned} open={open} />
      <Items title="沒有標明狀態的功能" items={unknown} open={open} />
      {!report.goals.length && <p className="muted">還沒有寫下目標（Milestone 卡片）。</p>}
      {!done.length && !building.length && !planned.length && !unknown.length && <p className="muted">還沒有功能說明（Spec 卡片）。</p>}
    </>
  )
}

function Meter({ label, done, total, late }: { label: string; done: number; total: number; late?: boolean }) {
  return (
    <label className="bot-meter">
      <span>{label}</span>
      <span className="mono">
        {late && '已過期 · '}
        {done}/{total}
      </span>
      <progress value={done} max={total} />
    </label>
  )
}

function Progress({ report, open }: { report: Report; open: OpenCard }) {
  const { tasks } = report
  const goals = report.goals.filter((g) => g.total)
  return (
    <>
      {tasks.total > 0 && <Meter label="全部任務" done={tasks.done} total={tasks.total} />}
      <Items title="卡住了" items={tasks.blocked} open={open} />
      <Items title="正在做" items={tasks.doing} open={open} />
      <Items title="可以接著做" items={tasks.next} open={open} />
      {goals.length > 0 && (
        <section>
          <h3>各階段</h3>
          {goals.map((g) => (
            <Meter key={g.id} label={g.title} done={g.done} total={g.total} late={g.overdue} />
          ))}
        </section>
      )}
    </>
  )
}

function Suggestions({ title, list, open }: { title: string; list: Suggestion[]; open: OpenCard }) {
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
              {s.cards.slice(0, 3).map((id) => (
                <button key={id} type="button" className="bot-ref mono" onClick={() => open(id)}>
                  {id}
                </button>
              ))}
              {s.command && <CopyButton text={s.command} label="複製指令" />}
            </div>
          </li>
        ))}
      </ul>
    </section>
  )
}

function Ideas({ report, open, idea, setIdea }: { report: Report; open: OpenCard; idea: string; setIdea: (v: string) => void }) {
  return (
    <>
      <Suggestions title="建議調整" list={report.suggestions.filter((s) => s.group === 'adjust')} open={open} />
      <Suggestions title="建議新增" list={report.suggestions.filter((s) => s.group === 'add')} open={open} />
      <section>
        <h3>你有想法嗎？</h3>
        <label className="bot-idea">
          <span>用一句話寫下想新增或調整的功能，我會整理成 Claude Code 指令。</span>
          <textarea rows={2} value={idea} placeholder="例如：任務快到期時提醒我" onChange={(e) => setIdea(e.target.value)} />
        </label>
        <div className="bot-acts">
          <CopyButton text={flowCommand(idea)} label="複製指令" primary />
          <CopyButton text={BRAINSTORM_PROMPT} label="複製「請 AI 幫我想」" />
        </div>
        <p className="bot-hint muted">貼到 Claude Code 才會執行。/nodit 開頭的指令要先在專案完成 init。</p>
      </section>
    </>
  )
}

export function Assistant() {
  const { docs, reviews, projectName, loaded, projectId, failed, architecture, focusCard } = useProject(
    useShallow((s) => ({
      docs: s.docs,
      reviews: s.reviews,
      projectName: s.projectName,
      loaded: s.meta !== null,
      projectId: s.meta?.projectId,
      failed: Boolean(s.loadError || s.compromised),
      architecture: s.architecture,
      focusCard: s.focusCard,
    })),
  )
  const [isOpen, setOpen] = useState(false)
  const [topic, setTopic] = useState<Topic | null>(null)
  const [idea, setIdea] = useState('')
  const [intro, setIntro] = useState<string | null>(null)
  const dialog = useRef<HTMLDialogElement>(null)
  const launcher = useRef<HTMLButtonElement>(null)
  const report = useMemo(() => buildReport(docs, reviews, today()), [docs, reviews])

  useEffect(() => {
    if (!isOpen || !dialog.current) return
    dialog.current.show()
    // show() focuses the first control, which is the close button; start on the topics instead
    dialog.current.querySelector<HTMLElement>('.bot-topics button')?.focus()
  }, [isOpen])

  useEffect(() => {
    if (!isOpen || !projectId) return
    let live = true
    client.getArchitecture().then(
      (f) => live && setIntro(projectIntro(f.markdown)),
      () => live && setIntro(null),
    )
    return () => {
      live = false
    }
  }, [isOpen, projectId, architecture.revision])

  const close = () => {
    setOpen(false)
    // the launcher is hidden while the panel is open, so the browser cannot return focus to it
    requestAnimationFrame(() => launcher.current?.focus())
  }

  const openCard = (id: string) => {
    focusCard(id)
    if (window.matchMedia('(max-width: 1100px)').matches) setOpen(false)
  }

  const base: Mood = failed ? 'dizzy' : loaded ? moodOf(report) : 'scan'
  const settled = loaded && !failed
  const mood: Mood = settled && topic === 'ideas' ? 'idea' : settled && topic === 'guide' ? 'smile' : base
  const status = failed ? '我讀不到專案的最新內容，看到的可能是舊資料。' : loaded ? report.headline : '我正在讀專案的卡片…'

  let speech = topic === null ? `嗨，我是 Nodit 助手。${status}` : status
  if (settled && topic === 'guide') speech = intro ?? `「${projectName}」還沒有簡介。在 docs/ARCHITECTURE.md 開頭寫一段，我就能介紹它。`
  if (settled && topic === 'ideas')
    speech = report.suggestions.length ? `我從卡片裡整理出 ${report.suggestions.length} 個建議。` : '從卡片看來，目前沒有需要補或調整的地方。'

  return (
    <>
      <button ref={launcher} type="button" className="bot-launch" hidden={isOpen} aria-label={`開啟 Nodit 助手。${status}`} title="Nodit 助手" onClick={() => setOpen(true)}>
        <BotFace mood={base} size={72} />
      </button>
      {isOpen && (
        <dialog
          ref={dialog}
          className="bot-panel"
          aria-labelledby="bot-title"
          onKeyDown={(e) => {
            if (e.key !== 'Escape' || e.nativeEvent.isComposing) return
            e.stopPropagation()
            close()
          }}
        >
          <Frame />
          <header className="bot-panel__head">
            <BotFace mood={mood} size={88} />
            <div>
              <h2 id="bot-title" className="label-caps">
                Nodit 助手
              </h2>
              <p aria-live="polite">{speech}</p>
            </div>
            <button type="button" className="icon-btn" aria-label="關閉助手" onClick={close}>
              <X size={16} />
            </button>
          </header>
          <div className="bot-topics" role="group" aria-label="想知道什麼">
            {TOPICS.map((t) => (
              <button key={t.id} type="button" aria-pressed={topic === t.id} onClick={() => setTopic(t.id)}>
                {t.label}
              </button>
            ))}
          </div>
          {topic && loaded && (
            <div className="bot-panel__body" key={topic}>
              {topic === 'guide' && <Guide report={report} open={openCard} />}
              {topic === 'progress' && <Progress report={report} open={openCard} />}
              {topic === 'ideas' && <Ideas report={report} open={openCard} idea={idea} setIdea={setIdea} />}
            </div>
          )}
        </dialog>
      )}
    </>
  )
}
