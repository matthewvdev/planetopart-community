/** Search terms are normalized here. Tool actions are supplied by the current editor. */
export type SearchEntry = {
  name: string
  category: string
  keywords?: string
  hint?: string
  need?: string
  key?: string
  suggested?: number
  item?: boolean
}
const simplify = (s: string) =>
  s
    .toLocaleLowerCase('en')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()

// Allow a single omitted, inserted, transposed or replaced letter on longer
// words. Never fuzzy-match names or dimensions containing digits.
function close(a: string, b: string) {
  if (a.length < 4 || b.length < 4 || Math.abs(a.length - b.length) > 1 || /\d/.test(a + b)) return false
  if (b.length > a.length) [a, b] = [b, a]
  let i = 0
  while (i < b.length && a[i] === b[i]) i++
  if (a.length > b.length) return a.slice(i + 1) === b.slice(i)
  return (
    a.slice(i + 1) === b.slice(i + 1) ||
    (a[i] === b[i + 1] && a[i + 1] === b[i] && a.slice(i + 2) === b.slice(i + 2))
  )
}
function score(entry: SearchEntry, s: string) {
  if (!s) return entry.need ? -10 : entry.item ? -5 : entry.suggested || 0
  const name = simplify(entry.name),
    keys = simplify(entry.keywords || ''),
    complete = name + ' ' + keys
  if (name === s) return 180
  if (name.startsWith(s)) return 145
  if (name.includes(' ' + s)) return 130
  if ((keys + ' ').startsWith(s + ' ')) return 129
  if ((' ' + keys + ' ').includes(' ' + s + ' ')) return 125
  const words = complete.split(' '),
    tokens = s.split(' ')
  const sub: number[] = tokens.map((t) => {
    if (words.includes(t)) return 90
    if (words.some((w) => w.startsWith(t))) return 80
    if (t.length >= 2 && complete.includes(t)) return 59
    if (!entry.item && words.some((w) => close(t, w))) return 35
    return 0
  })
  return sub.includes(0) ? -Infinity : sub.reduce((a, b) => a + b, 0) / tokens.length
}
export function commandMatches<T extends SearchEntry>(entries: T[], query: string) {
  const s = simplify(query)
  return entries
    .map((entry) => ({ entry, rank: score(entry, s) }))
    .filter((row) => Number.isFinite(row.rank))
    .sort((a, b) => b.rank - a.rank || Number(!!a.entry.need) - Number(!!b.entry.need))
    .map((row) => row.entry)
}

/** Keep imported item names intact. Include the owning part and common
 * orientation abbreviations so matching a repeated hole still identifies it. */
type Item = Pick<import('./model.ts').Feature, 'id' | 'body' | 'op' | 'h' | 'name' | 'hidden'>
export function itemSearchInfo(items: Item[]) {
  const names = new Map(items.map((x) => [x.id, x.name]))
  const labels = new Map<string, number>()
  const text = items.map((x) => {
    const parent = x.body !== x.id ? names.get(x.body) : undefined
    const caption = !x.h
      ? 'Sketch'
      : x.op === 'new'
        ? 'Solid body'
        : x.op === 'cut'
          ? 'Cut'
          : x.op === 'join'
            ? 'Union'
            : 'Intersection'
    const hint = (x.hidden ? 'Hidden · ' : '') + (parent ? parent + ' · ' : '') + caption
    const label = simplify(x.name + ' ' + hint)
    labels.set(label, (labels.get(label) || 0) + 1)
    const location = simplify(x.name + ' ' + (parent || '')).split(' ')
    const words: string[] = []
    if (location.includes('l') || location.includes('lh')) words.push('left')
    if (location.includes('r') || location.includes('rh')) words.push('right')
    if (location.includes('rear')) words.push('back')
    if (location.includes('back')) words.push('rear')
    if (location.includes('front')) words.push('forward')
    if (location.includes('tire')) words.push('tyre')
    if (location.includes('tyre')) words.push('tire')
    const keywords = [
      !x.h ? 'sketch' : x.op === 'new' ? 'body solid' : 'feature',
      parent || '',
      caption,
      ...words,
    ].join(' ')
    return { label, hint, keywords }
  })
  return text.map(({ label, hint, keywords }, i) => ({
    hint: labels.get(label)! > 1 ? i + 1 + ' · ' + hint : hint,
    keywords,
  }))
}
