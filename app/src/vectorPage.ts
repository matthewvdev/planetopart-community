import type { Pt } from './sketchTools.ts'
export const ink = '#192d44',
  accent = '#1957a7',
  slate = '#5f7487',
  pale = '#a0afbd',
  white = '#ffffff'
type Path = { kind: 'path'; points: Pt[]; stroke: string; width: number; dash: number[]; fill?: string }
type Text = {
  kind: 'text'
  p: Pt
  value: string
  size: number
  anchor: 'start' | 'middle' | 'end'
  color: string
  angle: number
  bold: boolean
}
type Item = Path | Text
export const fmt = (v: number) => String(Math.round(v * 10000) / 10000)
const xml = (s: string) =>
  s
    .replace(/[^\u0020-\uD7FF\uE000-\uFFFD\u{10000}-\u{10FFFF}]/gu, '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
const pos = (p: Pt) => p.map(fmt).join(' ')

// The preview, SVG and vector PDF all use a common paper coordinate system
// in millimeters, with positive Y pointing down the page.
export class Page {
  width: number
  height: number
  items: Item[] = []
  constructor(w: number, h: number) {
    this.width = w
    this.height = h
  }
  path(points: Pt[], stroke = ink, width = 0.27, dash: number[] = [], fill?: string) {
    this.items.push({ kind: 'path', points, stroke, width, dash, fill })
  }
  line(a: Pt, b: Pt, color = ink, width = 0.27, dash: number[] = []) {
    this.path([a, b], color, width, dash)
  }
  box(x: number, y: number, w: number, h: number, stroke = ink, width = 0.25, fill?: string) {
    this.path(
      [
        [x, y],
        [x + w, y],
        [x + w, y + h],
        [x, y + h],
        [x, y],
      ],
      stroke,
      width,
      [],
      fill,
    )
  }
  text(p: Pt, value: string, size = 3, anchor: Text['anchor'] = 'start', color = ink, bold = false, angle = 0) {
    this.items.push({ kind: 'text', p, value, size, anchor, color, bold, angle })
  }
  svg() {
    let body = '',
      last = '',
      path = ''
    const flush = () => {
      if (path) body += '<path ' + last + ' d="' + path + '"/>'
      path = ''
    }
    for (const item of this.items) {
      if (item.kind === 'path') {
        const key =
          'stroke="' +
          item.stroke +
          '" stroke-width="' +
          fmt(item.width) +
          '" fill="' +
          (item.fill || 'none') +
          '"' +
          (item.dash.length ? ' stroke-dasharray="' + item.dash.join(' ') + '"' : '')
        if (key !== last || item.fill || path.length > 48000) flush()
        last = key
        path += 'M' + item.points.map(pos).join('L') + (item.fill ? 'Z' : '')
        if (item.fill) flush()
      } else {
        flush()
        body +=
          '<text transform="translate(' +
          pos(item.p) +
          ') rotate(' +
          fmt(item.angle) +
          ')" text-anchor="' +
          item.anchor +
          '" font-size="' +
          fmt(item.size) +
          '" fill="' +
          item.color +
          '" font-weight="' +
          (item.bold ? 700 : 400) +
          '">' +
          xml(item.value) +
          '</text>'
      }
    }
    flush()
    return (
      '<svg xmlns="http://www.w3.org/2000/svg" width="' +
      this.width +
      'mm" height="' +
      this.height +
      'mm" viewBox="0 0 ' +
      this.width +
      ' ' +
      this.height +
      '" font-family="Arial, Helvetica, sans-serif" stroke-linecap="round" stroke-linejoin="round">' +
      body +
      '</svg>'
    )
  }
  pdf() {
    const ratio = 72 / 25.4,
      scale = fmt(ratio)
    const color = (s: string) => [1, 3, 5].map((i) => fmt(parseInt(s.slice(i, i + 2), 16) / 255)).join(' ')
    let content = 'q\n' + scale + ' 0 0 -' + scale + ' 0 ' + fmt(this.height * ratio) + ' cm\n1 J 1 j\n'
    let state = ''
    for (const e of this.items) {
      if (e.kind === 'path') {
        const line = color(e.stroke) + ' RG ' + fmt(e.width) + ' w [' + e.dash.join(' ') + '] 0 d\n'
        if (state !== line) {
          state = line
          content += line
        }
        if (e.fill) content += color(e.fill) + ' rg\n'
        content += e.points.map((p, i) => pos(p) + (i ? ' l' : ' m')).join(' ') + (e.fill ? ' h B\n' : ' S\n')
      } else {
        const a = (e.angle * Math.PI) / 180,
          x = fmt(Math.cos(a)),
          y = fmt(Math.sin(a))
        const text = e.value.replaceAll('−', '-').replaceAll('⌀', 'Ø')
        const offset =
          (e.anchor === 'start' ? 0 : e.anchor === 'end' ? -1 : -0.5) * textWidth(text, e.bold) * e.size
        content +=
          'BT /' +
          (e.bold ? 'B' : 'R') +
          ' ' +
          fmt(e.size) +
          ' Tf ' +
          color(e.color) +
          ' rg ' +
          [x, y, y, fmt(-Math.cos(a)), pos(e.p)].join(' ') +
          ' Tm ' +
          fmt(offset) +
          ' 0 Td <' +
          winAnsi(text) +
          '> Tj ET\n'
      }
    }
    content += 'Q\n'
    const objects = [
      '<< /Type /Catalog /Pages 2 0 R >>',
      '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
      '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ' +
        fmt(this.width * ratio) +
        ' ' +
        fmt(this.height * ratio) +
        '] /Resources << /Font << /R 4 0 R /B 5 0 R >> >> /Contents 6 0 R >>',
      ...['Helvetica', 'Helvetica-Bold'].map(
        (font) => '<< /Type /Font /Subtype /Type1 /BaseFont /' + font + ' /Encoding /WinAnsiEncoding >>',
      ),
      '<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream',
    ]
    let pdf = '%PDF-1.4\n'
    const offsets: number[] = []
    objects.forEach((obj, i) => {
      offsets.push(pdf.length)
      pdf += i + 1 + ' 0 obj\n' + obj + '\nendobj\n'
    })
    const xref = pdf.length
    pdf +=
      'xref\n0 ' +
      (objects.length + 1) +
      '\n0000000000 65535 f \n' +
      offsets.map((n) => String(n).padStart(10, '0') + ' 00000 n \n').join('') +
      'trailer\n<< /Size ' +
      (objects.length + 1) +
      ' /Root 1 0 R >>\nstartxref\n' +
      xref +
      '\n%%EOF\n'
    return new Blob([pdf], { type: 'application/pdf' })
  }
}
const extra: Record<string, number> = {
  '–': 150,
  '—': 151,
  '’': 146,
  '‘': 145,
  '“': 147,
  '”': 148,
  '…': 133,
  '•': 149,
}
function winAnsi(s: string) {
  return Array.from(s)
    .map((ch) => {
      const n = ch.codePointAt(0)!
      const k = extra[ch] ?? (n >= 32 && n < 256 ? n : 63)
      return k.toString(16).padStart(2, '0')
    })
    .join('')
}
export const latin = (s: string) => !Array.from(s).some((c) => c.codePointAt(0)! > 255 && !extra[c])
export function textWidth(s: string, bold = false) {
  return Array.from(s).reduce(
    (sum, c) =>
      sum +
      ('ilI! ,.:;|'.includes(c)
        ? 0.26
        : 'MW@%'.includes(c)
          ? 0.9
          : /[A-Z]/.test(c)
            ? 0.685
            : 'frt()'.includes(c)
              ? 0.34
              : /[0-9]/.test(c)
                ? 0.556
                : bold
                  ? 0.59
                  : 0.54),
    0,
  )
}
