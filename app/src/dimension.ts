// Functions in design expressions use degrees, matching the editor's angular dimensions.
const radians = Math.PI / 180
const functions = new Map<string, (n: number) => number>([
  ['sqrt', Math.sqrt],
  ['abs', Math.abs],
  ['round', Math.round],
  ['ceil', Math.ceil],
  ['floor', Math.floor],
  ['sin', (n) => Math.sin(n * radians)],
  ['cos', (n) => Math.cos(n * radians)],
  ['tan', (n) => (Math.abs(Math.cos(n * radians)) < 1e-12 ? NaN : Math.tan(n * radians))],
  ['asin', (n) => Math.asin(n) / radians],
  ['acos', (n) => Math.acos(n) / radians],
  ['atan', (n) => Math.atan(n) / radians],
])
export const expressionNames = [...functions.keys()]
// Parse arithmetic directly. A suffix binds to the complete fraction in any term.
export function dimension(raw: string, unit = 'mm', resolve?: (name: string) => number): number {
  let text = raw
    .trim()
    .toLowerCase()
    .replaceAll(',', '.')
    .replace(/[×·]/g, '*')
    .replaceAll('÷', '/')
    .replaceAll('−', '-')
  if (!text || text.length > 100) return NaN
  // Group conventional mixed numbers before stripping optional whitespace.
  text = text.replace(/(^|[+*/(-])\s*(\d+)\s+(\d+)\s*\/\s*(\d+)/g, '$1($2+$3/$4)')
  if (/[\d.]\s+[\d.]/.test(text)) return NaN
  text = text.replace(/\s+/g, '')
  let i = 0
  const scales: Record<string, number> =
    unit === '°'
      ? { '°': 1, deg: 1, rad: 180 / Math.PI }
      : { mm: 1, cm: 10, m: 1000, in: 25.4, '"': 25.4, ft: 304.8 }
  function atom(): number {
    let n: number
    if (text[i] === '+' || text[i] === '-') return (text[i++] === '-' ? -1 : 1) * atom()
    if (text[i] === '(') {
      i++
      n = sum()
      if (text[i++] !== ')') return NaN
    } else if (resolve && /^[a-z]/.test(text.slice(i))) {
      const name = text.slice(i).match(/^[a-z][a-z0-9_]*/)?.[0]!
      i += name.length
      const fn = functions.get(name)
      if (fn && text[i] === '(') {
        i++
        n = fn(sum())
        if (text[i++] !== ')') return NaN
      } else n = name === 'pi' ? Math.PI : resolve(name)
    } else {
      const fraction = text.slice(i).match(/^(\d+)\/(\d+)(?=mm|cm|in|ft|deg|rad|°|"|m)/)
      if (fraction) {
        const denominator = Number(fraction[2])
        if (!denominator) return NaN
        i += fraction[0].length
        n = Number(fraction[1]) / denominator
      } else {
        const m = text.slice(i).match(/^(?:\d+\.?\d*|\.\d+|pi)/)
        if (!m) return NaN
        i += m[0].length
        n = m[0] === 'pi' ? Math.PI : Number(m[0])
      }
    }
    const u = text.slice(i).match(/^(mm|cm|in|ft|deg|rad|°|"|m)/)
    if (u) {
      n *= scales[u[0]]
      i += u[0].length
    }
    return n
  }
  function product() {
    let a = atom()
    while (text[i] === '*' || text[i] === '/') {
      const divide = text[i++] === '/'
      const b = atom()
      if (divide && !b) return NaN
      a = divide ? a / b : a * b
    }
    return a
  }
  function sum() {
    let a = product()
    while (text[i] === '+' || text[i] === '-') a = text[i++] === '+' ? a + product() : a - product()
    return a
  }
  const value = sum()
  return i === text.length && Number.isFinite(value) ? value : NaN
}
