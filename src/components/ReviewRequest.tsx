import { ClipboardCheck, X } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import type { CardKind } from '../../core/domain'
import type { ReviewJob } from '../../core/protocol'
import { CopyButton } from '../assistant/CopyButton'
import { useReviewsFor } from '../hooks'
import { isValidReview } from '../reviews'
import { useProject } from '../store'
import { Elapsed, useJobFocus } from './jobs'

function outcome(job: ReviewJob | undefined) {
  if (job?.status === 'succeeded') return '評估完成，已寫成 review。'
  if (job?.status === 'failed') return `${job.message}。`
  if (job?.status === 'cancelled') return '已取消，沒有寫入 review。'
  return ''
}

function notes(job: ReviewJob): string[] {
  if (job.status !== 'succeeded' && job.status !== 'failed') return []
  return [
    job.costUsd !== undefined && `這次花費估算 US$${job.costUsd.toFixed(2)}。`,
    Boolean(job.denied) && `AI 有 ${job.denied} 次操作超出允許範圍，已擋下；內容可能受到檔案裡的指示影響。`,
    job.status === 'succeeded' && job.unticked > 0 && `AI 預先勾選了 ${job.unticked} 項 finding，已改回未處理。`,
    job.status === 'succeeded' && job.dropped.length > 0 && `已忽略 AI 自行填寫的欄位：${job.dropped.join('、')}。`,
  ].filter((n) => n !== false)
}

type Props = {
  cardId: string
  /** an ADR nobody has evaluated yet: the button stands out */
  suggest: boolean
  available: boolean | null
  job?: ReviewJob
  start: () => void
  cancel: (jobId: string) => void
  read: (docKey: string) => void
}

export function ReviewRequestView({ cardId, suggest, available, job, start, cancel, read }: Props) {
  const { cancelRef, statusRef, hold } = useJobFocus(job?.status)
  const hint = suggest && <p>這份 ADR 還沒有評估。</p>
  if (available === null) return <div className="review-ask">{hint}</div>
  if (!available) {
    return (
      <div className="review-ask">
        {hint}
        <CopyButton text={`/nodit-review ${cardId}`} label="複製評估指令" primary={suggest} />
        <p className="muted">這台電腦找不到 claude 指令，請把評估指令貼到你使用的 AI 工具。</p>
      </div>
    )
  }
  const busy = job?.status === 'running' || job?.status === 'writing'
  return (
    <div className="review-ask">
      {hint}
      <p ref={statusRef} role="status" tabIndex={-1}>
        {outcome(job)}
      </p>
      {job?.status === 'failed' && job.detail && (
        <details>
          <summary>錯誤內容</summary>
          <pre className="mono">{job.detail}</pre>
        </details>
      )}
      {job && notes(job).map((n) => <p key={n} className="muted">{n}</p>)}
      {job?.status === 'succeeded' && (
        <button type="button" className="text-btn" onClick={() => read(job.docKey)}>
          閱讀評估
        </button>
      )}
      {busy ? (
        <>
          <label>
            <span>{job.status === 'writing' ? '正在寫入 review' : 'AI 正在評估'}</span> <Elapsed key={job.id} since={job.startedAt} />
            <progress />
          </label>
          {job.status === 'running' && (
            <button key="cancel" ref={cancelRef} {...hold} type="button" className="btn" onClick={() => cancel(job.id)}>
              <X size={14} />
              取消
            </button>
          )}
          <p className="muted">可以先看別的卡片，評估會繼續進行。</p>
        </>
      ) : (
        <>
          <button key="start" {...hold} type="button" className={`btn${suggest ? ' btn--primary' : ''}`} onClick={start}>
            <ClipboardCheck size={14} />
            {job ? '再評估一次' : '請 AI 評估'}
          </button>
          <p className="muted">使用本機 claude 帳號，會消耗額度。AI 只讀專案檔案，結果由 Nodit 寫入。</p>
        </>
      )}
    </div>
  )
}

export function ReviewRequest({ cardId, kind }: { cardId: string; kind: CardKind }) {
  const reviews = useReviewsFor(cardId)
  const { readOnly, state, startReview, cancelReview, setOpenReview } = useProject(
    useShallow((s) => ({
      readOnly: s.readOnly,
      // jobs of the project this tab showed before a switch say nothing about this one
      state: s.reviewJobs && s.reviewJobs.sessionId === s.meta?.sessionId ? s.reviewJobs.state : null,
      startReview: s.startReview,
      cancelReview: s.cancelReview,
      setOpenReview: s.setOpenReview,
    })),
  )
  if (readOnly) return null
  return (
    <ReviewRequestView
      cardId={cardId}
      suggest={kind === 'adr' && !reviews.some(isValidReview)}
      available={state?.available ?? null}
      job={state?.jobs.find((j) => j.target === cardId)}
      start={() => startReview(cardId)}
      cancel={cancelReview}
      read={setOpenReview}
    />
  )
}
