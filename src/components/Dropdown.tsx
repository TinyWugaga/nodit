import { Check, ChevronDown, Search } from 'lucide-react'
import { useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type CSSProperties, type KeyboardEvent } from 'react'
import { createPortal } from 'react-dom'
import { filterOptions, groupOptions, moveActive, type DropdownOption } from '../dropdown'
import { KindIcon } from './KindIcon'

const MAX_H = 320
const GAP = 4
const MIN_W = 180

function OptionBody({ o }: { o: DropdownOption }) {
  return (
    <>
      {o.kind && <KindIcon kind={o.kind} size={14} />}
      {o.code && <span className="dd__code mono">{o.code}</span>}
      <span className="dd__label">{o.label}</span>
    </>
  )
}

export function Dropdown<V extends string>({
  value,
  options,
  onChange,
  placeholder = '選擇…',
  searchable = false,
  searchPlaceholder = '輸入以篩選…',
  emptyText = '沒有符合的項目',
  disabled,
  ariaLabel,
}: {
  value: V | ''
  options: DropdownOption<V>[]
  onChange: (v: V) => void
  placeholder?: string
  searchable?: boolean
  searchPlaceholder?: string
  emptyText?: string
  disabled?: boolean
  ariaLabel?: string
}) {
  const id = useId()
  const listId = `${id}-list`
  const optId = (i: number) => `${id}-opt-${i}`
  const triggerRef = useRef<HTMLButtonElement>(null)
  const popRef = useRef<HTMLDivElement>(null)
  const focusRef = useRef<HTMLInputElement & HTMLDivElement>(null)
  const [open, setOpen] = useState(false)
  const [query, setQuery] = useState('')
  const [active, setActive] = useState(-1)
  const [pos, setPos] = useState<CSSProperties>({})

  const groups = useMemo(() => groupOptions(filterOptions(options, query)), [options, query])
  const flat = useMemo(() => groups.flatMap((g) => g.items), [groups])
  const selected = options.find((o) => o.value === value)

  const place = () => {
    const r = triggerRef.current?.getBoundingClientRect()
    if (!r) return
    const below = window.innerHeight - r.bottom - GAP
    const up = below < Math.min(MAX_H, 200) && r.top > below
    setPos({
      left: r.left,
      width: Math.max(r.width, MIN_W),
      maxHeight: Math.min(MAX_H, (up ? r.top : below) - 8),
      ...(up ? { bottom: window.innerHeight - r.top + GAP } : { top: r.bottom + GAP }),
    })
  }

  const openWith = (q = '') => {
    if (disabled) return
    setQuery(q)
    const items = groupOptions(filterOptions(options, q)).flatMap((g) => g.items)
    const sel = items.findIndex((o) => o.value === value && !o.disabled)
    setActive(sel >= 0 ? sel : moveActive(items, -1, 1))
    place()
    setOpen(true)
  }

  const close = (refocus = true) => {
    setOpen(false)
    if (refocus) triggerRef.current?.focus()
  }

  const pick = (o: DropdownOption<V> | undefined) => {
    if (!o || o.disabled) return
    if (o.value !== value) onChange(o.value)
    close()
  }

  useLayoutEffect(() => {
    if (open) focusRef.current?.focus()
  }, [open])

  useEffect(() => {
    if (!open) return
    const onDown = (e: PointerEvent) => {
      const t = e.target as Node
      if (!popRef.current?.contains(t) && !triggerRef.current?.contains(t)) close(false)
    }
    const onScroll = (e: Event) => {
      if (!popRef.current?.contains(e.target as Node)) place()
    }
    document.addEventListener('pointerdown', onDown, true)
    window.addEventListener('scroll', onScroll, true)
    window.addEventListener('resize', place)
    return () => {
      document.removeEventListener('pointerdown', onDown, true)
      window.removeEventListener('scroll', onScroll, true)
      window.removeEventListener('resize', place)
    }
  }, [open])

  useEffect(() => {
    if (open && active >= 0) document.getElementById(optId(active))?.scrollIntoView({ block: 'nearest' })
  }, [open, active])

  const onQuery = (q: string) => {
    setQuery(q)
    setActive(moveActive(groupOptions(filterOptions(options, q)).flatMap((g) => g.items), -1, 1))
  }

  const onPopKey = (e: KeyboardEvent) => {
    if (e.key !== 'Tab') e.stopPropagation()
    const page = Math.max(1, Math.floor(MAX_H / 36))
    const move: Record<string, number> = { ArrowDown: 1, ArrowUp: -1, PageDown: page, PageUp: -page }
    if (!searchable) Object.assign(move, { Home: -Infinity, End: Infinity })
    if (e.key in move) {
      e.preventDefault()
      setActive((i) => moveActive(flat, i, move[e.key]))
    } else if (e.key === 'Enter') {
      e.preventDefault()
      pick(flat[active])
    } else if (e.key === 'Escape') {
      e.preventDefault()
      close()
    } else if (e.key === 'Tab') {
      close()
    }
  }

  const onTriggerKey = (e: KeyboardEvent) => {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault()
      e.stopPropagation()
      openWith()
    } else if (searchable && e.key.length === 1 && e.key !== ' ' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      e.preventDefault()
      e.stopPropagation()
      openWith(e.key)
    }
  }

  const activeId = open && active >= 0 ? optId(active) : undefined
  let index = 0

  return (
    <>
      <button
        ref={triggerRef}
        type="button"
        className={`input dd__trigger${selected?.kind ? ` dd--${selected.kind}` : ''}`}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        aria-label={ariaLabel}
        disabled={disabled}
        onClick={() => (open ? close() : openWith())}
        onKeyDown={onTriggerKey}
      >
        <span className="dd__value">{selected ? <OptionBody o={selected} /> : <span className="dd__placeholder">{placeholder}</span>}</span>
        <ChevronDown className="dd__chev" size={14} aria-hidden />
      </button>
      {open &&
        createPortal(
          <div ref={popRef} className="dd__pop" style={pos} onKeyDown={onPopKey}>
            {searchable && (
              <div className="dd__search">
                <Search size={13} aria-hidden />
                <input
                  ref={focusRef}
                  className="mono"
                  role="combobox"
                  aria-expanded
                  aria-controls={listId}
                  aria-autocomplete="list"
                  aria-activedescendant={activeId}
                  aria-label={ariaLabel ? `篩選${ariaLabel}` : '篩選'}
                  value={query}
                  placeholder={searchPlaceholder}
                  spellCheck={false}
                  onChange={(e) => onQuery(e.target.value)}
                />
              </div>
            )}
            <div
              ref={searchable ? undefined : focusRef}
              id={listId}
              className="dd__list"
              role="listbox"
              aria-label={ariaLabel}
              tabIndex={searchable ? undefined : -1}
              aria-activedescendant={searchable ? undefined : activeId}
            >
              {!flat.length && <p className="dd__empty">{emptyText}</p>}
              {groups.map((g) => {
                const headId = `${id}-g-${g.group}`
                const items = g.items.map((o) => {
                  const i = index++
                  return (
                    <div
                      key={o.value}
                      id={optId(i)}
                      role="option"
                      aria-selected={o.value === value}
                      aria-disabled={o.disabled || undefined}
                      className={`dd__opt${o.kind ? ` dd--${o.kind}` : ''}${i === active ? ' is-active' : ''}`}
                      onPointerMove={() => !o.disabled && i !== active && setActive(i)}
                      onPointerDown={(e) => e.preventDefault()}
                      onClick={() => pick(o)}
                    >
                      <OptionBody o={o} />
                      {o.hint && <span className="dd__hint mono">{o.hint}</span>}
                      <Check className="dd__check" size={13} aria-hidden />
                    </div>
                  )
                })
                return g.group ? (
                  <div key={g.group} role="group" aria-labelledby={headId} className="dd__group">
                    <div id={headId} className="dd__group-head" role="presentation">
                      <span className="label-caps">{g.group}</span>
                      <i />
                      <span className="mono">{String(g.items.length).padStart(2, '0')}</span>
                    </div>
                    {items}
                  </div>
                ) : (
                  items
                )
              })}
            </div>
          </div>,
          document.body,
        )}
    </>
  )
}
