import { test } from 'node:test'
import assert from 'node:assert/strict'
import { commandMatches, itemSearchInfo, type SearchEntry } from '../src/commandMatch.ts'

const items: SearchEntry[] = [
  { name: 'Hole', category: 'Shape', keywords: 'drill bore counterbore', need: 'Pick a face' },
  { name: 'Fillet', category: 'Shape', keywords: 'round edge soften' },
  { name: 'Chamfer', category: 'Shape', keywords: 'bevel edge', suggested: 20 },
  {
    name: 'Edge profile',
    category: 'Shape',
    keywords: 'fillet chamfer unequal distance angle variable radius',
  },
  { name: 'Básé-plate 15', category: 'Body', item: true },
  { name: 'End 101', category: 'Body', item: true },
]
const search = (q: string) => commandMatches(items, q).map((x) => x.name)
test('Ranks suggested actions while retaining unavailable tools with context', () => {
  assert.equal(search('')[0], 'Chamfer')
  assert.equal(search('').at(-1), 'Hole')
  assert.equal(search('BORE')[0], 'Hole')
  assert.equal(search('Edge')[0], 'Edge profile')
})
test('Exact names lead synonyms, multiple words, accents and common typos work', () => {
  assert.deepEqual(search('fillet'), ['Fillet', 'Edge profile'])
  assert.equal(search('round')[0], 'Fillet')
  assert.equal(search('bevel')[0], 'Chamfer')
  assert.equal(search('angle chamf')[0], 'Edge profile')
  assert.equal(search('BASE plate')[0], 'Básé-plate 15')
  for (const t of ['chamfr', 'chamfre', 'chammfer', 'chamfar']) assert.equal(search(t)[0], 'Chamfer')
  assert.deepEqual(search('End 102'), [])
  assert.deepEqual(search('base plate 16'), [])
  assert.deepEqual(search('radius round'), [])
})

test('Repeated part names are qualified by the correct owner and orientation', () => {
  const parts = [
    { id: 'a', body: 'a', op: 'new', h: 6, name: 'R · Front tire', hidden: false },
    { id: 'b', body: 'b', op: 'new', h: 6, name: 'LH · Rear tyre', hidden: false },
    { id: 'c', body: 'a', op: 'cut', h: 9, name: 'Spoke window 6', hidden: false },
    { id: 'd', body: 'b', op: 'cut', h: 9, name: 'Spoke window 6', hidden: false },
    { id: 'e', body: 'b', op: 'cut', h: 9, name: 'Spoke window 6', hidden: false },
    { id: 'f', body: 'a', op: 'cut', h: 9, name: 'Spoke window 7', hidden: true },
  ] as const
  const info = itemSearchInfo([...parts])
  const candidates = parts.map(({ id, name }, i) => ({ ...info[i], id, name, category: 'Item', item: true }))
  const find = (q: string) => commandMatches(candidates, q).map((x) => x.id)
  assert.equal(find('right front tyre')[0], 'a')
  assert.deepEqual(find('right window 6'), ['c'])
  assert.deepEqual(find('back left tire spoke'), ['d', 'e'])
  assert.ok(info[2].hint.includes('Front tire'))
  assert.notEqual(info[3].hint, info[4].hint)
  assert.match(info[5].hint, /Hidden/)
})
