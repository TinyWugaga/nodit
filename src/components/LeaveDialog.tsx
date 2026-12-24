import { ExternalLink } from 'lucide-react'
import { useLayoutEffect, useRef } from 'react'
import { useProject } from '../store'
import { Frame } from './Frame'

function Leave({ url, close }: { url: string; close: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null)
  useLayoutEffect(() => {
    const el = dialog.current!
    el.showModal()
    // closing before the element is removed lets the browser return focus to the link
    return () => el.close()
  }, [])
  return (
    <dialog
      ref={dialog}
      className="modal__panel leave"
      aria-labelledby="leave-title"
      aria-describedby="leave-url"
      onCancel={(e) => {
        e.preventDefault()
        close()
      }}
      // the shortcuts of the page behind must not react
      onKeyDown={(e) => e.stopPropagation()}
      onClick={(e) => {
        // the backdrop and the dialog's own padding both report the dialog as target
        const r = e.currentTarget.getBoundingClientRect()
        const inside = e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom
        if (e.target === e.currentTarget && !inside) close()
      }}
    >
      <Frame />
      <h2 id="leave-title" className="leave__title">
        要開啟外部網站 {new URL(url).host} 嗎？
      </h2>
      <p id="leave-url" className="leave__url mono">
        {url}
      </p>
      <p className="modal__text">內容可能由 AI 撰寫。網址裡若有看起來像專案資料的文字，請不要開啟。</p>
      <footer className="modal__foot">
        <span />
        <button type="button" className="btn" autoFocus onClick={close}>
          取消
        </button>
        <button
          type="button"
          className="btn btn--primary"
          onClick={() => {
            window.open(url, '_blank', 'noopener,noreferrer')
            close()
          }}
        >
          <ExternalLink size={14} />
          開啟網站
        </button>
      </footer>
    </dialog>
  )
}

/** Shows the whole address before a link in rendered markdown leaves Nodit. */
export function LeaveDialog() {
  const url = useProject((s) => s.leaving)
  const setLeaving = useProject((s) => s.setLeaving)
  return url ? <Leave key={url} url={url} close={() => setLeaving(null)} /> : null
}
