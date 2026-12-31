import { ArrowRight, BookOpen, Download, MousePointerClick } from 'lucide-react'
import { workshops, demonstrations } from './workshops'
import { ed } from './store'
import { featuredExamples, openExample } from './Examples'
import './workshop.css'

const pictures = import.meta.glob<string>(['./studio/starters/*.png', '!./studio/starters/*-apart.png'], {
  query: '?inline',
  eager: true,
  import: 'default',
})
export function WorkshopList({ print }: { print: boolean }) {
  const launch = (id: string) => {
    ed.draftStarter = 'workshop:' + id
    ed.draftText = undefined
    ed.show('agent')
  }
  return (
    <div className="workshops">
      <p className="course-intro">
        Make a change to an existing project. Start a fresh copy and check your work as you go. No agent or
        account needed.
      </p>
      <h3>Single-tool demos</h3>
      <div className="demo-choices">
        {demonstrations.map((d) => {
          const item = featuredExamples.find((e) => e.slug === d.id)!
          return (
            <button key={d.id} onClick={() => openExample(item, true)} title={d.goal}>
              <img src={item.image} alt="" />
              <strong>{d.title}</strong>
              <span>
                <MousePointerClick size={14} />
                {d.tool}
              </span>
            </button>
          )
        })}
      </div>
      <h3>Design changes</h3>
      {workshops.map((brief, i) => (
        <article key={brief.id}>
          <div>
            <img src={pictures['./studio/starters/' + brief.id + '.png']} alt="" />
            <div>
              <small>
                Workshop {i + 1} · {brief.tool}
              </small>
              <strong>{brief.title}</strong>
              <p>{brief.goal}</p>
            </div>
          </div>
          <div className="workshop-actions">
            <details>
              <summary>Before you start</summary>
              <p>{brief.predict}</p>
              <p>
                <b>After the edit</b> {brief.verify}
              </p>
              <p>
                <b>Explore further</b> {brief.challenge}
              </p>
            </details>
            <button
              className="soft"
              aria-label={'Start workshop · ' + brief.title}
              onClick={() => launch(brief.id)}
            >
              Start <ArrowRight size={15} />
            </button>
          </div>
        </article>
      ))}
      <p className="course-intro">
        Use Design review to compare revisions and prepare a submission. Demos and workshops give live feedback.
        They are separate from the 98 steps in Progress CSV.
      </p>
      {print && (
        <a className="guide-link" href="./guides/workshops/" target="_blank" rel="noopener">
          <BookOpen size={16} />
          Print workshop sheets
        </a>
      )}
      {print && (
        <p className="course-intro">
          In the project ZIP, open Scenes → Exercises to recover a plate, sculpt a grip or check shaft
          clearance.
        </p>
      )}
      {print && (
        <a className="guide-link" href="./guides/PlaneToPart-workshops.zip" download>
          <Download size={16} />
          Download project files (ZIP)
        </a>
      )}
    </div>
  )
}
