import { sample } from '../src/model.ts'
import { holeSeats } from '../src/partPlacement.ts'
import { mechanicalChange } from '../src/mechanical.ts'

/** Use the actual editable bearing mount and the same placement as Part builder. */
export function fastenerExample() {
  const doc = sample()
  const seats = holeSeats(
    doc,
    doc.features.find((f) => f.id === 'holes'),
  )
  if (seats.length !== 4) throw Error('The example needs all four mounting holes.')
  const part = { kind: 'hardware', spec: { kind: 'socket', size: 8, length: 16 } }
  return {
    ...doc,
    ...mechanicalChange(doc, part, seats, 0),
    name: 'Bearing mount · M8 hardware',
    id: 'ptp-preview18-fasteners',
  }
}
