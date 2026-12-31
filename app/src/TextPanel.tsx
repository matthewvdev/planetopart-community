import { useEffect, useRef, useState, type CSSProperties } from 'react'
import {
  AlignCenter,
  AlignLeft,
  AlignRight,
  Blend,
  Check,
  ChevronDown,
  FolderOpen,
  Trash2,
} from 'lucide-react'
import { NumberBox } from './Fields'
import { boxOf } from './outlines'
import { fontList, loadFont, openFont, removeFont, type FontInfo } from './fonts'
import { inkBox, LONGEST, readLetters } from './lettering'
import type { PathUI } from './pathUI'
import { round } from './model'

/** The name of a font, written in it. Plain text until the font is there, or if it has no such letters. */
function FontName({ font }: { font: FontInfo }) {
  const [drawn, setDrawn] = useState<{ d: string; box: string; width: number; height: number }>()
  useEffect(() => {
    let here = true
    loadFont(font.key)
      .then((f) => {
        const { path, capital, missing } = f.write(font.name)
        if (!here || !path || missing.length) return
        // Capitals 13 px high, on the page with Y down.
        const k = 13 / capital,
          [a, b, c, d] = boxOf(readLetters(path).flatMap((o) => o.parts)).map(
            (n) => Math.round(n * k * 10) / 10,
          )
        const d2 = path.replace(
          /(-?[\d.]+),(-?[\d.]+)/g,
          (_, x, y) => `${(x * k).toFixed(1)},${(-y * k).toFixed(1)}`,
        )
        setDrawn({ d: d2, box: `${a} ${-d} ${c - a} ${d - b}`, width: c - a, height: d - b })
      })
      .catch(() => {})
    return () => {
      here = false
    }
  }, [font.key, font.name])
  if (!drawn) return <span>{font.name}</span>
  return (
    <svg viewBox={drawn.box} width={drawn.width} height={drawn.height} aria-hidden="true">
      <path d={drawn.d} fill="currentColor" />
    </svg>
  )
}

function FontPicker({ ui, value, name }: { ui: PathUI; value: string; name: string }) {
  const [open, setOpen] = useState(false),
    [list, setList] = useState<FontInfo[]>([])
  const input = useRef<HTMLInputElement>(null),
    chosen = useRef<HTMLButtonElement>(null)
  const refresh = () => fontList().then(setList)
  useEffect(() => void refresh(), [])
  useEffect(() => {
    if (open) chosen.current?.scrollIntoView({ block: 'nearest' })
  }, [open, list.length])
  const now = list.find((f) => f.key === value),
    lost = list.length > 0 && !now
  const choose = (font: string) => {
    setOpen(false)
    void ui.setText({ font }, true)
  }
  const add = async (file?: File) => {
    if (!file) return
    try {
      const font = await openFont(new Uint8Array(await file.arrayBuffer()), file.name)
      await refresh()
      choose(font.key)
    } catch (e) {
      ui.events.warn((e as Error).message)
    }
  }
  return (
    <div className="font-picker">
      <button
        className="font-now"
        aria-label={'Font: ' + (now?.name ?? name)}
        aria-expanded={open}
        onClick={() => setOpen(!open)}
      >
        {now ? <FontName font={now} /> : <span>{name}</span>}
        <ChevronDown size={14} />
      </button>
      {lost && (
        <p className="error">
          {name} is not on this device. The text keeps its shape. To change its words, open the font file or
          choose another font.
        </p>
      )}
      {open && (
        <div className="font-list" role="listbox" aria-label="Fonts">
          {list.map((f) => (
            <div key={f.key} className="font-row">
              <button
                ref={f.key === value ? chosen : undefined}
                role="option"
                aria-selected={f.key === value}
                aria-label={f.name}
                onClick={() => choose(f.key)}
              >
                <FontName font={f} />
                <small>{f.kind}</small>
              </button>
              {f.own && (
                <button
                  className="icon"
                  title={'Remove ' + f.name + ' from this device'}
                  onClick={() => removeFont(f.key).then(refresh)}
                >
                  <Trash2 size={15} />
                </button>
              )}
            </div>
          ))}
          <button className="soft" onClick={() => input.current?.click()}>
            <FolderOpen size={15} /> Open a font file
          </button>
          <input
            ref={input}
            type="file"
            hidden
            aria-label="Font file"
            accept=".ttf,.otf,.ttc,.woff,font/ttf,font/otf,font/woff,font/collection"
            onChange={(e) => {
              void add(e.target.files?.[0])
              e.target.value = ''
            }}
          />
          <p>TTF or OTF. Your fonts stay on this device. A design only keeps the outlines of its letters.</p>
        </div>
      )}
    </div>
  )
}

/** Everything about the selected text. extrude: go on to the solid with this text picked. */
export function TextPanel({ ui, extrude }: { ui: PathUI; extrude: (id: string) => void }) {
  const id = ui.picked[0],
    words = ui.wording,
    entity = ui.entity
  const field = useRef<HTMLTextAreaElement>(null)
  // A new text waits for its words.
  useEffect(() => {
    if (ui.fresh !== id) return
    ui.fresh = ''
    field.current?.focus({ preventScroll: true })
    field.current?.select()
    // After a tap on the drawing a browser also sends the events of a mouse, and those would take the focus away again.
    const hold = (e: MouseEvent) =>
      !field.current?.parentElement!.contains(e.target as Node) && e.preventDefault()
    window.addEventListener('mousedown', hold, true)
    const end = setTimeout(() => window.removeEventListener('mousedown', hold, true), 400)
    return () => {
      clearTimeout(end)
      window.removeEventListener('mousedown', hold, true)
    }
  }, [ui, id])
  useEffect(() => () => ui.keepText(), [ui, id])
  if (!words || entity?.kind !== 'text') return null
  const [left, , right] = inkBox(entity.words),
    width = right - left
  return (
    <div className="text-fields">
      <div
        className="text-words"
        style={{ '--lines': Math.min(4, words.text.split('\n').length) } as CSSProperties}
      >
        <textarea
          ref={field}
          aria-label="Text"
          rows={Math.min(4, Math.max(1, words.text.split('\n').length))}
          maxLength={LONGEST}
          spellCheck={false}
          value={words.text}
          placeholder="Type the text"
          onChange={(e) => void ui.setText({ text: e.target.value })}
          onFocus={(e) => words.text === 'Text' && e.target.select()}
          onBlur={() => {
            ui.keepText()
            ui.events.refresh()
          }}
          onKeyDown={(e) => {
            if (e.key !== 'Escape') return
            e.stopPropagation()
            e.currentTarget.blur()
          }}
        />
        <button
          className="primary text-done"
          title="Done typing"
          onClick={(e) => {
            ;(document.activeElement as HTMLElement | null)?.blur()
            // The font is what comes next. On a small screen it can be further down.
            e.currentTarget.parentElement!.nextElementSibling?.scrollIntoView({ block: 'nearest' })
          }}
        >
          <Check size={19} />
        </button>
      </div>
      {ui.missing.length > 0 && (
        <p className="error">This font has no {ui.missing.slice(0, 8).join(' ')}. Choose another font.</p>
      )}
      <FontPicker ui={ui} value={words.font} name={entity.words.fontName} />
      <div className="loft-fields">
        <div className="loft-field">
          <span>Letter height</span>
          <NumberBox
            label="Letter height"
            min={0.1}
            value={words.size}
            onChange={(size) => void ui.setText({ size }, true)}
          />
        </div>
        <div className="loft-field">
          <span>Text width</span>
          <NumberBox
            label="Text width"
            min={0.1}
            value={round(width)}
            onChange={(n) => void ui.setText({ size: Math.max(0.1, (words.size * n) / width) }, true)}
          />
        </div>
        <div className="loft-field">
          <span>Angle</span>
          <NumberBox
            label="Text angle"
            unit="°"
            min={-360}
            max={360}
            value={words.turn}
            onChange={(turn) => void ui.setText({ turn }, true)}
          />
        </div>
        <div className="loft-field">
          <span>Extra spacing</span>
          <NumberBox
            label="Letter spacing"
            unit="%"
            min={-50}
            max={500}
            value={round(words.gap * 100)}
            onChange={(n) => void ui.setText({ gap: n / 100 }, true)}
          />
        </div>
      </div>
      <div className="text-align" role="group" aria-label="Alignment">
        {(
          [
            ['left', 'Point at the left', AlignLeft],
            ['center', 'Point in the middle', AlignCenter],
            ['right', 'Point at the right', AlignRight],
          ] as const
        ).map(([align, title, Icon]) => (
          <button
            key={align}
            className="soft"
            title={title}
            aria-label={title}
            aria-pressed={words.align === align}
            onClick={() => void ui.setText({ align }, true)}
          >
            <Icon size={17} />
          </button>
        ))}
        <button
          className="soft"
          aria-pressed={words.level === 'middle'}
          title="Point half way up the letters instead of on the line"
          onClick={() => void ui.setText({ level: words.level === 'middle' ? 'line' : 'middle' }, true)}
        >
          Half height
        </button>
        <button
          className="soft"
          aria-pressed={!!words.flip}
          title="Read from behind, for stamps and moulds"
          onClick={() => void ui.setText({ flip: !words.flip }, true)}
        >
          Mirrored
        </button>
      </div>
      <button className="soft" onClick={() => extrude(id)}>
        <Blend size={15} /> Extrude or engrave this text
      </button>
    </div>
  )
}
