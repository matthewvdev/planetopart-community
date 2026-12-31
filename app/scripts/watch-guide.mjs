// Dimensions match the learner's watch. The 231-feature gallery example is a
// different design, so illustrate the actual results of these exercises.
export const watchChapters = [
  [0, 'Case and dial', 'Ø42 mm case · 6 mm high', 'Ø36 mm pocket · 2 mm deep', 'Ø35.6 mm dial · 0.6 mm high'],
  [
    5,
    'Open-heart window',
    'Window center (0, −7.5)',
    'Ø8.4 mm opening · Ø7.8 mm wheel',
    '6 holes at a radius of 2.4 mm',
  ],
  [11, 'Hour and minute marks', '12 bars · 30° apart', '60 minute dots · 6° apart', 'Pattern center (0, 0)'],
  [15, 'Hands and pivot', 'Short hand · +55°', 'Long hand · −60°', 'Ø2.6 mm pivot cap'],
  [20, 'Crown and lugs', 'Ø5 mm crown · YZ plane', '3 × 8 mm lug · XY plane', 'Mirror about both centerlines'],
  [23, 'Strap and sizing holes', '18 × 38 mm strap', 'Ø3 mm sizing holes', '7 mm spacing down the band'],
]
function circle(x, y, r, fill) {
  return `<circle cx="${x}" cy="${y}" r="${r}" fill="${fill}"/>`
}
function repeat(count, svg) {
  return Array.from({ length: count }, (_, i) => `<g transform="rotate(${(i * 360) / count})">${svg}</g>`).join(
    '',
  )
}
export function watchDiagram(chapter, wide = false) {
  const gold = '#e7aa6d',
    white = '#f7f2dc',
    ink = '#153753',
    show = chapter === 5
  const lugs = [-12, 9]
    .flatMap((x) =>
      [-25, 17].map(
        (y) =>
          `<rect x="${x}" y="${y}" width="3" height="8" fill="${gold}" stroke="#ac663e" stroke-width=".2"/>`,
      ),
    )
    .join('')
  const watch = [
    show
      ? `<rect x="-9" y="-59" width="18" height="118" rx=".4" fill="#723d2b"/>${[-40, -47, -54].map((y) => circle(0, -y, 1.5, '#f2f7ff')).join('')}`
      : '',
    chapter >= 4 ? lugs + `<rect x="20.5" y="-2.5" width="3.5" height="5" fill="#be794b"/>` : '',
    circle(0, 0, 21, '#aa6942'),
    circle(0, 0, 20.65, '#ffd299'),
    circle(0, 0, 20.2, gold),
    circle(0, 0, 18, '#744526'),
    circle(0, 0, 17.8, chapter === 0 ? '#c7dbef' : ink),
    chapter >= 1
      ? `<g transform="translate(0 7.5)">${circle(0, 0, 4.2, '#030e21')}${circle(0, 0, 3.9, gold)}${repeat(6, circle(0, -2.4, 0.8, ink))}${circle(0, 0, 0.8, '#bd224a')}</g>`
      : '',
    chapter >= 2
      ? repeat(12, '<rect x="-.6" y="-16.1" width="1.2" height="3.2" fill="' + gold + '"/>') +
        repeat(60, circle(0, -16.9, 0.3, white))
      : '',
    chapter >= 3
      ? `<rect x="-.9" y="-10" width="1.8" height="10" fill="${gold}" transform="rotate(-55)"/><rect x="-.5" y="-14" width="1" height="14" fill="${white}" transform="rotate(60)"/>${circle(0, 0, 1.3, gold)}`
      : '',
  ].join('')
  const box = wide ? '-35 -24 70 48' : show ? '-62 -61 124 122' : '-27 -27 54 54'
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${box}"><defs><pattern id="grid" width="4" height="4" patternUnits="userSpaceOnUse"><path d="M0 4V0H4" stroke="#d5e1f3" stroke-width=".1" fill="none"/></pattern></defs><rect x="-70" y="-70" width="140" height="140" fill="#f2f7ff"/><rect x="-70" y="-70" width="140" height="140" fill="url(#grid)"/><g transform="rotate(${wide ? -24 : 0})">${watch}</g></svg>`
  return 'data:image/svg+xml;base64,' + Buffer.from(svg).toString('base64')
}
