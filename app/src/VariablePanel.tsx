import { workshops } from './workshops'
import { LinkPicker, LinkPages, includesWords, pageLength } from './LinkPicker'
import { RecessWarning } from './drillCheck.ts'
import { useState, useMemo, useRef, Suspense, lazy } from 'react'
import { ChartColumn, Check, Link2, Plus, Trash2, Unlink2 } from 'lucide-react'
import { ed } from './store'
import { evaluate, targets, type Parameters } from './variables'
import { Choice } from './Fields'
import { round } from './model'
import { regenerate } from './regenerate'

const CompareValues = lazy(() => import('./review/CompareValues'))
export function VariablePanel({ save }: { save: (blob: Blob, name: string) => Promise<void> }) {
  const [study, compare] = useState(false)
  const compareButton = useRef<HTMLButtonElement>(null)
  const [table, change] = useState<Parameters>(ed.doc.parameters || { variables: [], links: [] })
  const { variables, links } = table
  const [warning, warn] = useState('')
  const [allow, ask] = useState(false)
  const edit = (p: Partial<Parameters>) => {
    warn('')
    ask(false)
    change({ ...table, ...p })
  }
  const choices = useMemo(
    () => targets(ed.doc).sort((a, b) => Number(b.id === ed.doc.selected) - Number(a.id === ed.doc.selected)),
    [ed.doc],
  )
  const byKey = useMemo(() => new Map(choices.map((t) => [t.key, t])), [choices])
  const names = useMemo(() => Object.fromEntries(choices.map((t) => [t.key, t.name])), [choices])
  const linked = new Set(links.map((l) => l.target))
  const free = links.length < 1000 && choices.find((t) => !linked.has(t.key))
  const [query, filter] = useState('')
  const [page, turn] = useState(0)
  const [picker, expand] = useState(-1)
  const [showAll, all] = useState(false)
  const group = useRef<HTMLDivElement>(null)
  const compact = choices.length > 96 || choices.length * links.length > 1000
  const indexed = links.map((l, i) => ({ l, i }))
  const matches = query.trim()
    ? indexed.filter(({ l, i }) =>
        includesWords(i + 1 + ' ' + (names[l.target] || '') + ' ' + l.formula, query),
      )
    : indexed
  const shown = Math.min(page, Math.max(0, Math.ceil(matches.length / pageLength) - 1))
  const rows = showAll ? matches : matches.slice(shown * pageLength, (shown + 1) * pageLength)
  function reset(text: string) {
    filter(text)
    turn(0)
    expand(-1)
    all(false)
  }
  function addLink() {
    if (!free) return
    const next = links.length
    edit({
      links: [...links, { target: free.key, formula: variables[0]?.name || String(round(free.value)) }],
    })
    reset('')
    turn(Math.floor(next / pageLength))
    if (compact || choices.length * (next + 1) > 1000) expand(next)
    requestAnimationFrame(() =>
      document.getElementById('variable-link-' + next)?.scrollIntoView({ block: 'nearest' }),
    )
  }
  const addControl = free ? (
    <button className="soft wide" onClick={addLink}>
      <Link2 size={16} /> Link dimension
    </button>
  ) : null
  let feedback = '',
    values = new Map<string, number>(),
    bound = new Map<string, number>()
  try {
    const r = evaluate({ variables, links: [] })
    values = r.values
    bound = evaluate(table).links
  } catch (e) {
    feedback = (e as Error).message
  }
  const apply = () => {
    try {
      const next = {
        variables: variables.map((v) => ({ ...v, formula: v.formula.trim() })),
        links: links.map((b) => ({ ...b, formula: b.formula.trim() })),
      }
      const patch = regenerate(ed.doc, next, allow)
      ed.update(patch, false, true)
      // Reveal the dial after Apply. A phone sidebar otherwise covers every
      // marker, including the one the learner just resized.
      if (ed.compact && ed.demo?.started && ed.demo.slug === 'watch') ed.sideOpen = false
      ed.show(null)
    } catch (e) {
      ask(e instanceof RecessWarning)
      warn(e instanceof Error ? e.message : 'The design could not be rebuilt.')
    }
  }
  const canCompare =
    !!ed.doc.parameters?.variables.length &&
    !!ed.doc.features.length &&
    (!ed.tutorial || ed.tutorial.id !== ed.doc.id || ed.tutorial.paused) &&
    !ed.demo?.started
  const disabledReason = ed.excluded.size
    ? 'Exit isolation to compare all visible bodies.'
    : canCompare && JSON.stringify(table) !== JSON.stringify(ed.doc.parameters)
      ? 'Apply your changes before comparing values.'
      : ''
  if (study && canCompare)
    return (
      <Suspense fallback={<p role="status">Preparing comparison…</p>}>
        <CompareValues
          save={save}
          values={values}
          back={() => {
            compare(false)
            requestAnimationFrame(() => compareButton.current?.focus())
          }}
        />
      </Suspense>
    )
  return (
    <>
      {ed.handoff?.workshop && (
        <p className="demo-variable-tip">{workshops.find((w) => w.id === ed.handoff?.workshop?.id)?.edit}</p>
      )}
      {ed.demo?.slug === 'watch' && ed.demo.started && (
        <p className="demo-variable-tip">
          Set <b>IndexWidth</b> to <b>1.35 mm</b>. Choose Apply changes to widen the markers and their luminous
          inserts together.
        </p>
      )}
      <p>
        Give a dimension a name, then use it in Properties or link it below. For example, set <b>pitch</b> to{' '}
        <b>20 mm</b> and use <b>pitch * 3</b> for Width.
      </p>
      {canCompare && (
        <div className="variable-compare">
          <button
            className="soft"
            ref={compareButton}
            disabled={!!disabledReason || !!feedback}
            onClick={() => compare(true)}
          >
            <ChartColumn size={16} />
            Compare values
          </button>
          <span>{disabledReason || 'Try alternatives on a 3D preview.'}</span>
        </div>
      )}
      <div className="variable-head">
        Variables<span>{variables.length} / 100</span>
      </div>
      {variables.map((v, i) => {
        const val = values.get(v.name.toLowerCase())
        const set = (patch: Partial<typeof v>) =>
          edit({ variables: variables.map((x, j) => (j === i ? { ...x, ...patch } : x)) })
        return (
          <div key={i} className="variable-row">
            <input
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label={'Variable name ' + (i + 1)}
              value={v.name}
              maxLength={24}
              onChange={(e) => set({ name: e.target.value.trim() })}
              placeholder="pitch"
            />
            <input
              autoComplete="off"
              autoCapitalize="none"
              spellCheck={false}
              aria-label={'Expression ' + (i + 1)}
              value={v.formula}
              maxLength={100}
              onChange={(e) => set({ formula: e.target.value })}
              placeholder="20 mm"
            />
            <output>{val === undefined ? '—' : round(val)}</output>
            <button
              className="icon"
              title={'Remove variable ' + (i + 1)}
              onClick={() => edit({ variables: variables.filter((_, j) => i !== j) })}
            >
              <Trash2 size={16} />
            </button>
          </div>
        )
      })}
      <button
        className="soft wide"
        disabled={variables.length >= 100}
        onClick={() => edit({ variables: [...variables, { name: '', formula: '' }] })}
      >
        <Plus size={16} /> Add variable
      </button>
      <div className="variable-head">
        Linked dimensions<span>{links.length}</span>
      </div>
      {(links.length > pageLength || query !== '' || compact) && (
        <div ref={group}>
          <div className="dimension-search">
            <input
              type="search"
              aria-label="Filter linked dimensions"
              autoComplete="off"
              spellCheck={false}
              autoCapitalize="none"
              placeholder="Find a part, dimension or formula"
              value={query}
              onChange={(e) => reset(e.target.value)}
            />
          </div>
          <div className="link-summary">
            {matches.length <= pageLength || showAll ? (
              <span role="status">
                {matches.length} {matches.length === 1 ? 'match' : 'matches'}
              </span>
            ) : (
              <LinkPages
                index={shown}
                size={matches.length}
                onChange={(i) => {
                  turn(i)
                  expand(-1)
                }}
              />
            )}
            {matches.length > pageLength && (
              <button
                className="soft"
                onClick={() => {
                  all(!showAll)
                  expand(-1)
                }}
              >
                {showAll ? 'Show pages' : 'Show all'}
              </button>
            )}
            {query !== '' && (
              <button className="soft" onClick={() => reset('')}>
                Clear search
              </button>
            )}
          </div>
        </div>
      )}
      {links.length > pageLength && addControl}
      {rows.map(({ l, i }) => {
        const t = byKey.get(l.target)
        const n = bound.get(l.target)
        const set = (patch: Partial<typeof l>) =>
          edit({ links: links.map((x, j) => (i === j ? { ...x, ...patch } : x)) })
        return (
          <div key={i} id={'variable-link-' + i} className="variable-link">
            {compact ? (
              <LinkPicker
                active={t}
                targets={choices}
                linked={linked}
                id={i + 1}
                open={picker === i}
                show={(active) => expand(active ? i : -1)}
                choose={(target) => {
                  set({ target })
                  filter('')
                  turn(Math.floor(i / pageLength))
                }}
              />
            ) : (
              <Choice
                label={'Dimension ' + (i + 1)}
                opts={names}
                value={l.target}
                onChange={(target) => set({ target })}
              />
            )}
            <div className="variable-row">
              <input
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                aria-label={'Formula ' + (i + 1)}
                value={l.formula}
                maxLength={100}
                onChange={(e) => set({ formula: e.target.value })}
                placeholder="pitch * 3"
              />
              <output>
                {n === undefined ? '—' : n + (t?.angle ? '°' : t?.field === 'holeCount' ? '' : ' mm')}
              </output>
              <button
                className="icon"
                title={'Unlink dimension ' + (i + 1)}
                onClick={() => {
                  expand(-1)
                  edit({ links: links.filter((_, j) => i !== j) })
                }}
              >
                <Unlink2 size={16} />
              </button>
            </div>
          </div>
        )
      })}
      {!showAll && matches.length > pageLength && (
        <LinkPages
          index={shown}
          size={matches.length}
          onChange={(i) => {
            turn(i)
            expand(-1)
            group.current?.scrollIntoView({ block: 'start' })
          }}
        />
      )}
      {links.length <= pageLength && addControl}
      <p>
        {choices.length
          ? 'A direct edit replaces that link. Remove a link to keep its current size.'
          : 'Draw a profile or set a driving dimension in Path to link it here.'}{' '}
        Use millimeters for lengths and degrees for angles. Formulas also accept functions such as sqrt(2) or
        sin(45).
      </p>
      <div className="variable-footer">
        {(warning || feedback) && (
          <p role="alert" className="error">
            {warning || feedback}
          </p>
        )}
        <div className="pair">
          <button className="soft" onClick={() => ed.show(null)}>
            Cancel
          </button>
          <button className="primary" disabled={!!feedback} onClick={apply}>
            <Check size={16} /> {allow ? 'Allow breakthrough' : 'Apply changes'}
          </button>
        </div>
      </div>
    </>
  )
}
