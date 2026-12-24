import type { MouseEvent } from 'react'
import { useProject } from './store'

const XLINK = 'http://www.w3.org/1999/xlink'

/** The absolute address when following `href` would leave Nodit, otherwise `null`. */
export function externalUrl(href: string, base = window.location.href): string | null {
  try {
    const url = new URL(href, base)
    return /^https?:$/.test(url.protocol) && url.origin !== new URL(base).origin ? url.href : null
  } catch {
    return null
  }
}

/**
 * The only way out of rendered markdown. An AI may have written it, and an address can carry what it
 * read, so leaving always goes through the confirmation (decision 0010). Bind it to both `onClick` and
 * `onAuxClick`: a middle click opens a link without a `click` event.
 *
 * `onLocal` gets links that stay inside Nodit; without it they do nothing.
 */
export function followLink(e: MouseEvent<HTMLElement>, onCard: (id: string) => void, onLocal?: (a: Element, href: string) => void) {
  if (e.type === 'auxclick' && e.button !== 1) return
  const a = (e.target as Element).closest('a, area')
  if (!a) return
  // links inside a mermaid SVG use xlink:href
  const href = a.getAttribute('href') ?? a.getAttributeNS(XLINK, 'href') ?? a.getAttribute('xlink:href') ?? ''
  const card = a.getAttribute('data-card')
  const external = card ? null : externalUrl(href)
  if (!card && !external && onLocal) return onLocal(a, href)
  e.preventDefault()
  if (card) onCard(card)
  else if (external) useProject.getState().setLeaving(external)
}
