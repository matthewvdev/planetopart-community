import { offerDemo } from './ExampleDemo'
import { ed } from './store'
import { frameWatch } from './watchView'
import watchImage from '../examples/cards/11-Watch.jpg?inline'
import watchProject from '../examples/files/11-Watch.planetopart?raw'
import { sample, readDrawing } from './model'
import mount from '../examples/cards/00-Bearing.jpg?inline'
import overlap from '../examples/cards/01-Overlap.jpg?inline'
import bracket from '../examples/cards/02-Angle-bracket.jpg?inline'
import v8Image from '../examples/cards/10-V8.jpg?inline'
import v8Project from '../examples/files/10-V8.planetopart?raw'
import shapes from '../examples/files/01-Overlap.planetopart?raw'
import angle from '../examples/files/02-Angle-bracket.planetopart?raw'
import enclosure from '../examples/files/03-Enclosure.planetopart?raw'
import guide from '../examples/cards/04-Guide.jpg?inline'
import assembled from '../examples/cards/05-Assembled.jpg?inline'
import apart from '../examples/files/04-Guide.planetopart?raw'
import seated from '../examples/files/05-Assembled.planetopart?raw'
import flange from '../examples/cards/06-Flange.jpg?inline'
import controller from '../examples/cards/08-Controller.jpg?inline'
import project from '../examples/files/08-Controller.planetopart?raw'
import indexed from '../examples/cards/07-Indexed.jpg?inline'
import flangeProject from '../examples/artwork/Flange and washer.planetopart?raw'
import markProject from '../examples/artwork/Indexed bearing.planetopart?raw'
import plate from '../examples/cards/09-Plate.jpg?inline'
import plateProject from '../examples/artwork/Mounting plate.planetopart?raw'
export const examples = [
  {
    slug: 'controller',
    name: 'Desktop controller',
    level: 'Easy',
    image: controller,
    note: 'Raise the volume dial',
    source: project,
  },
  {
    slug: 'watch',
    name: 'Mechanical wristwatch',
    level: 'Medium',
    image: watchImage,
    note: 'Adjust the hour markers',
    source: watchProject,
  },
  {
    slug: 'v8',
    name: 'V8 engine',
    level: 'Hard',
    image: v8Image,
    note: 'Look inside a piston bank',
    source: v8Project,
  },
  { slug: 'bracket', name: 'Angle bracket', image: bracket, note: 'Edit the shaft opening', source: angle },
  { slug: 'overlap', name: 'Overlap study', image: overlap, note: 'Intersect and subtract', source: shapes },
  { slug: 'bearing', name: 'Bearing mount', image: mount, note: 'Chamfer and patterns' },
  { slug: 'guide', name: 'Angled guide', image: guide, note: 'Align two circular rims', source: apart },
  { slug: 'assembled', name: 'Seated pin', image: assembled, note: 'Check fit and contact', source: seated },
  {
    slug: 'flange',
    name: 'Flange and washer',
    image: flange,
    note: 'Extrude two SVG fills',
    source: flangeProject,
  },
  {
    slug: 'indexed',
    name: 'Indexed bearing',
    image: indexed,
    note: 'Engrave a direction mark',
    source: markProject,
  },
  {
    slug: 'plate',
    name: 'Mounting plate',
    image: plate,
    note: 'Adjust the hole spacing',
    source: plateProject,
  },
]
export const featuredExamples = examples.filter((item) => item.level)

export function Difficulty({ level }: { level: string }) {
  return <span className={'example-difficulty ' + level.toLowerCase()}>{level}</span>
}

// Only ready-made examples are accepted. Never evaluate a remote file or an
// arbitrary program from a link. Each launch gets a new ID and keeps the library.
export function landingProject() {
  const url = new URL(location.href)
  const demo = url.searchParams.get('demo')
  const requested = demo || url.searchParams.get('example')
  // Offline classroom links can launch exactly the same three built-in
  // examples as the Home cards. File launches never accept a supplied model.
  const classroom = location.protocol === 'file:' && featuredExamples.some((item) => item.slug === requested)
  if (!classroom && !['https:', 'http:'].includes(location.protocol)) return
  // Preserve the existing website's direct link without featuring this legacy sample.
  const item =
    requested === 'enclosure' ? { source: enclosure } : examples.find((entry) => entry.slug === requested)
  const blank = url.searchParams.get('new') === '1'
  if (!item && !blank) return
  const height = Number(url.searchParams.get('height'))
  const doc = item ? (item.source ? readDrawing(JSON.parse(item.source)) : sample()) : undefined
  if (doc && requested === 'bearing' && Number.isInteger(height) && height >= 4 && height <= 30) {
    for (const f of doc.features) {
      if (f.id === 'boss') f.h = height
    }
  }
  const clean = () => {
    for (const key of ['new', 'example', 'height', 'demo']) url.searchParams.delete(key)
    try {
      history.replaceState(history.state, '', url.pathname + url.search + url.hash)
    } catch {
      // In an embedded view history can be restricted. Preserve the design regardless.
    }
  }
  return {
    demo: requested,
    startDemo: !!demo,
    design: doc || ('new' as const),
    clean,
    frame: requested === 'watch' ? frameWatch : undefined,
  }
}
export function openExample({ slug, source }: (typeof examples)[number], startDemo = false) {
  ed.open(source ? readDrawing(JSON.parse(source)) : sample())
  if (slug === 'watch') frameWatch()
  else ed.stage?.fit()
  offerDemo(slug, startDemo)
}
export function Examples() {
  return (
    <>
      <p>Choose a model to open an editable copy.</p>
      <div className="example-grid">
        {examples.map((item) => {
          const { name, image, note } = item
          return (
            <button
              key={name}
              aria-label={name}
              aria-description={item.level}
              onClick={() => openExample(item)}
            >
              <span>
                <img src={image} alt="" />
              </span>
              <strong>{name}</strong>
              <small>{note}</small>
              {item.level && <Difficulty level={item.level} />}
            </button>
          )
        })}
      </div>
    </>
  )
}
