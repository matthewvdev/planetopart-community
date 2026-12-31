import practiceSVG from '../examples/artwork/Direction marker.svg?raw'
import { completed, progress } from './lessonProgress'
import { allTasks, chapters as projectChapters, searchLessons, progressCsv } from './curriculum'
import { challenges, checks } from './lessonNotes'
import { courseFor, courses, guidedStep, sequence, type Course } from './courseCatalog'
import gears from './studio/builds.webp?inline'
import tag from './studio/tag.webp?inline'
import tray from './studio/tray.webp?inline'
import spacer from './studio/spacer.webp?inline'
import { tutorialCue } from './lessonGuide'
import { TutorialPointer } from './TutorialPointer'
import { LockKeyhole, MousePointer2 as PointerIcon } from 'lucide-react'
import watch from '../examples/cards/11-Watch.jpg?inline'
import v8 from '../examples/cards/10-V8.jpg?inline'
import controller from '../examples/cards/08-Controller.jpg?inline'
import { useState, useEffect, useRef } from 'react'
import {
  ArrowRight,
  Search,
  Download,
  CircleHelp,
  Target,
  Check,
  ChevronLeft,
  ChevronRight,
  ChevronDown,
  ChevronUp,
  GraduationCap,
  Lightbulb,
  ListOrdered,
  Pause,
  Play,
  RotateCcw,
  Triangle,
  BookOpen,
  Combine,
  Copy,
  ArrowUpRight,
  X,
} from 'lucide-react'
import { ed } from './store'
import {
  activeLesson,
  done,
  end,
  exercise,
  nextStep,
  numberOf,
  pause,
  recentLesson,
  savedLessons,
  buildProgress,
  resume,
  shrink,
  stepTo,
} from './tutorial'
import { isLab, labKeys, type Task, type Session } from './tutorialPart'
import { featuredExamples, openExample } from './Examples'
import { lesson, titles, labTitles } from './lessons'
import { TriangleFilm } from './TriangleFilm'
import './tutorial.css'
import './guide.css'
import './learning.css'
import { WorkshopList } from './WorkshopList'
const previews = import.meta.glob<string>('./studio/chapters/*.png', {
  query: '?inline',
  eager: true,
  import: 'default',
})
const previewOf = (first: Task) => previews['./studio/chapters/' + first + '.png']
const labNotes = {
  combine: 'Compare Union, Subtract and Intersect',
  edge: 'Chamfer and fillet with one handle',
  plane: 'Save a workplane tilted by 25°',
  rules: 'Lock one side at 31 mm',
  loft: 'Blend a rectangle into a circle',
  turn: 'Spin a sketch around an axis',
  align: 'Seat a pin in a bore',
  fit: 'Test a 0.25 mm clearance',
  art: 'Recess a supplied vector arrow',
  split: 'Keep both sides of a section',
  variables: 'Drive width with a pitch formula',
  offset: 'Create an inset outline',
  text: 'Keep letters and their openings editable',
  ring: 'Leave a solid center in a round pocket',
  spacing: 'Move two holes 5 mm farther apart',
}
const pictures = { gears, tag, tray, spacer, controller, watch, v8 }
const printGuides = import.meta.env.MODE === 'production' && ['http:', 'https:'].includes(location.protocol)
function ProjectChapters({ course }: { course: Course }) {
  const rows = projectChapters(course)
  const controller = course.id === 'controller'
  const item = featuredExamples.find((e) => e.slug === course.id)
  if (!item) return null
  return (
    <details className={controller ? 'controller-chapters project-chapters' : 'project-chapters'}>
      <summary>
        {controller
          ? 'Controller chapters, video and finished model'
          : rows.length + ' chapters and finished model'}{' '}
        <ChevronDown size={16} />
      </summary>
      <div className="course-hero">
        <div>
          <div className="course-kicker">
            <GraduationCap size={16} />
            {course.steps.length} steps · {rows.length} chapters
          </div>
          <h2>{course.title}</h2>
          <p>
            {controller
              ? 'Practice three ways to pull the same triangle. Finish with a drawing and an editable project.'
              : course.id === 'watch'
                ? 'Build a display watch from a circle. The gallery copy has extra details you can explore.'
                : 'Complete unfinished parts of a static assembly. Each chapter brings its own editable starting parts.'}
          </p>
        </div>
        <button
          className="course-image"
          onClick={() => (controller ? exercise('finished') : openExample(item))}
          aria-label={'Open finished ' + (controller ? 'controller' : course.title)}
        >
          <img src={item.image} alt={item.name} />
          <span>
            Finished model <ArrowUpRight size={14} />
          </span>
        </button>
      </div>
      <div className="course-choices">
        <button className="primary" onClick={() => exercise(course.steps[0])}>
          <Play size={15} />
          {controller ? 'Start from scratch' : 'Start at step 1'}
        </button>
        {controller && (
          <button className="soft" onClick={() => exercise('triangle')}>
            <Triangle size={15} />
            Jump to triangle
          </button>
        )}
        {!controller && printGuides && (
          <a className="guide-link" href={'./guides/' + course.id + '/'} target="_blank" rel="noopener">
            <BookOpen size={16} />
            Print guide
          </a>
        )}
      </div>
      {controller && <TriangleFilm />}
      <div className="course-intro">
        <Copy size={15} />
        Each chapter opens in a new practice copy.
      </div>
      <div className="course-sections">
        {rows.map(({ first, title, note, start, end, tasks }, i) => {
          const passed = tasks.filter(completed).length
          return (
            <button
              key={first}
              onClick={() => exercise(first)}
              aria-label={'Start chapter ' + (i + 1) + ' · ' + title}
            >
              <img className="chapter-progress-art" alt="" src={previewOf(first)} />
              <span>
                <strong>{title}</strong>
                <small>{note}</small>
                {!!passed && (
                  <small className="learn-done">
                    {passed} of {tasks.length} complete
                  </small>
                )}
              </span>
              <small className="course-steps">
                {start + 1}–{end}
              </small>
              <ChevronRight size={16} />
            </button>
          )
        })}
      </div>
    </details>
  )
}
function Matches({ query, unfinished }: { query: string; unfinished: boolean }) {
  const results = searchLessons(query, unfinished ? allTasks.filter((t) => !completed(t)) : allTasks)
  return (
    <div className="lesson-matches">
      <p role="status" className="course-intro">
        {results.length
          ? results.length +
            ' matching ' +
            (results.length === 1 ? 'lesson' : 'lessons') +
            ' across builds and practice. Each opens in a new copy.'
          : 'No matches. Try a tool like Fillet, a part like piston or a dimension.'}
      </p>
      {results.map(({ course, task }) => (
        <button key={task} onClick={() => exercise(task)}>
          <span>
            <small>{course ? course.title + ' · Step ' + numberOf(task) : 'Skill practice'}</small>
            <strong>{titles[task]}</strong>
            <small>{lesson(task).instruction}</small>
          </span>
          {completed(task) ? <Check aria-label="Complete" size={16} /> : <ChevronRight size={16} />}
        </button>
      ))}
    </div>
  )
}
function BuildRow({ course, saved }: { course: Course; saved?: Session }) {
  const { passed, complete, launch } = buildProgress(course, saved)
  return (
    <div className="course-entry">
      <button className="build-row" onClick={launch}>
        <img src={pictures[course.id]} alt="" />
        <span>
          <strong>{course.title}</strong>
          <small>{course.description}</small>
          <small className={complete ? 'learn-done' : 'learn-state'}>
            {complete ? (
              <>
                <Check size={14} />
                Complete
              </>
            ) : passed ? (
              passed + ' / ' + course.steps.length + ' steps complete'
            ) : (
              course.steps.length + ' steps'
            )}
            {' · '}
            {saved
              ? 'Resume step ' + numberOf(saved.task)
              : complete
                ? 'Build again'
                : passed
                  ? 'Continue'
                  : 'Start'}
          </small>
        </span>
        <ChevronRight size={17} />
      </button>
      {passed > 0 && !complete && (
        <div className="build-meter" aria-hidden="true">
          <i style={{ width: (100 * passed) / course.steps.length + '%' }} />
        </div>
      )}
      <ProjectChapters course={course} />
      {saved && (
        <button className="course-restart" onClick={() => exercise(course.steps[0])}>
          Start a new copy
        </button>
      )}
    </div>
  )
}
export function Learn({ save }: { save: (blob: Blob, name: string) => Promise<void> }) {
  const [workshop, work] = useState(ed.learnTab === 'workshops')
  const [query, search] = useState('')
  const [report, announce] = useState('')
  const download = async () => {
    try {
      await save(
        new Blob([progressCsv(completed)], { type: 'text/csv;charset=utf-8' }),
        'PlaneToPart progress.csv',
      )
      announce('Progress CSV prepared. It includes lesson titles and completion on this device.')
    } catch {
      announce('Could not save progress. Check device storage and try again.')
    }
  }
  const last = recentLesson()
  const result = ed.lessonResult
  const [labs, tab] = useState(
    ed.learnTab ? ed.learnTab === 'practice' : result ? isLab(result) : !!last && isLab(last.task),
  )
  const [unfinished, filter] = useState(false)
  const stats = progress()
  const saved = savedLessons()
  const recent = recentLesson(labs)
  const savedName = recent && ed.library.find((d) => d.id === recent.id)?.name
  const finishedCourse = result && courseFor(result)
  const challenge =
    result && (isLab(result) ? challenges[result] : finishedCourse && challenges[finishedCourse.id])
  const missing = finishedCourse?.steps.find((t) => !completed(t))
  const earlier =
    recent && result && (finishedCourse ? courseFor(recent.task) === finishedCourse : recent.task === result)
  const count = labs ? stats.practice : stats.builds
  const total = labs ? labKeys.length : courses.length
  return (
    <div className="course">
      {result && (
        <section className="course-result" role="status">
          <div>
            <Check size={19} />
            <strong>{missing ? titles[result] : (finishedCourse?.title ?? titles[result])} · complete</strong>
          </div>
          <p>
            {missing ? (
              'You skipped some steps. Complete the remaining steps to finish ' + finishedCourse!.title + '.'
            ) : (
              <>
                <b>Try it on your own. </b>
                {challenge}
              </>
            )}
          </p>
          {missing && (
            <button className="primary" onClick={() => exercise(missing)}>
              Go to step {numberOf(missing)}
            </button>
          )}
          <button className="primary" onClick={() => ed.show(null)}>
            Keep editing
          </button>
          <button className="soft" onClick={() => ed.show('export')}>
            Export model
          </button>
        </section>
      )}
      <div className="course-tabs">
        <button
          aria-pressed={!labs && !workshop}
          onClick={() => {
            work(false)
            tab(false)
            search('')
          }}
        >
          <BookOpen size={17} />
          Guided builds
        </button>
        <button
          aria-pressed={labs && !workshop}
          onClick={() => {
            work(false)
            tab(true)
            search('')
          }}
        >
          <Combine size={17} />
          Skill practice
        </button>
        <button
          aria-pressed={workshop}
          onClick={() => {
            work(true)
            search('')
          }}
        >
          <GraduationCap size={17} />
          Workshops
        </button>
      </div>
      {workshop ? (
        <WorkshopList print={printGuides} />
      ) : (
        <>
          <label className="lesson-search">
            <Search size={17} />
            <input
              type="search"
              maxLength={72}
              aria-label="Find a tutorial or tool"
              placeholder="Search all steps and tools"
              value={query}
              onChange={(e) => search(e.target.value)}
            />
            {query && (
              <button type="button" aria-label="Clear tutorial search" onClick={() => search('')}>
                <X size={15} />
              </button>
            )}
          </label>
          <div className="learn-filter">
            <span>
              {count} of {total} complete
            </span>
            <label>
              <input type="checkbox" checked={unfinished} onChange={(e) => filter(e.target.checked)} />
              Unfinished only
            </label>
          </div>
          {stats.temporary && (
            <p role="status">Progress is available for this session only. Storage is limited.</p>
          )}
          {!query.trim() &&
            recent &&
            (!unfinished || !(courseFor(recent.task)?.steps.every(completed) ?? completed(recent.task))) && (
              <button className="course-resume" onClick={() => resume(recent)}>
                <Play size={16} />
                <span>
                  <strong>
                    {earlier
                      ? 'Resume earlier copy'
                      : guidedStep(recent.task)
                        ? 'Resume step ' + numberOf(recent.task)
                        : 'Resume practice'}
                  </strong>
                  {titles[recent.task]}
                  {savedName && <small>{savedName}</small>}
                </span>
                <ChevronRight size={17} />
              </button>
            )}
          {query.trim() ? (
            <Matches query={query} unfinished={unfinished} />
          ) : unfinished && count === total ? (
            <p>
              All {total} {labs ? 'exercises' : 'builds'} complete.
            </p>
          ) : labs ? (
            <>
              <p className="course-intro">
                Practice one technique on a working part. Each exercise has its own design.
              </p>
              <div className="course-labs">
                {labKeys
                  .filter((k) => !unfinished || !completed(k))
                  .map((k) => {
                    const copy = saved.get(k)
                    return (
                      <button key={k} onClick={() => (copy ? resume(copy) : exercise(k))}>
                        <span>
                          <strong>{labTitles[k]}</strong>
                          <small>{labNotes[k]}</small>
                          <small className={completed(k) ? 'learn-done' : 'learn-state'}>
                            {completed(k) ? (
                              <>
                                <Check size={14} />
                                Complete
                              </>
                            ) : copy ? (
                              'In progress'
                            ) : (
                              'Not started'
                            )}{' '}
                            · {copy ? 'Resume' : completed(k) ? 'Try again' : 'Start'}
                          </small>
                        </span>
                        <ChevronRight size={16} />
                      </button>
                    )
                  })}
              </div>
            </>
          ) : (
            <>
              <p className="course-intro">
                New to CAD? Start with the key tag. Choose Next after each check to save your progress.
              </p>
              <div className="build-list">
                {courses
                  .filter((c) => !unfinished || !c.steps.every(completed))
                  .map((c) => (
                    <BuildRow key={c.id} course={c} saved={saved.get(c.id)} />
                  ))}
              </div>
              <button
                className="course-more"
                onClick={() => {
                  tab(true)
                  search('')
                }}
              >
                Try {labKeys.length} more tools <ArrowRight size={16} />
              </button>
            </>
          )}
        </>
      )}
      <div className="learn-record">
        <button onClick={download} title="Save completion for every lesson on this device">
          <Download size={16} />
          Progress CSV
        </button>
        {printGuides && (
          <a
            href={labs && !workshop ? './guides/practice/' : './guides/'}
            className="guide-link"
            target="_blank"
            rel="noopener"
          >
            <BookOpen size={16} />
            {labs && !workshop ? 'Practice guide' : 'Print guides'}
          </a>
        )}
      </div>
      <small className="learn-storage" role="status">
        {report || 'Progress stays on this device. The CSV contains lesson names and completion only.'}
      </small>
    </div>
  )
}

type View = 'hint' | 'list' | undefined
function Step({ task, arrows, toggleArrows }: { task: Task; arrows: boolean; toggleArrows: () => void }) {
  const [view, set] = useState<View>()
  const pop = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!view) return
    const trigger = document.activeElement
    const escape = (e: KeyboardEvent) => {
      if (e.key !== 'Escape' || ed.panel) return
      e.preventDefault()
      set(undefined)
      if (trigger instanceof HTMLElement) trigger.focus({ preventScroll: true })
    }
    const el = pop.current
    if (el) {
      el.scrollTop = 0
      const current = el.querySelector<HTMLElement>('[aria-current="step"]')
      if (current && current.offsetTop > el.clientHeight - 56)
        el.scrollTop = Math.max(0, current.offsetTop - el.clientHeight / 2)
    }
    window.addEventListener('keydown', escape, true)
    return () => window.removeEventListener('keydown', escape, true)
  }, [view])
  const session = activeLesson()!
  const guided = guidedStep(task)
  const route = sequence(task)
  const position = numberOf(task)
  const index = position - 1
  const content = lesson(task)
  const [skill, question, answer] = checks[task]
  const chapter =
    view === 'hint' && guided
      ? projectChapters(courseFor(task)!).find((row) => row.tasks.some((t) => t === task))
      : undefined
  const checked = done(task)
  const toggle = (kind: View) => set(view === kind ? undefined : kind)
  const next = guided ? nextStep(task) : undefined
  const icon = (title: string, action: () => void, child: React.ReactNode, active?: boolean) => (
    <button className="coach-icon" aria-label={title} title={title} onClick={action} aria-expanded={active}>
      {child}
    </button>
  )
  const progress = guided ? position + ' / ' + route.length : 'Practice'
  const go = () => (next ? stepTo(next) : end())
  const cue = tutorialCue(task, checked, content)
  const progressText = guided ? 'Step ' + position + ' of ' + route.length : 'Practice'
  const ready =
    task === 'bevel'
      ? 'The 2 mm chamfer covers the entire top rim.'
      : task === 'round'
        ? 'The dial has a 2 mm rounded rim.'
        : content.success
  const success = next
    ? task === 'outline'
      ? '110 × 70 mm rectangle complete. Choose Next to raise it.'
      : /\bnext\b/i.test(ready)
        ? ready
        : ready + ' Choose Next.'
    : ready + ' Choose Finish.'
  const message = checked
    ? ed.compact && ed.sideOpen && !ed.panel
      ? 'Close Items and properties, then choose ' + (next ? 'Next.' : 'Finish.')
      : success
    : cue.text || content.instruction
  const changesKey = [task, cue.targets.join('|'), message].join('/')
  const showGuide = arrows && !view && ed.panel !== 'learn'

  if (session.compact)
    return (
      <section
        inert={ed.panel === 'learn'}
        className="coach folded"
        aria-label="Tutorial"
      >
        <button className="coach-expand" onClick={shrink}>
          <GraduationCap size={17} />
          {progress} · {content.title}
          <ChevronDown size={16} />
        </button>
        {checked && (
          <button className="coach-go" onClick={go}>
            {next ? 'Next' : 'Finish'}
            <ChevronRight size={15} />
          </button>
        )}
      </section>
    )
  return (
    <section
      className={'coach' + (checked ? ' passed' : '')}
      aria-label="Tutorial"
      inert={ed.panel === 'learn'}
      data-task={task}
      data-checked={checked}
    >
      {showGuide && <TutorialPointer key={changesKey} cue={cue} task={task} />}
      <div className="coach-rail">
        <span
          style={{ width: (guided ? (index + Number(checked)) / route.length : Number(checked)) * 100 + '%' }}
        />
      </div>
      <div className="coach-line">
        <button
          className="coach-counter"
          title="Tutorial steps"
          aria-label="Tutorial steps"
          aria-expanded={view === 'list'}
          onClick={() => toggle('list')}
        >
          <ListOrdered size={17} />
          <span className="coach-step">{progressText}</span>
          <span className="coach-mini">{progress}</span>
        </button>
        <div className="coach-copy">
          <strong>
            {checked && <Check size={16} />} {content.title}
          </strong>
          <span aria-live="polite" aria-atomic="true" key={task}>
            {message}
          </span>
        </div>
        <div className="coach-controls">
          {icon(
            'Step hint',
            () => toggle('hint'),
            <>
              <Lightbulb size={18} />
              <span className="hint-label">Hint</span>
            </>,
            view === 'hint',
          )}
          {icon('Minimize tutorial', shrink, <ChevronUp size={18} />)}
          {icon('Pause tutorial', pause, <Pause size={16} />)}
          {guided && index > 0 && (
            <button
              className="coach-icon coach-back"
              title="Previous instruction"
              aria-label="Previous instruction"
              onClick={() => stepTo(route[index - 1])}
            >
              <ChevronLeft size={19} />
            </button>
          )}
          <button
            className="coach-go"
            disabled={!checked}
            onClick={go}
            title={
              checked
                ? next
                  ? 'Continue to ' + titles[next]
                  : 'Complete this lesson'
                : 'Complete this step to continue'
            }
          >
            {!checked && <LockKeyhole size={14} aria-hidden="true" />}
            {next ? 'Next' : 'Finish'} {checked && <ChevronRight size={16} aria-hidden="true" />}
          </button>
        </div>
      </div>
      {view && (
        <div
          ref={pop}
          className={'coach-pop ' + view}
          role="region"
          aria-label={view === 'hint' ? 'Step details' : 'Choose a step'}
        >
          <div className="coach-pop-title">
            <strong>
              {view === 'hint' ? content.title : guided ? courseFor(task)!.title : 'More practice'}
            </strong>
            {icon('Close tutorial details', () => set(undefined), <X size={17} />)}
          </div>
          {view === 'hint' ? (
            <>
              <div className="lesson-goal">
                <div>
                  <strong>
                    <Target size={15} />
                    {skill}
                  </strong>
                  <p>{content.instruction}</p>
                </div>
                {chapter && (
                  <figure>
                    <img src={previewOf(chapter.first)} alt={chapter.title} />
                    <figcaption>After step {chapter.end}</figcaption>
                  </figure>
                )}
              </div>
              <p>{content.hint}</p>
              <details className="lesson-thinking">
                <summary>
                  <CircleHelp size={17} />
                  <span>{question}</span>
                  <ChevronDown size={15} />
                </summary>
                <p>{answer}</p>
              </details>
              {printGuides && (
                <a
                  className="print-guide"
                  href={'./guides/' + (courseFor(task)?.id ?? 'practice') + '/#' + task}
                  target="_blank"
                  rel="noopener"
                >
                  <BookOpen size={15} /> Printable guide <ArrowUpRight size={14} />
                </a>
              )}
              <div className="coach-pop-actions">
                {task === 'art' && (
                  <a
                    className="print-guide"
                    download="Direction marker.svg"
                    href={'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(practiceSVG)}
                  >
                    Download practice SVG
                  </a>
                )}
                <button
                  onClick={() => {
                    toggleArrows()
                    set(undefined)
                  }}
                  aria-pressed={arrows}
                >
                  <PointerIcon size={15} /> {arrows ? 'Hide guide arrows' : 'Show guide arrows'}
                </button>
                <button onClick={() => exercise(task)} title="Open this step in another practice design">
                  <RotateCcw size={15} />
                  Restart in a copy
                </button>
                {next && (
                  <button onClick={() => exercise(next)}>
                    Skip with example <ArrowRight size={15} />
                  </button>
                )}
              </div>
              <p className="coach-note">
                {next ? 'Restart and Skip each open a new design.' : 'Restart opens a new design.'} Your work
                stays in the library.
              </p>
            </>
          ) : (
            <>
              <p className="coach-note">
                {guided ? route.filter(completed).length + ' of ' + route.length + ' complete. ' : ''}Jump to a
                fresh practice copy. Your current model stays in the library.
              </p>
              <div className="coach-index">
                {(guided ? route : labKeys).map((t, i) => (
                  <button
                    key={t}
                    aria-current={task === t ? 'step' : undefined}
                    onClick={() => (task === t ? set(undefined) : exercise(t))}
                  >
                    <span>
                      {completed(t) ? <Check className="learn-done" size={16} aria-label="Complete" /> : i + 1}
                    </span>
                    {titles[t]}
                  </button>
                ))}
              </div>
              <button
                className="coach-all"
                onClick={() => {
                  set(undefined)
                  ed.show('learn')
                }}
              >
                <GraduationCap size={17} />
                All tutorials
              </button>
            </>
          )}
        </div>
      )}
    </section>
  )
}
// Dialogs can cover the coach (especially on phones). Repeat the current
// direction within the dialog without adding a second way to perform the edit.
export function DialogLessonNote() {
  const session = activeLesson()
  if (
    !session ||
    session.compact ||
    ed.homeOpen ||
    !ed.panel ||
    ![
      'builder',
      'variables',
      'pattern',
      'transform',
      'offset',
      'export',
      'spacing',
      'artwork',
      'project',
      'more',
      'views',
    ].includes(ed.panel) ||
    session.task.startsWith('watch-')
  )
    return null
  const content = lesson(session.task)
  const checked = done(session.task)
  const cue = tutorialCue(session.task, checked, content)
  return (
    <div className="dialog-lesson-note" role="note" aria-label="Tutorial instructions">
      {cue.text || (checked ? 'Close this panel to continue.' : content.instruction)}
    </div>
  )
}

export function Coach() {
  const [arrows, setArrows] = useState(() => {
    try {
      return localStorage.getItem('planetopart.lesson.arrows') !== 'off'
    } catch {
      return true
    }
  })
  const toggleArrows = () => {
    try {
      localStorage.setItem('planetopart.lesson.arrows', arrows ? 'off' : 'on')
    } catch {}
    setArrows(!arrows)
  }
  const session = activeLesson()
  if (!session) return null
  return (
    <Step key={session.id + session.task} task={session.task} arrows={arrows} toggleArrows={toggleArrows} />
  )
}
