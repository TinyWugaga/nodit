import { ViewportPortal } from '@xyflow/react'
import { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { KindIcon } from '../components/KindIcon'
import { laneBoxes } from '../specLanes'
import { useProject } from '../store'

/** a frame behind each Spec and its tasks; it follows the cards, it is not a node itself */
export function SpecLanes() {
  const nodes = useProject((s) => s.nodes)
  const { docs, select } = useProject(useShallow((s) => ({ docs: s.docs, select: s.select })))
  const boxes = useMemo(() => laneBoxes(nodes), [nodes])
  const docKeyOf = (code: string) => docs.find((d) => d.card?.id === code)?.docKey

  return (
    <ViewportPortal>
      {boxes.map((b) => {
        const docKey = b.spec ? docKeyOf(b.spec) : undefined
        return (
          <section
            key={b.spec ?? '__none'}
            className={`lane${b.spec ? '' : ' lane--none'}`}
            style={{ transform: `translate(${b.x}px, ${b.y}px)`, width: b.w, height: b.h }}
            aria-label={b.spec ? `${b.spec} ${b.title}` : b.title}
          >
            <button type="button" className="lane__head label-caps nodrag nopan" disabled={!docKey} onClick={() => docKey && select(docKey)}>
              {b.spec && <KindIcon kind="spec" size={12} />}
              {b.spec && <span className="lane__code">{b.spec}</span>}
              <span className="lane__title">{b.title}</span>
            </button>
          </section>
        )
      })}
    </ViewportPortal>
  )
}
