/**
 * The text of an SVG file: its elements, and the style each of them ends up with.
 *
 * The file is only read as text. Nothing in it is run, opened, fetched or put into the page. What it can cost to read is
 * limited as well, so a file that was made to do harm gives an error and not an app that hangs.
 *
 *   const { root, comments } = readTags(text)
 *   const style = styler(root)
 *   style(tag, given)              what holds for tag, inside something with the style given
 */
export interface Tag {
  name: string
  attrs: Map<string, string>
  classes: Set<string>
  kids: Tag[]
  text: string
  up?: Tag
}
export const broken = () => Error('This SVG file is damaged or incomplete.')
export const large = () => Error('This SVG file has too much in it. Export a simpler drawing.')
const LIMIT = {
  bytes: 40_000_000,
  tags: 200_000,
  depth: 400,
  entity: 10_000,
  spread: 4_000_000,
  rules: 5_000,
  style: 20_000,
}
const NS = 'http://www.w3.org/2000/svg'

export function readTags(text: string): { root: Tag; comments: string } {
  if (text.length > LIMIT.bytes) throw large()
  const known = new Map(Object.entries({ amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" })),
    comments: string[] = []
  let spread = 0
  const plain = (s: string) =>
    !s.includes('&')
      ? s
      : s.replace(/&(#x[\da-f]{1,6}|#\d{1,7}|[\w.:-]{1,64});/gi, (all, k: string) => {
          if (k[0] === '#') {
            const n = /^#x/i.test(k) ? parseInt(k.slice(2), 16) : +k.slice(1)
            return n > 0 && n < 0x110000 ? String.fromCodePoint(n) : ''
          }
          const value = known.get(k) ?? all
          // A name can stand for a long text, and that text can be asked for again and again.
          if ((spread += value.length) > LIMIT.spread) throw large()
          return value
        })
  const tag = (name: string, up?: Tag): Tag => ({
      name,
      attrs: new Map(),
      classes: new Set(),
      kids: [],
      text: '',
      up,
    }),
    top = tag(''),
    nameAt = /[^\s/>]+/y,
    attrAt = /\s*([^\s=/>"']+)(?:\s*=\s*(?:"([^"]*)"|'([^']*)'))?/y,
    endAt = /\s*(\/?)>/y
  let open = top,
    i = 0,
    count = 0,
    depth = 0
  const at = (r: RegExp) => {
    r.lastIndex = i
    const m = r.exec(text)
    if (m) i = r.lastIndex
    return m
  }
  /** The place behind the next one of these. */
  const behind = (end: string, from = i) => {
    const k = text.indexOf(end, from)
    if (k < 0) throw broken()
    return k + end.length
  }
  while (i < text.length) {
    const next = text.indexOf('<', i)
    if (next < 0) break
    if (open !== top && next > i) open.text += plain(text.slice(i, next))
    i = next
    if (text.startsWith('<!--', i)) {
      const end = behind('-->', i + 4)
      if (comments.length < 20) comments.push(text.slice(i + 4, Math.min(end - 3, i + 500)))
      i = end
    } else if (text.startsWith('<![CDATA[', i)) {
      const end = behind(']]>')
      open.text += text.slice(i + 9, end - 3)
      i = end
    } else if (text.startsWith('<?', i)) i = behind('?>')
    else if (text.startsWith('<!', i)) {
      // <!DOCTYPE svg ... [ <!ENTITY name "text"> ]>
      const list = text.indexOf('[', i),
        end = behind('>')
      if (list > 0 && list < end) {
        const close = behind(']', list),
          words = text.slice(list, Math.min(close, list + LIMIT.style))
        for (const [, name, a, b] of words.matchAll(/<!ENTITY\s+([\w.:-]+)\s+(?:"([^"<]*)"|'([^'<]*)')\s*>/g)) {
          const value = plain(a ?? b)
          if (value.length < LIMIT.entity) known.set(name, value)
        }
        i = behind('>', close)
      } else i = end
    } else if (text[i + 1] === '/') {
      const end = behind('>'),
        name = text.slice(i + 2, end - 1).trim()
      // Closing something further out closes what was left open in it.
      let k: Tag | undefined = open
      while (k !== top && k!.name !== name) ((k = k!.up), depth--)
      if (k === top) throw broken()
      open = k!.up!
      depth--
      i = end
      if (open === top) break
    } else {
      i++
      const m = at(nameAt)
      if (!m) throw broken()
      if (++count > LIMIT.tags) throw large()
      const t = tag(m[0], open)
      for (let a = at(attrAt); a; a = at(attrAt)) t.attrs.set(a[1], plain(a[2] ?? a[3] ?? ''))
      for (const c of (t.attrs.get('class') ?? '').split(/\s+/)) if (c) t.classes.add(c)
      const end = at(endAt)
      if (!end) throw broken()
      open.kids.push(t)
      if (!end[1]) {
        open = t
        if (++depth > LIMIT.depth) throw large()
      } else if (open === top) break
    }
  }
  const root = top.kids.at(-1)
  if (!root || open !== top) throw broken()
  // svg:path means the same as path.
  const own = [...root.attrs]
    .filter(([k, v]) => k.startsWith('xmlns:') && v === NS)
    .map(([k]) => k.slice(6) + ':')
  if (own.length)
    each(root, (t) => {
      const prefix = own.find((p) => t.name.startsWith(p))
      if (prefix) t.name = t.name.slice(prefix.length)
    })
  return { root, comments: comments.join('\n') }
}
/** Every element, in the order of the file. */
export function each(root: Tag, see: (t: Tag) => void) {
  const list = [root]
  for (let t = list.pop(); t; t = list.pop()) {
    see(t)
    for (let i = t.kids.length - 1; i >= 0; i--) list.push(t.kids[i])
  }
}

// ---------------------------------------------------------------- styles

type Declaration = [name: string, value: string, important: boolean]
interface Part {
  tag?: string
  id?: string
  classes: string[]
  /** What comes next has to be the parent of this one, not just around it. */
  near: boolean
}
interface Rule {
  /** From the element itself outwards. */
  parts: Part[]
  weight: number
  set: Declaration[]
}
const declarations = (text: string): Declaration[] =>
  [...text.slice(0, LIMIT.style).matchAll(/([\w-]+)\s*:\s*((?:[^;()]|\([^()]*\))+)/g)].map(([, k, v]) => {
    const value = v.replace(/!\s*important\s*$/i, '')
    return [k.toLowerCase(), value.trim(), value !== v]
  })
function readRule(selector: string, set: Declaration[]): Rule | undefined {
  const words = selector.replace(/>/g, ' > ').trim().split(/\s+/),
    parts: Part[] = []
  let weight = 0
  if (words.length > 12) return
  for (const w of words.reverse()) {
    if (w === '>') {
      if (!parts.length) return
      parts.at(-1)!.near = true
      continue
    }
    // Conditions such as :hover or [x=y] say nothing about a drawing at rest.
    const m = /^(\*|[a-zA-Z][\w-]*)?((?:[.#][^\s.#:[+~]+)*)$/.exec(w)
    if (!m) return
    const marks = m[2].match(/[.#][^.#]+/g) ?? [],
      classes = marks.filter((k) => k[0] === '.').map((k) => k.slice(1)),
      id = marks.find((k) => k[0] === '#')?.slice(1),
      tag = m[1] === '*' ? undefined : m[1]
    parts.push({ tag, id, classes, near: false })
    weight += (id ? 10000 : 0) + classes.length * 100 + (tag ? 1 : 0)
  }
  return parts.length ? { parts, weight, set } : undefined
}
function readCSS(text: string): Rule[] {
  const rules: Rule[] = []
  text = text.replace(/\/\*[^]*?\*\//g, ' ').replace(/<!--|-->/g, ' ')
  for (let i = 0; i < text.length && rules.length < LIMIT.rules;) {
    const open = text.indexOf('{', i),
      semi = text.indexOf(';', i)
    if (open < 0) break
    // @import and @charset end with a semicolon and have no block.
    if (semi >= 0 && semi < open && text.slice(i, semi).trimStart().startsWith('@')) {
      i = semi + 1
      continue
    }
    const head = text.slice(i, open).trim()
    let end = open + 1
    for (let depth = 1; end < text.length && depth; end++)
      depth += text[end] === '{' ? 1 : text[end] === '}' ? -1 : 0
    i = end
    // What only holds on paper or on small screens does not hold here.
    if (head.startsWith('@')) continue
    const set = declarations(text.slice(open + 1, end - 1))
    for (const one of head.slice(0, LIMIT.style).split(',')) {
      const rule = readRule(one, set)
      if (rule) rules.push(rule)
    }
  }
  // The stronger ones last. Of two that are as strong the later one wins, which sorting keeps.
  return rules.sort((a, b) => a.weight - b.weight)
}
function fits({ parts }: Rule, tag: Tag): boolean {
  const is = (p: Part, t: Tag) =>
    (!p.tag || p.tag === t.name) &&
    (!p.id || p.id === t.attrs.get('id')) &&
    p.classes.every((c) => t.classes.has(c))
  if (!is(parts[0], tag)) return false
  if (parts.length === 1) return true
  // Going outwards: how much of the rule has been met by an element further in, and by the one before.
  const met = new Set([0])
  let last = new Set([0])
  for (let t = tag.up; t; t = t.up) {
    const now = new Set<number>()
    for (const i of met) {
      const p = parts[i + 1]
      if (p && (!parts[i].near || last.has(i)) && is(p, t)) now.add(i + 1)
    }
    if (now.has(parts.length - 1)) return true
    for (const i of now) met.add(i)
    last = now
  }
  return false
}
export type Style = Map<string, string>
/** What a group hands on to what is in it. */
const HANDED = 'fill stroke stroke-width fill-rule fill-opacity stroke-opacity visibility color'.split(' ')
export function styler(root: Tag) {
  let sheet = ''
  each(root, (t) => {
    if (t.name === 'style') sheet += t.text + '\n'
  })
  const rules = readCSS(sheet)
  return (tag: Tag, given: Style): Style => {
    const style: Style = new Map(),
      strong = new Set<string>()
    for (const k of HANDED) if (given.has(k)) style.set(k, given.get(k)!)
    const put = (k: string, v: string, important = false) => {
      if (strong.has(k) && !important) return
      if (important) strong.add(k)
      if (v === 'inherit') v = given.get(k) ?? ''
      if (v) style.set(k, v)
      else style.delete(k)
    }
    for (const [k, v] of tag.attrs) put(k, v.trim())
    for (const r of rules) if (fits(r, tag)) for (const d of r.set) put(...d)
    for (const d of declarations(tag.attrs.get('style') ?? '')) put(...d)
    return style
  }
}
