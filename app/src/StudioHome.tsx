import { OfflineStatus } from './offlineStatus'
import { labTitles } from './lessons'
import { useEffect, useRef } from 'react'
import {
  ArrowRight,
  Cable,
  Brush,
  ArrowUpRight,
  Box,
  ChevronRight,
  Check,
  GraduationCap,
  FileInput,
  FolderOpen,
  HardDrive,
  Play,
  MousePointerClick,
} from 'lucide-react'
import { sample } from './model'
import { ed } from './store'
import { importFile } from './FilePanel'
import { Difficulty, featuredExamples, openExample } from './Examples'
import { courses, courseFor } from './courseCatalog'
import { labKeys, isLab } from './tutorialPart'
import { bookmark, progress } from './lessonProgress'
import { buildProgress, savedLessons, numberOf, resume } from './tutorial'
import logo from './brand.svg?inline'
import modelArt from './studio/model.webp?inline'
import buildsArt from './studio/builds.webp?inline'
import practiceArt from './studio/practice.webp?inline'
import './studioHome.css'

function browse(tab: 'builds' | 'practice') {
  ed.learnTab = tab
  ed.show('learn')
}

const routes = [
  {
    id: 'model',
    label: 'Make a model',
    detail: 'Start with a blank workspace.',
    image: modelArt,
    start: () => ed.create(),
  },
  {
    id: 'builds',
    label: 'Guided builds',
    detail: 'Follow a step-by-step tutorial.',
    image: buildsArt,
    start: () => browse('builds'),
  },
  {
    id: 'practice',
    label: 'Skill practice',
    detail: 'Try one technique at a time.',
    image: practiceArt,
    start: () => browse('practice'),
  },
] as const

// Render a dimension line, pitch circles and a radius callout at the same
// scale as the three orthographic part renders.
function Drafting({ id }: { id: string }) {
  return (
    <svg
      className="drafting"
      aria-hidden="true"
      viewBox="0 0 480 240"
      fill="none"
      stroke="currentColor"
      strokeWidth="1"
    >
      {id === 'model' ? (
        <>
          <path d="M75 119 40 161 M298 199 269 238 M49 151l225 80" />
          <path d="m49 151 10 1-2 5z M274 231l-10-1 2-5z" fill="currentColor" />
          <text transform="translate(151 201) rotate(19.6)">116</text>
          <path d="M240 91V9m-6 6h12" strokeDasharray="4 4" />
        </>
      ) : id === 'builds' ? (
        <>
          <ellipse cx="130" cy="134" rx="82" ry="52" strokeDasharray="5 5" />
          <ellipse cx="295" cy="90" rx="140" ry="85" strokeDasharray="5 5" />
          <path d="M120 134h20m-10 -10v20m155 -54h20m-10 -10v20" />
        </>
      ) : (
        <>
          <path d="M225 80 303 26H389M157 174l-70 27H48" />
          <circle cx="225" cy="80" r="3" fill="currentColor" />
          <circle cx="157" cy="174" r="3" fill="currentColor" />
          <text x="322" y="20">
            Ø24
          </text>
        </>
      )}
    </svg>
  )
}

export function StudioHome() {
  const root = useRef<HTMLDivElement>(null)
  const showing = ed.panel === 'home'
  useEffect(() => {
    if (showing && !root.current?.contains(document.activeElement)) root.current?.focus({ preventScroll: true })
  }, [showing])
  const stats = progress()
  const totals = { builds: courses.length, practice: labKeys.length }
  const sessions = savedLessons()
  const recent = ed.library.slice(0, 3)
  const fresh =
    !recent.length ||
    (recent.length === 1 &&
      recent[0].name === 'Bearing mount' &&
      !ed.past.length &&
      !recent[0].paths?.length &&
      !recent[0].sheets?.length &&
      JSON.stringify(recent[0].features) === JSON.stringify(sample().features))
  return (
    <div
      ref={root}
      role="region"
      aria-label="PlaneToPart home"
      tabIndex={-1}
      className="studio-home"
      aria-hidden={!showing}
      inert={!showing}
    >
      <div className="studio-bar">
        <div className="studio-wrap">
          <button
            aria-label="PlaneToPart home"
            title="Home"
            className="studio-mark"
            onClick={() => {
              root.current?.scrollTo(0, 0)
              root.current?.focus({ preventScroll: true })
            }}
          >
            <img src={logo} alt="" />
            <b>
              PlaneTo<span>Part</span>
            </b>
          </button>
          <button
            className="studio-import"
            onClick={() => importFile()}
            aria-label="Open file"
            title="Open file"
          >
            <FileInput size={18} />
            <span>Open file</span>
          </button>
          <button
            className="studio-library"
            aria-label="My designs"
            title="My designs"
            onClick={() => ed.show('library')}
          >
            <FolderOpen size={18} />
            <span>My designs</span>
          </button>
        </div>
      </div>
      <div className="studio-wrap studio-page">
        <OfflineStatus />
        <h1>
          What would you like to <span>build?</span>
        </h1>
        <div className="studio-routes">
          {routes.map((r) => (
            <button
              key={r.id}
              className={'studio-route route-' + r.id}
              onClick={r.start}
              aria-label={r.label}
              aria-describedby={'studio-' + r.id}
            >
              <span className="studio-art">
                <span>
                  <img src={r.image} alt="" />
                  <Drafting id={r.id} />
                </span>
              </span>
              <span className="studio-caption">
                <strong>{r.label}</strong>
                <small>{r.detail}</small>
                <i>
                  <ArrowRight size={20} />
                </i>
                <span className="studio-progress" id={'studio-' + r.id}>
                  {r.id === 'model' ? (
                    <>
                      <HardDrive size={15} />
                      {ed.storage ? 'Autosaves on this device' : 'Storage limited. Export your work.'}
                    </>
                  ) : (
                    <>
                      <i aria-hidden="true">
                        <i style={{ width: (100 * stats[r.id]) / totals[r.id] + '%' }} />
                      </i>
                      <strong>
                        {stats[r.id]} / {totals[r.id]} complete
                      </strong>
                    </>
                  )}
                </span>
              </span>
            </button>
          ))}
        </div>
        <div className="studio-extra">
          <button className="studio-agent" aria-label="Connect agent" onClick={() => ed.show('agent')}>
            <span className="extra-symbol">
              <Cable size={22} />
            </span>
            <span>
              <strong>Start with AI</strong>
              <small>Connect an agent with MCP. Keep each part editable.</small>
            </span>
            <ArrowRight size={17} />
          </button>
          <button className="studio-sculpt" aria-label="Sculpt by hand" onClick={() => ed.startSculpt()}>
            <span className="extra-symbol">
              <Brush size={22} />
            </span>
            <span>
              <strong>Sculpt by hand</strong>
              <small>Shape a 3D form with a mouse, pen or touch.</small>
            </span>
            <ArrowRight size={17} />
          </button>
        </div>
        {(stats.temporary || !ed.storage) && (
          <p role="status">Storage limited. Progress may only last this session.</p>
        )}
        <div className={'studio-bottom' + (fresh ? ' is-empty' : '')}>
          <section>
            <div className="studio-section-head">
              <h2>Projects &amp; tutorials</h2>
              <button onClick={() => ed.show('examples')} aria-label="View all example projects">
                View all <ArrowUpRight size={16} />
              </button>
            </div>
            <div className="studio-samples">
              {featuredExamples.map((item) => {
                const course = courses.find((c) => c.id === item.slug)
                const saved = sessions.get(item.slug)
                const build = course && buildProgress(course, saved)
                const label =
                  saved && course
                    ? 'Resume ' + numberOf(saved.task) + '/' + course.steps.length
                    : build?.complete
                      ? 'Replay'
                      : build?.passed
                        ? 'Continue'
                        : 'Tutorial'
                return (
                  <div key={item.slug} className="studio-sample">
                    <button
                      className="sample-model"
                      aria-label={item.name}
                      aria-description={item.level + ' · Open an editable copy · ' + item.note}
                      title={'Open ' + item.name + ' · ' + item.note}
                      onClick={() => openExample(item)}
                    >
                      <img src={item.image} alt="" />
                      <strong>{item.name}</strong>
                      <Difficulty level={item.level!} />
                    </button>
                    <div className="sample-actions">
                      <button
                        className="sample-demo"
                        aria-label={item.name + ' demo'}
                        title={item.note}
                        onClick={() => openExample(item, true)}
                      >
                        <MousePointerClick size={16} />
                        Demo
                      </button>
                      {course && build && (
                        <button
                          className={'sample-lesson' + (build.complete ? ' finished' : '')}
                          aria-label={item.name + ' tutorial · ' + (label === 'Tutorial' ? 'Start' : label)}
                          title={
                            course.title +
                            ' · ' +
                            build.passed +
                            ' of ' +
                            course.steps.length +
                            ' steps complete'
                          }
                          onClick={build.launch}
                        >
                          {build.complete ? (
                            <Check size={16} />
                          ) : saved ? (
                            <Play size={15} />
                          ) : (
                            <GraduationCap size={17} />
                          )}
                          {label}
                        </button>
                      )}
                    </div>
                  </div>
                )
              })}
            </div>
          </section>
          <section className="studio-history">
            <div className="studio-section-head">
              <h2>Recent designs</h2>
              <button onClick={() => ed.show('library')} aria-label="View all designs">
                View all <ArrowUpRight size={16} />
              </button>
            </div>
            <div className="studio-recents">
              {fresh ? (
                <div className="studio-empty">
                  <FolderOpen size={30} />
                  <strong>No recent designs yet</strong>
                  <p>Projects you start or open on this device will appear here.</p>
                </div>
              ) : (
                recent.map((d) => {
                  const saved = ed.tutorial?.id === d.id ? ed.tutorial : bookmark(d.id)
                  const course = saved && courseFor(saved.task)
                  const count = d.features.length + (d.paths?.length || 0)
                  const detail =
                    saved && isLab(saved.task)
                      ? 'Practice · ' + labTitles[saved.task]
                      : saved && course
                        ? 'Tutorial · Step ' + numberOf(saved.task) + ' of ' + course.steps.length
                        : count +
                          (count === 1 ? ' item' : ' items') +
                          ' · ' +
                          new Date(d.modified).toLocaleDateString()
                  return (
                    <button
                      key={d.id}
                      title={(saved ? 'Resume ' : 'Open ') + d.name}
                      onClick={() => (saved ? resume(saved) : d.id === ed.doc.id ? ed.show(null) : ed.open(d))}
                    >
                      <i>{saved ? <Play size={17} /> : <Box size={19} />}</i>
                      <span>
                        <strong>{d.name}</strong>
                        <small>{detail}</small>
                      </span>
                      {saved && <small>Resume</small>}
                      <ChevronRight size={16} />
                    </button>
                  )
                })
              )}
            </div>
          </section>
        </div>
        {ed.status && (
          <div role="status" className="studio-notice">
            {ed.status}
          </div>
        )}
      </div>
    </div>
  )
}
