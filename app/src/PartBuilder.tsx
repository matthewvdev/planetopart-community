import { Activity, useState } from 'react'
import { Box, Cog, Bolt, PenLine } from 'lucide-react'
import { BinPanel } from './BinPanel'
import { MechanicalPanel } from './MechanicalPanel'
import { ed } from './store'
import { partFor, type BuilderTab } from './mechanicalRecords'
import type { Feature } from './model'
import './partBuilder.css'

const tabs = [
  ['bin', 'Bins', Box],
  ['gear', 'Gears', Cog],
  ['hardware', 'Hardware', Bolt],
] as const
export function PartBuilder() {
  const initial =
    ed.builderTab ||
    partFor(ed.doc)?.kind ||
    (ed.sel?.drill || ed.builderReference?.diameter ? 'hardware' : 'bin')
  const [tab, change] = useState<BuilderTab>(initial)
  const [visited, visit] = useState<BuilderTab[]>([initial])
  return (
    <>
      <div className="builder-tabs" role="group" aria-label="Part type">
        {tabs.map(([kind, text, Icon]) => (
          <button
            key={kind}
            aria-pressed={tab === kind}
            onClick={() => {
              if (!visited.includes(kind)) visit([...visited, kind])
              change(kind)
            }}
          >
            <Icon size={17} />
            {text}
          </button>
        ))}
      </div>
      {visited.map((kind) => (
        <Activity key={kind} mode={tab === kind ? 'visible' : 'hidden'}>
          {kind === 'bin' ? <BinPanel /> : <MechanicalPanel kind={kind} />}
        </Activity>
      ))}
    </>
  )
}
export function PartAction({ feature }: { feature: Feature }) {
  const record = partFor(ed.doc, feature.id)
  if (record)
    return (
      <button className="soft wide" onClick={() => ed.show('builder', record.kind)}>
        <PenLine size={15} />
        {record.kind === 'gear' ? 'Gear settings' : 'Hardware settings'}
      </button>
    )
  if (feature.drill && feature.drill.style !== 'sink' && !feature.hidden)
    return (
      <button className="soft wide" onClick={() => ed.show('builder', 'hardware')}>
        <Bolt size={15} />
        Fit hardware
      </button>
    )
  return null
}
