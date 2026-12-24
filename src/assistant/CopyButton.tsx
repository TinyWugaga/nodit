import { Check, Copy } from 'lucide-react'
import { useEffect, useState } from 'react'

export function CopyButton({ text, label, primary }: { text: string; label: string; primary?: boolean }) {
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
