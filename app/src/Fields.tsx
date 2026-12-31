import { regenerate } from './regenerate'
import { evaluate } from './variables'
import { useRef, useState, useEffect } from 'react'
import { flushSync } from 'react-dom'
import { ChevronDown } from 'lucide-react'
import { dimension } from './dimension'
import { clamp, round } from './model'
import { ed } from './store'
export function NumberBox({
  formulaKey,
  label,
  value,
  onChange,
  unit = 'mm',
  min = -10000,
  max = 10000,
  small = false,
}: {
  formulaKey?: string
  label: string
  value: number
  onChange: (n: number) => void
  unit?: string
  min?: number
  max?: number
  small?: boolean
}) {
  const table = ed.doc.parameters
  const linked = formulaKey && table?.links.find((l) => l.target === formulaKey)
  const [temp, setTemp] = useState<string>()
  const [expression, fullKeyboard] = useState(false)
  const keyboard = min < 0 || expression || (formulaKey && table?.variables.length) ? 'text' : 'decimal'
  const abort = useRef(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (!['Tool amount', 'Handle dimension', 'Edge size', 'Curve size', 'Face distance'].includes(label)) return
    const entry = (event: Event) => {
      if (
        ed.surface
          ? label !== 'Face distance'
          : label === 'Face distance'
            ? true
            : ed.direct
              ? label !== 'Edge size'
              : label === 'Edge size' ||
                (label === 'Handle dimension') !== !!(ed.grabbed || ed.pullTop || ed.diameter || ed.profilePull)
      )
        return
      const key = (event as CustomEvent<string>).detail
      const field = input.current
      if (!field) return
      field.focus({ preventScroll: true })
      flushSync(() => setTemp(key === 'backspace' ? '' : key))
      field.setSelectionRange(field.value.length, field.value.length)
    }
    window.addEventListener('planetopart-entry', entry)
    return () => window.removeEventListener('planetopart-entry', entry)
  }, [label])
  return (
    <label
      title={linked ? linked.formula : undefined}
      className={'number-box ' + (small ? 'small' : '') + (linked ? ' formula-set' : '')}
    >
      <input
        ref={input}
        aria-label={label}
        inputMode={keyboard}
        autoCapitalize="none"
        spellCheck={false}
        value={temp ?? round(value)}
        onFocus={(e) => {
          abort.current = false
          if (linked) flushSync(() => setTemp(linked.formula))
          e.target.select()
        }}
        onChange={(e) => setTemp(e.target.value)}
        maxLength={100}
        onBlur={() => {
          if (
            !abort.current &&
            table &&
            formulaKey &&
            temp?.trim() &&
            temp !== (linked ? linked.formula : '')
          ) {
            try {
              const { values } = evaluate(table)
              let dynamic = false
              const formula = temp.trim()
              const result = dimension(formula, unit, (key) => {
                if (!values.has(key)) throw Error('Unknown variable “' + key + '”.')
                dynamic = true
                return values.get(key)!
              })
              if (dynamic || linked) {
                if (!Number.isFinite(result) || result < min || result > max)
                  throw Error('Check the formula and allowed size for ' + label + '.')
                const links = table.links.filter((l) => l.target !== formulaKey)
                if (dynamic) links.push({ target: formulaKey, formula })
                if (dynamic) ed.update(regenerate(ed.doc, { ...table, links }), false, true)
                else if (result !== value) onChange(result)
                else ed.update({ parameters: { ...table, links } })
                setTemp(undefined)
                return
              }
            } catch (e) {
              ed.toast((e as Error).message)
              setTemp(undefined)
              return
            }
          }
          if (linked && temp === linked.formula) {
            setTemp(undefined)
            return
          }
          const n = dimension(temp ?? '', unit)
          if (!abort.current && temp?.trim() && !Number.isFinite(n))
            ed.toast('Enter a dimension or an expression such as 25 + 3/2.')
          if (!abort.current && Number.isFinite(n) && (n < min || n > max))
            ed.toast('Allowed range is ' + min + ' to ' + max + ' ' + unit + '.')
          if (!abort.current && temp !== undefined && temp.trim() && Number.isFinite(n) && n !== value)
            onChange(clamp(n, min, max))
          setTemp(undefined)
        }}
        onKeyDown={(e) => {
          if (e.key === 'Enter') e.currentTarget.blur()
          if (ed.panel === 'loading') return
          if (e.key === 'Escape') {
            e.stopPropagation()
            abort.current = true
            e.currentTarget.blur()
          }
          if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
            e.preventDefault()
            setTemp(
              String(
                round(
                  clamp(
                    (Number(temp ?? value) || 0) +
                      (e.key === 'ArrowUp' ? 1 : -1) * (e.shiftKey ? 10 : e.altKey ? 0.1 : 1),
                    min,
                    max,
                  ),
                ),
              ),
            )
          }
        }}
      />
      {keyboard === 'decimal' && unit ? (
        <span
          className="entry-unit"
          role="button"
          tabIndex={0}
          title="Enter units, fractions or a formula"
          aria-label={'Enter an expression for ' + label}
          onPointerDown={(event) => event.preventDefault()}
          onClick={(event) => {
            event.preventDefault()
            flushSync(() => fullKeyboard(true))
            input.current?.focus({ preventScroll: true })
            input.current?.select()
          }}
          onKeyDown={(event) => {
            if (event.key === 'Enter' || event.key === ' ') {
              event.preventDefault()
              event.currentTarget.click()
            }
          }}
        >
          {unit}
        </span>
      ) : (
        <span>{linked ? 'ƒx' : unit}</span>
      )}
    </label>
  )
}
export function Choice({
  label,
  value,
  onChange,
  opts,
}: {
  label: string
  value: string
  onChange: (n: any) => void
  opts: Record<string, string>
}) {
  return (
    <label className="choice">
      <select aria-label={label} value={value} onChange={(e) => onChange(e.target.value)}>
        {Object.entries(opts).map(([k, name]) => (
          <option key={k} value={k}>
            {name}
          </option>
        ))}
      </select>
      <ChevronDown size={14} />
    </label>
  )
}
