import { useEffect, useRef, useState } from 'react'
import { ChevronDown, ChevronLeft, ChevronRight, Search, X, Check } from 'lucide-react'
import { round } from './model'
import type { Target } from './variables'
import './links.css'

export const pageLength = 12
export function includesWords(text: string, query: string) {
  const words = query.trim().toLocaleLowerCase().split(/\s+/)
  const value = text.toLocaleLowerCase()
  return words.every((word) => value.includes(word))
}
export function LinkPages({
  index,
  size,
  onChange,
  detail = false,
}: {
  index: number
  size: number
  onChange: (i: number) => void
  detail?: boolean
}) {
  if (size <= pageLength) return null
  const label = detail ? 'dimensions' : 'links'
  return (
    <div className="link-pages">
      <button
        className="soft"
        aria-label={'Previous ' + label}
        disabled={index === 0}
        onClick={() => onChange(index - 1)}
      >
        <ChevronLeft size={17} />
      </button>
      <span role="status">
        {index * pageLength + 1}–{Math.min(size, (index + 1) * pageLength)} of {size}
      </span>
      <button
        className="soft"
        aria-label={'Next ' + label}
        disabled={(index + 1) * pageLength >= size}
        onClick={() => onChange(index + 1)}
      >
        <ChevronRight size={17} />
      </button>
    </div>
  )
}

export function LinkPicker({
  targets,
  linked,
  active,
  id,
  show,
  choose,
  open,
}: {
  targets: Target[]
  linked: Set<string>
  active?: Target
  id: number
  show: (open: boolean) => void
  choose: (key: string) => void
  open: boolean
}) {
  const [text, filter] = useState('')
  const [at, page] = useState(0)
  const [cursor, point] = useState(0)
  const ref = useRef<HTMLButtonElement>(null)
  const search = useRef<HTMLInputElement>(null)
  const tag = 'link-target-' + id
  useEffect(() => {
    if (open) {
      filter('')
      page(0)
      point(0)
      search.current?.focus({ preventScroll: true })
      search.current?.scrollIntoView({ block: 'nearest' })
    }
  }, [open])
  // Only the currently open picker filters choices or renders a list.
  const matches = open ? targets.filter((t) => !linked.has(t.key) && includesWords(t.name, text)) : []
  const list = matches.slice(at * pageLength, (at + 1) * pageLength)
  const close = () => {
    show(false)
    ref.current?.focus({ preventScroll: true })
  }
  const take = (t: Target) => {
    choose(t.key)
    close()
  }
  const relocate = (i: number) => {
    page(Math.floor(i / pageLength))
    point(i % pageLength)
    requestAnimationFrame(() => document.getElementById(tag + '-' + i)?.scrollIntoView({ block: 'nearest' }))
  }
  return (
    <>
      <button
        className="dimension-open"
        ref={ref}
        aria-label={'Dimension ' + id}
        title={active?.name || 'Choose dimension'}
        aria-expanded={open}
        aria-controls={open ? tag : undefined}
        onClick={() => show(!open)}
      >
        <span>{active?.name || 'Choose dimension'}</span>
        <ChevronDown size={16} />
      </button>
      {open && (
        <div
          className="dimension-choices"
          onKeyDown={(e) => {
            if (e.key === 'Escape') {
              e.preventDefault()
              e.stopPropagation()
              close()
            }
          }}
        >
          <div className="dimension-search">
            <Search size={16} />
            <input
              ref={search}
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              aria-label="Find available dimensions"
              role="combobox"
              aria-expanded={true}
              aria-controls={tag}
              aria-activedescendant={list[cursor] ? tag + '-' + (at * pageLength + cursor) : undefined}
              placeholder="Part or dimension"
              value={text}
              onChange={(e) => {
                filter(e.target.value)
                page(0)
                point(0)
              }}
              onKeyDown={(e) => {
                const i = at * pageLength + cursor
                if (e.key === 'Enter' && list[cursor]) {
                  e.preventDefault()
                  take(list[cursor])
                }
                if (e.key === 'ArrowDown' && i < matches.length - 1) {
                  e.preventDefault()
                  relocate(i + 1)
                }
                if (e.key === 'ArrowUp' && i > 0) {
                  e.preventDefault()
                  relocate(i - 1)
                }
              }}
            />
            <button aria-label="Close available dimensions" className="icon" onClick={close}>
              <X size={16} />
            </button>
          </div>
          <div className="dimension-caption">
            <span>Available dimensions</span>
            <LinkPages
              index={at}
              size={matches.length}
              detail
              onChange={(i) => {
                page(i)
                point(0)
              }}
            />
          </div>
          <div
            id={tag}
            role="listbox"
            aria-label="Available dimensions"
            className="dimension-results"
            key={at + ':' + text}
          >
            {list.map((t, i) => (
              <button
                role="option"
                type="button"
                aria-selected={cursor === i}
                id={tag + '-' + (at * pageLength + i)}
                key={t.key}
                onMouseEnter={() => point(i)}
                onClick={() => take(t)}
              >
                <span>{t.name}</span>
                <b>
                  {round(t.value)}
                  {t.angle ? '°' : t.field === 'holeCount' ? '' : ' mm'}
                </b>
                {i === cursor && <Check size={15} />}
              </button>
            ))}
          </div>
          {!list.length && (
            <p role="status">
              No available dimensions match. Clear the search or unlink another dimension first.
            </p>
          )}
        </div>
      )}
    </>
  )
}
