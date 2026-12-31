import { OfflineStatus } from './offlineStatus'
import { Cable, Brush } from 'lucide-react'
import { takeAgentLaunch, listenForDrafts } from './agent/entry'
import { Handoff } from './agent/Handoff'
import fontNotices from './fonts/LICENSES.txt?raw'
import softwareNotices from './thirdParty.txt?raw'
import { StudioHome } from './StudioHome'
import { Coach, Learn, DialogLessonNote } from './LearnPanel'
import { ExampleDemo, offerDemo } from './ExampleDemo'
import { activeLesson, launchLesson } from './tutorial'
import { GraduationCap } from 'lucide-react'
import { bindDesktop } from './desktop.ts'
import { OutlinePanel } from './OutlinePanel'
import { ScanLine } from 'lucide-react'
import { FitPanel, FitTag } from './FitPanel'
import { ScanSearch, Crosshair } from 'lucide-react'
import { AlignPanel } from './AlignPanel'
import { Search } from 'lucide-react'
import { CommandPanel, canSearch } from './CommandPanel'
import { detailText } from './edgeOptions.ts'
import { PlanePanel } from './PlanePanel'
import { ImagePlus, Layers2 } from 'lucide-react'
import { foreground, writePrint, writeSTEP } from './edgeClient.ts'
import { ImportReview, ImportSettings, ReviewArt, ReviewScene, importFile, receiveFiles } from './FilePanel.tsx'
import { isPicture } from './pictureFile.ts'
import { BatchTools, BatchDetails, MoreBodies, Isolated, groupHint } from './BodyBatchTools'
import { SurfaceAction, SurfaceDetails, SurfaceTools, SurfaceGrip } from './SurfaceTools'
import { operationName } from './faceOperation.ts'
import { EdgeTools, EdgeGrip, EdgeDetails, EdgeWait } from './EdgeTools'
import { canCenter, canTaper, draftCap, draftLimits, sketchLevel } from './extrusion'
import { SheetPanel } from './SheetPanel'
import { VariablePanel } from './VariablePanel'
import { dimensionKey, targets } from './variables'
import { solidChoices, solidExport, export3MF, exportGroup } from './print'
import { InspectPanel } from './InspectPanel'
import { TransformPanel } from './TransformPanel'
import { transformBodies, resultRoot } from './transform'
import { boundingBox } from './measurements'
import { SplitSquareHorizontal } from 'lucide-react'
import { Examples, landingProject } from './Examples'
import { HolePanel } from './HolePanel'
import { HoleSpacingPanel, SpacingAction } from './HoleSpacingPanel'
import { PlatePanel } from './PlatePanel'
import { PartBuilder, PartAction } from './PartBuilder'
import { ToolGuide, explainTool } from './ToolGuide'
import { CircleDot, PackageOpen } from 'lucide-react'
import { PathPanel } from './PathPanel'
import { SweepPanel } from './SweepPanel'
import { Route } from 'lucide-react'
import { faceName, faceSize } from './faces.ts'
import { isMain, planeName, type Plane } from './planes.ts'
import { targetFor } from './timeline.ts'
import { EdgePanel } from './EdgePanel'
import { offsetProfiles, roundAll } from './offset'
import { Choice, NumberBox } from './Fields'
import { SectionPanel } from './SectionPanel'
import { LoftPanel } from './LoftPanel'
import React, { useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { createRoot } from 'react-dom/client'
import { flushSync } from 'react-dom'
import {
  Undo2,
  Redo2,
  Plus,
  ChevronDown,
  ChevronRight,
  Check,
  Upload,
  Download,
  FolderOpen,
  FilePlus2,
  PenLine,
  CircleHelp,
  MousePointer2,
  VectorSquare,
  Move,
  Ruler,
  Box,
  Eye,
  EyeOff,
  Boxes,
  Layers,
  PanelRightClose,
  PanelRightOpen,
  Ellipsis,
  SlidersHorizontal,
  Trash2,
  Copy,
  X,
  Maximize,
  Minus,
  Grid2X2,
  Magnet,
  Mouse,
  Hand,
  Rotate3D,
  BoxSelect,
  Link2,
  Type,
  Unlink2,
  Home,
  Square,
  HardDrive,
  FileBox,
  ArrowRight,
  FileJson,
  Import,
  ArrowLeftRight,
  Cylinder,
  RotateCw,
  Grip,
  SquareDashed,
  Orbit,
  CheckCheck,
  TriangleAlert,
  Grid3X3,
  SquareStack,
  Component,
  Blend,
  Cone,
} from 'lucide-react'
import { vertices, sketchOf, setRule, matchRule } from './profileEdit'
import type { ProfileRule } from './model'
import { status as constraintStatus } from './constraints'
import { angleOf, sub, distance } from './sketchTools'
import { visibleSketches } from './regionTool'
import { groupBounds } from './patterns'
import { PatternPanel } from './PatternPanel'
import { measureAssembly } from './measurements'
import { ed } from './store'
import { type Feature, type Tool, opName, uid, round, clamp, expand, colors, maxSize } from './model'
import { Stage } from './stage'
import { initKernel, buildSolids, exportSTL } from './kernel'
import { exportProject } from './files'
import { drawingDXF, profilePlanes } from './exportProfiles'
import { exportLimit } from './exportLimits'
import { shareNative, isNative } from './nativeSave'
import { names } from './pathTypes'
import logo from './brand.svg?inline'
import '@fontsource-variable/inter'
import './style.css'

function DrawIcon({ name }: { name: string }) {
  const glyph: Record<string, string> = {
    extrude: 'M3 11 12 6l9 5-9 5-9-5Z M3 11v6l9 5 9-5v-6 M12 16v6 M12 11V1 M9 4l3-3 3 3',
    chamfer: 'M3 20V10l7-7h10v17H3Z M3 10h7V3 M10 10l10 10',
    fillet: 'M3 20V11a8 8 0 0 1 8-8h9v17H3Z M3 11h6a2 2 0 0 0 2-2V3 M10.5 10.5 20 20',
    combine: 'M11 16H3V3h13v8 M9 9h12v12H9Z M9 16h7V9',
    polygon: 'M5 6 16 3l5 10-9 8-9-7Z M4 5h2v2H4z M15 2h2v2h-2z M20 12h2v2h-2z M11 20h2v2h-2z M2 13h2v2H2z',
    rect: 'M5 5h14m2 2v10m-2 2H5m-2-2V7 M2 4h3v3H2zM19 4h3v3h-3zM2 17h3v3H2zM19 17h3v3h-3z',
    circle: 'M21 12a9 9 0 1 1-9-9 9 9 0 0 1 9 9zM12 12l6.5-6.5 M12 12h.1',
    cut: 'M4 6a8 3.5 0 1 0 16 0 8 3.5 0 1 0-16 0 M4 6v12a8 3.5 0 0 0 16 0V6 M9 14h6',
  }
  return (
    <svg
      width="22"
      height="22"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
      strokeLinecap="round"
    >
      <path d={glyph[name]} />
    </svg>
  )
}
const tools: [Tool, string, string, React.ElementType?][] = [
  ['select', 'Select', 'V', MousePointer2],
  ['rect', 'Rectangle', 'R'],
  ['circle', 'Circle', 'C'],
  ['polygon', 'Polyline', 'P'],
  ['path', 'Path', 'A', Route],
  ['regions', 'Regions', 'G', Blend],
  ['extrude', 'Extrude', 'E'],
  ['combine', 'Combine', 'B'],
  ['holes', 'Hole', 'O', CircleDot],
  ['chamfer', 'Chamfer', 'H'],
  ['fillet', 'Fillet', 'L'],
  ['move', 'Move', 'M', Move],
  ['measure', 'Measure', 'D', Ruler],
  ['revolve', 'Revolve', 'W', Rotate3D],
  ['loft', 'Loft', 'T', Cone],
  ['construction', 'Plane', 'N', Layers2],
]
const toggleSide = () => {
  ed.sideOpen = !ed.sideOpen
  ed.notify()
}
const finish = () => ed.tool === 'fillet' || ed.tool === 'chamfer'
const setField = (key: keyof Feature, n: number) => ed.edit({ [key]: n })
function Field({
  field,
  label,
  min = 0,
  max = 10000,
  unit,
}: {
  field: keyof Feature
  label: string
  min?: number
  max?: number
  unit?: string
}) {
  const key = dimensionKey(ed.sel!.id, field)
  const allowed = ed.doc.parameters && targets(ed.doc).some((t) => t.key === key)
  return (
    <div className="row">
      <span>{label}</span>
      <NumberBox
        label={label}
        formulaKey={allowed ? key : undefined}
        value={ed.sel![field] as number}
        onChange={(n) => setField(field, n)}
        min={min}
        max={max}
        unit={unit}
      />
    </div>
  )
}
function Toolbar() {
  const tray = useRef<HTMLElement>(null)
  const list = useRef<HTMLDivElement>(null)
  const [overflow, showPager] = useState(false)
  const [last, setLast] = useState(false)
  const polygon =
    ed.tool === 'regular'
      ? 'Regular polygon'
      : ed.tool === 'slot'
        ? 'Slot'
        : ed.tool === 'freehand'
          ? 'Freehand'
          : undefined
  const guide = ed.direct
    ? ed.direct.kind === 'fillet'
      ? 'Fillet'
      : 'Chamfer'
    : ed.surface?.shell
      ? 'Shell'
      : ed.surface || (ed.tool === 'select' && ed.selectedFace)
        ? 'Press / Pull'
        : ed.tool === 'select'
          ? 'Chamfer'
          : polygon || tools.find(([key]) => key === ed.tool)?.[1] || 'Select'
  const visible = tools
    .filter(
      ([k]) =>
        k !== 'holes' ||
        !!(
          ed.sel?.h &&
          !ed.sel.hidden &&
          !ed.sel.revolve &&
          ((!ed.sel.mesh && !ed.sel.pattern) || ed.selectedFace)
        ),
    )
    .filter(
      ([k]) => k !== 'regions' || visibleSketches(ed.doc).length > 0 || ed.doc.paths?.some((p) => !p.hidden),
    )
  React.useLayoutEffect(() => {
    const element = list.current!,
      parent = tray.current!
    const sync = () => {
      const row = ed.compact
      const range = row ? element.scrollWidth : element.scrollHeight
      const launcher = parent.querySelector<HTMLElement>('.tool-help-launch')
      const outer = row
        ? parent.clientWidth - (launcher?.offsetWidth || 0)
        : parent.clientHeight - (launcher?.offsetHeight || 0)
      const position = row ? element.scrollLeft : element.scrollTop
      const span = row ? element.clientWidth : element.clientHeight
      // Measure against the whole tray. Excluding the paging button itself
      // from this decision prevents a stale arrow when more space appears.
      showPager(range > outer + 1)
      setLast(position > 1 && position + span >= range - 3)
    }
    sync()
    const resize = new ResizeObserver(sync)
    resize.observe(element)
    resize.observe(parent)
    element.addEventListener('scroll', sync, { passive: true })
    return () => {
      resize.disconnect()
      element.removeEventListener('scroll', sync)
    }
  }, [ed.compact, visible.length])
  React.useLayoutEffect(() => {
    const element = list.current!
    element.querySelector<HTMLElement>('.tool.active')?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }, [ed.tool, ed.compact])
  const page = () => {
    const element = list.current!
    const smooth = matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth'
    if (last) element.scrollTo({ top: 0, left: 0, behavior: smooth })
    else if (ed.compact) element.scrollBy({ left: element.clientWidth * 0.87, behavior: smooth })
    else element.scrollBy({ top: element.clientHeight * 0.87, behavior: smooth })
  }
  return (
    <nav className="toolbar floating" ref={tray} aria-label="Modeling tools">
      <div className="tool-tray" ref={list}>
        {visible.map(([k, n, shortcut, I]) => (
          <React.Fragment key={k}>
            {k === 'move' && (
              <button
                type="button"
                className="tool"
                data-help-tool="Part builder"
                aria-label="Part builder"
                title="Part builder · Bins, gears and hardware"
                onClick={() => ed.show('builder')}
              >
                <PackageOpen size={21} />
                Builder
              </button>
            )}
            {k === 'move' && (
              <button
                className="tool"
                type="button"
                data-help-tool="Sculpt"
                aria-label="Sculpt"
                title="Sculpt · Shape a new form or work on a copy"
                onClick={() => ed.startSculpt(resultRoot(ed.doc, ed.sel)?.id)}
              >
                <Brush size={21} />
                Sculpt
              </button>
            )}
            {['rect', 'extrude', 'move'].includes(k) && <div className="line" />}
            <button
              className={
                'tool ' +
                (ed.tool === k || (k === 'polygon' && ['slot', 'freehand', 'regular'].includes(ed.tool))
                  ? 'active'
                  : '')
              }
              title={n + '  (' + shortcut + ')'}
              data-help-tool={k === 'polygon' && polygon ? polygon : n}
              aria-keyshortcuts="F1"
              aria-pressed={ed.tool === k}
              onClick={() => ed.use(k)}
            >
              {I ? <I size={21} fill={k === 'select' ? 'currentColor' : 'none'} /> : <DrawIcon name={k} />}
              {k === 'polygon' && ed.tool === 'regular'
                ? 'Polygon'
                : k === 'polygon' && ed.tool === 'slot'
                  ? 'Slot'
                  : k === 'polygon' && ed.tool === 'freehand'
                    ? 'Freehand'
                    : n}
            </button>
          </React.Fragment>
        ))}
      </div>
      <button
        type="button"
        className="tool-help-launch"
        aria-label="What does this do?"
        title="What does this do? · Hold a tool for an example"
        data-default-guide={guide}
        onClick={() => explainTool(guide)}
      >
        <CircleHelp size={18} />
        <span>Tool help</span>
      </button>
      {overflow && (
        <button
          className={'tool-page' + (last ? ' start' : '')}
          onClick={page}
          title={last ? 'Back to first tools' : 'Show more tools'}
          aria-label={last ? 'Back to first tools' : 'Show more tools'}
        >
          <ChevronRight size={18} />
        </button>
      )}
    </nav>
  )
}
function Header() {
  // Keep the example's copy number visible on narrow phones. The project
  // menu, title and saved design retain the full name.
  const projectLabel = ed.compact
    ? ed.doc.name.replace(/^Mechanical wristwatch(?= \d+$|$)/, 'Watch')
    : ed.doc.name
  return (
    <header
      aria-hidden={ed.homeOpen}
      inert={
        !ed.ready ||
        ed.homeOpen ||
        ed.panel === 'learn' ||
        ed.panel === 'builder' ||
        ed.panel === 'agent' ||
        ed.panel === 'designReview' ||
        ed.panel === 'sceneImport' ||
        ed.panel === 'sculpt'
      }
    >
      <button className="brand" title="Home" aria-label="Home" onClick={() => ed.show('home')}>
        <img src={logo} alt="" />
        <b>
          PlaneTo<span>Part</span>
        </b>
      </button>
      <i className="divider" />
      <button className="doc" aria-label="Project menu" title={ed.doc.name} onClick={() => ed.show('project')}>
        <strong>{projectLabel}</strong>
        <ChevronDown size={16} />
      </button>
      <span
        className={'saved ' + (!ed.storage ? 'warn' : '')}
        title={ed.storage ? 'Saved on this device' : 'Export your project to keep your changes'}
      >
        {ed.storage ? <CheckCheck size={16} /> : <TriangleAlert size={16} />}
      </span>
      <i className="divider desktop" />
      <button className="icon" title="Undo" disabled={!ed.past.length} onClick={() => ed.undo()}>
        <Undo2 />
      </button>
      <button className="icon" title="Redo" disabled={!ed.future.length} onClick={() => ed.undo(true)}>
        <Redo2 />
      </button>
      <div className="spacer" />
      <button
        className="find-tools"
        aria-label="Find tools"
        aria-keyshortcuts="Control+k Meta+k /"
        title="Find tools and items  (/)"
        onClick={() => ed.show('commands')}
      >
        <Search size={17} />
        <span>Find tools</span>
        <kbd>/</kbd>
      </button>
      <button
        className="learn-button desktop"
        aria-label="Learn PlaneToPart"
        title="Learn PlaneToPart"
        onClick={() => ed.show('learn')}
      >
        <GraduationCap size={19} />
        <span>Learn</span>
      </button>
      <button className="icon desktop" title="Help and shortcuts" onClick={() => ed.show('help')}>
        <CircleHelp />
      </button>
      <i className="divider desktop" />
      <button className="new desktop" onClick={() => ed.create()}>
        <Plus size={18} />
        New design
      </button>
      <button className="icon mobile add" title="Start a new design" onClick={() => ed.create()}>
        <Plus />
      </button>
      <button className="primary export" title="Export" onClick={() => ed.show('export')}>
        <Upload size={17} />
        <span>Export</span>
      </button>
      <button className="icon mobile" title="Items and properties" onClick={toggleSide}>
        <Layers />
      </button>
    </header>
  )
}
function Tree() {
  const [closed, set] = useState<string[]>([])
  const list = useRef<HTMLDivElement>(null)
  useEffect(() => {
    const el = list.current
    const item = el?.querySelector<HTMLElement>('.item.selected')
    if (!item || !el) return
    const a = item.getBoundingClientRect(),
      b = el.getBoundingClientRect()
    if (a.top < b.top) el.scrollTop -= b.top - a.top
    else if (a.bottom > b.bottom) el.scrollTop += a.bottom - b.bottom
  }, [ed.doc.selected, ed.doc.id, closed, ed.fs.length])
  const row = (f: Feature, child = false) => {
    const nested = !child && ed.fs.some((a) => a.body === f.id && a !== f)
    const I = f.pattern
      ? Grip
      : !f.h
        ? SquareDashed
        : f.shape === 'circle'
          ? Cylinder
          : f.shape === 'rect'
            ? Box
            : Component
    return (
      <div
        key={f.id}
        className={
          'item ' +
          (!ed.profilePull && ed.doc.selected === f.id
            ? 'selected '
            : ed.batch?.ids.includes(f.id)
              ? 'batch-tool '
              : ed.isExcluded(f)
                ? 'excluded '
                : '') +
          (child ? 'child ' : '') +
          (f.hidden ? 'off' : '')
        }
      >
        {nested ? (
          <button
            className="toggle"
            title="Toggle children"
            onClick={() => set(closed.includes(f.id) ? closed.filter((id) => id !== f.id) : [...closed, f.id])}
          >
            {closed.includes(f.id) ? <ChevronRight /> : <ChevronDown />}
          </button>
        ) : (
          <span className="toggle" />
        )}
        <button
          className="entry"
          data-item-id={f.id}
          onClick={(e) => ed.selectItem(f.id, e.shiftKey || e.ctrlKey || e.metaKey)}
          onDoubleClick={() => {
            ed.select(f.id)
            ed.show('itemName')
          }}
        >
          {f.op === 'cut' && !f.pattern ? <DrawIcon name="cut" /> : <I />}
          <span>{f.name}</span>
          {ed.seatProblems.has(f.id) && (
            <small className="seat-alert" title={ed.seatProblems.get(f.id)}>
              !
            </small>
          )}
          {f.pattern && <small>×{f.pattern.count ?? 4}</small>}
        </button>
        <button
          className="eye"
          aria-label={(f.hidden ? 'Show ' : 'Hide ') + f.name}
          onClick={() => ed.edit({ hidden: !f.hidden }, false, f.id)}
        >
          {f.hidden ? <EyeOff /> : <Eye />}
        </button>
      </div>
    )
  }
  return (
    <section className="tree">
      <div className="section-h">
        <Layers />
        Items
        <span className="count">
          {ed.fs.length + (ed.doc.paths?.length || 0) + (ed.doc.planes?.length || 0)}
        </span>
        <div className="spacer" />
        <button className="icon" title="Close sidebar" onClick={toggleSide}>
          {ed.compact ? <X /> : <PanelRightClose />}
        </button>
      </div>
      <div className="items" ref={list}>
        {!ed.fs.length && !ed.doc.paths?.length && !ed.doc.planes?.length && (
          <p>Your sketches and bodies will appear here.</p>
        )}
        {ed.doc.planes?.map((guide) => (
          <div key={guide.id} className={'item guide-item ' + (ed.activeGuide === guide.id ? 'selected' : '')}>
            <span className="toggle" />
            <button
              className="entry"
              title={'Sketch on ' + guide.name}
              aria-label={'Sketch on ' + guide.name}
              onClick={() => ed.drawOnGuide(guide)}
            >
              <Layers2 size={17} />
              <span>{guide.name}</span>
            </button>
            <button className="eye" title={'Remove ' + guide.name} onClick={() => ed.removeGuide(guide.id)}>
              <Trash2 size={15} />
            </button>
          </div>
        ))}
        {ed.doc.paths?.map((s) => (
          <div
            className={
              'item path-item ' + (s.hidden ? 'off' : ed.profilePull?.item.id === s.id ? 'selected' : '')
            }
            key={s.id}
          >
            <span className="toggle" />
            <button className="entry" onClick={() => ed.openPath(s)} title={'Edit ' + s.name}>
              <Route size={17} />
              <span>{s.name}</span>
              <small>{names(s.curves).size}</small>
            </button>
            <button
              className="eye"
              title={'Remove ' + s.name}
              onClick={() => {
                ed.use('select')
                ed.update({ paths: ed.doc.paths?.filter((p) => p !== s) })
                ed.toast('Path removed. Use Undo to restore it.')
              }}
            >
              <Trash2 size={15} />
            </button>
            <button
              className="eye"
              title={(s.hidden ? 'Show ' : 'Hide ') + s.name}
              onClick={() =>
                ed.update({ paths: ed.doc.paths?.map((p) => (p === s ? { ...s, hidden: !s.hidden } : p)) })
              }
            >
              {s.hidden ? <EyeOff /> : <Eye />}
            </button>
          </div>
        ))}
        {ed.fs
          .filter((f) => f.op === 'new')
          .map((f) => (
            <React.Fragment key={f.id}>
              {row(f)}
              {!closed.includes(f.id) &&
                ed.fs.filter((a) => a !== f && a.body === f.id).map((a) => row(a, true))}
            </React.Fragment>
          ))}
        {ed.doc.combines?.map((c, i) => (
          <div
            className={'item boolean ' + (ed.tool === 'combine' && ed.combo?.id === c.id ? 'selected' : '')}
            key={c.id}
          >
            <button title={'Edit operation ' + (i + 1)} onClick={() => ed.editCombination(c)}>
              <PenLine size={16} />
            </button>
            <Choice
              label={'Operation ' + (i + 1)}
              value={c.op}
              opts={{ cut: 'Subtract', join: 'Union', intersect: 'Intersect' }}
              onChange={(op) =>
                c.hidden
                  ? ed.update({ combines: ed.doc.combines!.map((a) => (a === c ? { ...a, op } : a)) })
                  : ed.combine({ ...c, op })
              }
            />
            <button title="Suppress operation" onClick={() => ed.suppress(c)}>
              {c.hidden ? <EyeOff /> : <Eye />}
            </button>
            <button title="Remove operation" onClick={() => ed.dropCombine(c.id)}>
              <X />
            </button>
          </div>
        ))}
      </div>
    </section>
  )
}
function Direction({ f, bar = false }: { f: Feature; bar?: boolean }) {
  return (
    <Choice
      label={bar ? 'Pull direction' : 'Extrusion direction'}
      value={f.symmetric ? 'both' : 'one'}
      opts={{ one: 'One side', both: 'Symmetric' }}
      onChange={(mode) => ed.edit({ symmetric: mode === 'both' })}
    />
  )
}

function Properties({ f }: { f: Feature }) {
  const body = ed.fs.find((a) => a.id === f.body)!
  const parents = ed.fs.filter((a) => a.id !== f.id && a.op === 'new' && a.h && !a.hidden)
  const anchor = ed.doc.combines?.find((c) => c.id === f.after)
  const source = ed.doc.paths?.find((p) => p.id === f.pathLink?.path)
  // The text it is made of, if it is one.
  const textIn = f.pathLink?.picks.map((k) => k.id).find((id) => source?.sketch?.curves[id]?.kind === 'text')
  const canOp =
    !f.drill &&
    !f.draft &&
    !f.symmetric &&
    parents.length > 0 &&
    !f.pattern &&
    !ed.fs.some((a) => a !== f && a.body === f.id) &&
    !ed.doc.combines?.some((c) => c.a === f.id || c.b === f.id)
  const showRim = !f.draft && !f.mesh && f.shape !== 'polygon' && f.h > 0 && f.op !== 'cut' && !f.revolve
  return (
    <section className="properties">
      <div className="section-h">
        <SlidersHorizontal />
        Properties
        <div className="spacer" />
        <button
          className={ed.doc.parameters?.variables.length ? 'icon blue formula-button' : 'icon formula-button'}
          title="Variables"
          aria-label="Variables"
          onClick={() => ed.show('variables')}
        >
          ƒx
        </button>
        <button className="icon" title="Item actions" onClick={() => ed.show('more')}>
          <Ellipsis />
        </button>
      </div>
      <div className="fields">
        {f.shape === 'polygon' && !f.outlines && !f.pattern && !f.hidden && ed.tool !== 'vertices' && (
          <button className="soft" onClick={() => ed.use('vertices')}>
            <PenLine size={15} />
            Edit points
          </button>
        )}
        {canOp && (
          <div className="row">
            <span>Operation</span>
            <Choice label="Operation" value={f.op} opts={opName} onChange={(op) => ed.changeOp(op)} />
          </div>
        )}
        {canOp && f.op !== 'new' && parents.length > 1 && (
          <div className="row">
            Target
            <Choice
              label="Target"
              value={f.body}
              opts={Object.fromEntries(parents.map((a) => [a.id, a.name]))}
              onChange={(id) => ed.changeOp(f.op, id)}
            />
          </div>
        )}
        {anchor && (
          <div className="history-note">
            <Layers size={15} />
            After {opName[anchor.op]} · {ed.doc.combines!.indexOf(anchor) + 1}
            {anchor.hidden ? ' (suppressed)' : ''}
          </div>
        )}
        {f.pathLink && (
          <>
            <button className="soft" onClick={() => ed.openPath(source, textIn)}>
              {textIn ? <Type size={15} /> : <Link2 size={15} />}
              {textIn ? 'Edit text' : 'Edit linked path'}
            </button>
            {f.pathLink.stale && (
              <p className="error">
                This area is open or its edges changed. The last valid shape is still in use.
              </p>
            )}
            <button title="Keep this outline without a link" onClick={() => ed.edit({ pathLink: undefined })}>
              <Unlink2 size={14} /> Unlink profile
            </button>
          </>
        )}
        {f.faceOperation && (
          <button className="soft" onClick={() => ed.startFaceEdit(true)}>
            <PenLine size={15} />
            Edit face operation
          </button>
        )}
        <PartAction feature={f} />
        <SpacingAction feature={f} />
        <ResumeFinish f={f} full />
        {f.edgeFinish && (
          <button className="soft" onClick={() => ed.pickEdges({ mode: f.edgeFinish!.kind, edit: true })}>
            <PenLine size={15} /> Edit edges
          </button>
        )}
        {f.drill ? (
          <>
            <button className="soft" onClick={() => ed.use('holes')}>
              <CircleDot size={16} />
              {f.pattern?.count ? 'Edit bolt circle' : 'Edit hole'}
            </button>
            {ed.seatProblems.has(f.id) && (
              <p className="error" role="alert">
                {ed.seatProblems.get(f.id)}
              </p>
            )}
            {f.pattern?.count !== undefined && (
              <div className="row">
                Bolt circle
                <strong>
                  {f.pattern.count} × Ø{f.pattern.diameter} mm · {f.rotation}°
                </strong>
              </div>
            )}
            <div className="row">
              Diameter<strong>Ø {f.w} mm</strong>
            </div>
            <div className="row">
              Depth<strong>{f.through ? 'Through all' : f.h + ' mm'}</strong>
            </div>
            {f.drill.style !== 'plain' && (
              <div className="row">
                {f.drill.style === 'bore' ? 'Counterbore' : 'Countersink'}
                <strong>
                  Ø {f.drill.head} × {f.drill.style === 'sink' ? f.drill.angle + '°' : f.drill.depth + ' mm'}
                </strong>
              </div>
            )}
          </>
        ) : f.mesh ? (
          <>
            <p>
              {f.faceOperation
                ? operationName(f.faceOperation) + ' · ' + Math.abs(f.faceOperation.size) + ' mm'
                : f.edgeFinish
                  ? detailText(f.edgeFinish)
                  : f.sweep
                    ? 'Sweep · ' + f.sweep.profile
                    : f.loft
                      ? 'Loft · ' + f.loft.sections.length + ' sections'
                      : f.sourceSTEP
                        ? f.sourcePart === undefined
                          ? 'STEP body'
                          : 'STEP body ' + (f.sourcePart + 1)
                        : f.sculpted
                          ? 'Sculpted mesh'
                          : f.mesh?.format === 'glb'
                            ? 'GLB mesh'
                            : 'STL mesh'}{' '}
              · {[f.w, f.d, f.h].map((n) => Number(n.toFixed(2))).join(' × ')} mm
            </p>
            {f.sculpted && f.op === 'new' && !f.hidden && (
              <button className="soft wide" onClick={() => ed.startSculpt(f.id)}>
                <Brush size={16} /> Edit sculpt
              </button>
            )}
            {f.mesh.resolution && (
              <p>
                Lightweight mesh · {f.mesh.resolution} mm requested deviation. STEP keeps the original surfaces.
              </p>
            )}
            {f.sweep && (
              <button className="soft" onClick={() => ed.useSweep(f)}>
                <Route size={16} /> Edit sweep
              </button>
            )}
            {f.loft && (
              <button className="soft" onClick={() => ed.use('loft')}>
                <Cone size={16} />
                Edit loft
              </button>
            )}
          </>
        ) : (
          <>
            {f.rules?.length ? (
              <div className="row">
                <span>Profile</span>
                <span>
                  {f.w} × {f.d} mm
                </span>
              </div>
            ) : (
              <Field field="w" label={f.shape === 'circle' ? 'Diameter' : 'Width'} min={0.1} />
            )}
            {f.shape !== 'circle' && !f.rules?.length && (
              <div className="depth">
                <Field field="d" label="Depth" min={0.1} />
                {f.shape === 'rect' && (
                  <button
                    title="Lock equal sides"
                    className={'link ' + (ed.linked ? 'blue' : '')}
                    aria-pressed={ed.linked}
                    onClick={() => ed.edit({ equalSides: !ed.linked })}
                  >
                    {ed.linked ? <Link2 size={15} /> : <Unlink2 size={15} />}
                  </button>
                )}
              </div>
            )}
            {f.revolve ? (
              <>
                <div className="row">
                  Sweep
                  <NumberBox
                    label="Sweep angle"
                    value={f.revolve.angle}
                    onChange={(angle) => ed.edit({ revolve: { ...f.revolve!, angle } })}
                    min={1}
                    max={360}
                    unit="°"
                  />
                </div>
                <div className="row">
                  Axis offset
                  <NumberBox
                    label="Axis offset"
                    value={f.revolve.offset}
                    onChange={(offset) => ed.edit({ revolve: { ...f.revolve!, offset } })}
                    min={0}
                  />
                </div>
              </>
            ) : f.through && f.op === 'cut' ? null : (
              <Field field="h" label={f.op === 'cut' ? 'Cut depth' : 'Height'} />
            )}
            {f.op === 'cut' && !f.revolve && (
              <label className="row">
                Through all
                <input
                  type="checkbox"
                  checked={!!f.through}
                  onChange={(e) => ed.edit({ through: e.target.checked })}
                />
              </label>
            )}
            {canCenter(f) && (
              <div className="row">
                Direction
                <Direction f={f} />
              </div>
            )}
            {canTaper(f) && (
              <>
                <div className="row">
                  <span title="Positive angles narrow the top face">Draft angle</span>
                  <NumberBox
                    label="Draft angle"
                    formulaKey={dimensionKey(f.id, 'draft')}
                    value={f.draft || 0}
                    onChange={(draft) => ed.edit({ draft })}
                    unit="°"
                    {...draftLimits(f)}
                  />
                </div>
                {!!f.draft && (
                  <div className="row cap-size">
                    Top {f.shape === 'circle' ? 'diameter' : 'size'}
                    <span>
                      {round(draftCap(f).w)}
                      {f.shape === 'rect' ? ' × ' + round(draftCap(f).d) : ''} mm
                    </span>
                  </div>
                )}
              </>
            )}
            {f.shape === 'rect' && !f.draft && (
              <Field field="radius" label="Corner radius" max={Math.min(f.w, f.d) / 2} />
            )}
            {f.pattern &&
              f.pattern.count === undefined &&
              (['dx', 'dy'] as const).map((k, i) => (
                <div className="row" key={k}>
                  Spacing {i ? 'Y' : 'X'}
                  <NumberBox
                    label={'Spacing ' + (i ? 'Y' : 'X')}
                    value={f.pattern![k]!}
                    onChange={(n) =>
                      f.pattern &&
                      f.pattern.count === undefined &&
                      ed.edit({ pattern: { ...f.pattern, [k]: n } })
                    }
                    min={0}
                  />
                </div>
              ))}
            {f.shell && (
              <>
                <div className="row">
                  Wall
                  <NumberBox
                    label="Wall thickness"
                    value={f.shell.wall}
                    min={0.1}
                    max={Math.min((Math.min(f.w, f.d) - 0.1) / 2, f.h - 0.1)}
                    onChange={(wall) => ed.edit({ shell: { ...f.shell!, wall } })}
                  />
                </div>
                <div className="row">
                  Opening
                  <Choice
                    label="Shell opening"
                    value={f.shell.open}
                    opts={{ top: 'Top', bottom: 'Bottom', both: 'Both' }}
                    onChange={(open) => ed.edit({ shell: { ...f.shell!, open } })}
                  />
                </div>
              </>
            )}
            {showRim && (
              <>
                <div className="row">
                  Edge finish
                  <Choice
                    label="Edge finish"
                    value={f.size ? f.finish : 'none'}
                    opts={{ none: 'None', chamfer: 'Chamfer', fillet: 'Fillet' }}
                    onChange={(finish) =>
                      finish === 'none'
                        ? ed.edit({ size: 0 })
                        : ed.edit({ finish, size: f.size || Math.min(2, maxSize(f)) })
                    }
                  />
                </div>
                {!!f.size && (
                  <>
                    <Field
                      field="size"
                      label={f.finish === 'fillet' ? 'Radius' : 'Distance'}
                      max={maxSize(f)}
                    />
                    <div className="row">
                      Edges
                      <Choice
                        label="Edges"
                        value={f.rim}
                        opts={{ top: 'Top', bottom: 'Bottom', both: 'Top & bottom' }}
                        onChange={(rim) => ed.edit({ rim })}
                      />
                    </div>
                  </>
                )}
              </>
            )}
          </>
        )}
        {!finish() && f.h > 0 && !f.hidden && (!f.mesh || !!f.sourceSTEP || !!f.loft || !!f.sweep) && (
          <div className="solid-tools">
            <button className="soft" onClick={() => ed.pickEdges({ mode: 'chamfer' })}>
              <DrawIcon name="chamfer" />
              Pick edges
            </button>
            {ed.panel !== 'more' &&
              f.op === 'new' &&
              f.h > 0.2 &&
              !f.draft &&
              !f.mesh &&
              !f.revolve &&
              f.shape !== 'polygon' &&
              Math.min(f.w, f.d) > 0.31 && (
                <button
                  className="soft"
                  onClick={() =>
                    ed.edit({ shell: f.shell ? undefined : { wall: Math.max(2, f.size + 0.5), open: 'top' } })
                  }
                >
                  <BoxSelect size={16} />
                  {f.shell ? 'Remove shell' : 'Shell'}
                </button>
              )}
          </div>
        )}
        <details
          className="position-fields"
          key={ed.tool === 'move' ? 'move' : 'default'}
          open={ed.tool === 'move' || undefined}
        >
          <summary>
            Position
            <ChevronDown size={15} />
          </summary>
          {!f.mesh && (
            <div className="row">
              Plane
              <Choice
                label="Sketch plane"
                value={f.plane || 'xy'}
                opts={{
                  ...(isMain(f.plane) ? {} : { [f.plane!]: planeName(f.plane) }),
                  xy: 'XY · Top',
                  xz: 'XZ · Front',
                  yz: 'YZ · Right',
                }}
                onChange={(plane) => ed.edit({ plane: plane as Plane, support: undefined, on: undefined })}
              />
            </div>
          )}
          <Field field="x" label="Horizontal" min={-10000} />
          <Field field="y" label="Vertical" min={-10000} />
          {f.symmetric ? (
            <div className="row">
              Midplane
              <NumberBox
                label="Midplane offset"
                value={sketchLevel(f)}
                onChange={(n) => ed.edit({ z: n - f.h / 2 })}
              />
            </div>
          ) : (
            <Field field="z" label="Base offset" min={-10000} />
          )}
          <Field field="rotation" label="Rotation" unit="°" min={-360} max={360} />
        </details>
      </div>
      <BodyColors body={body} />
      <div className="actions">
        <button title="Pattern or mirror" onClick={() => ed.show('pattern')}>
          <Grid2X2 size={16} />
        </button>
        <button onClick={() => ed.duplicate()}>
          <Copy size={16} />
          Duplicate
        </button>
        <button title="Delete item" onClick={() => ed.show('delete')}>
          <Trash2 size={16} />
        </button>
      </div>
    </section>
  )
}
function BodyColors({ body }: { body: Feature }) {
  return (
    <div className="colors">
      <div>Body color</div>
      {(ed.watchTask ? [...colors, '#153753'] : colors).map((c, i) => (
        <button
          key={c}
          aria-label={['Alloy', 'Blue', 'Teal', 'Amber', 'Rose', 'Graphite', 'Midnight blue'][i]}
          style={{ background: c }}
          className={body.color === c ? 'chosen' : ''}
          onClick={() => ed.edit({ color: c }, false, body.id)}
        >
          {body.color === c && <Check size={15} />}
        </button>
      ))}
    </div>
  )
}

const mmSize = (n: number) => round(n).toLocaleString('en-US', { maximumFractionDigits: 3 })
function BodyProperties({ f }: { f: Feature }) {
  const body = ed.selectedBody!
  return (
    <section className="properties body-info">
      <div className="section-h">
        <Box />
        Whole body
        <div className="spacer" />
        <button className="icon" title="Rename body" onClick={() => ed.show('itemName')}>
          <PenLine />
        </button>
      </div>
      <strong title={f.name}>{f.name}</strong>
      <PartAction feature={f} />
      <dl>
        {body.size.map((n, i) => (
          <div key={i}>
            <dt>{['Width · X', 'Depth · Y', 'Height · Z'][i]}</dt>
            <dd>{mmSize(n)} mm</dd>
          </div>
        ))}
        <div>
          <dt>Surface area</dt>
          <dd>{mmSize(body.area)} mm²</dd>
        </div>
        <div>
          <dt>Volume</dt>
          <dd>{mmSize(body.mesh.volume / 1000)} cm³</dd>
        </div>
      </dl>
      <button className="soft wide" onClick={() => ed.use('move')}>
        <Move size={16} />
        Move entire body
      </button>
      <button className="soft wide" onClick={() => ed.startSplit()}>
        <SplitSquareHorizontal size={16} />
        Split body
      </button>
      <button className="soft wide" onClick={() => ed.startSculpt(f.id)} disabled={!!ed.builderIssue}>
        <Brush size={16} /> {f.sculpted ? 'Edit sculpt' : 'Sculpt a copy'}
      </button>
      <BodyColors body={f} />
      <div className="actions">
        <button onClick={() => ed.duplicate()}>
          <Copy size={16} />
          Duplicate
        </button>
        <button title="Delete body" onClick={() => ed.show('delete')}>
          <Trash2 size={16} />
        </button>
      </div>
    </section>
  )
}
function Sidebar() {
  return (
    <aside>
      <Tree />
      {ed.profilePull && ed.regions ? (
        <div className="empty profile-help">
          <Blend size={24} />
          <strong>{ed.profilePull.item.name} · Closed profile</strong>
          <p>
            {ed.profilePull.hasOpenings && !ed.regions.support
              ? 'Pull the shaded area to create a separate body with its openings.'
              : ed.regions.support
                ? 'Drag away from the face to add material, or push into it to cut. Type a signed distance for an exact size.'
                : 'Drag the arrow or type a height to make a solid.'}
          </p>
          <button className="soft" onClick={() => ed.usePathRegions(ed.profilePull!.item)}>
            Select multiple areas
          </button>
        </div>
      ) : ed.tool === 'combine' && !ed.compact ? (
        <CombinePanel />
      ) : ed.batch ? (
        <BatchDetails group={ed.batch} />
      ) : ed.surface ? (
        <SurfaceDetails edit={ed.surface} />
      ) : ed.direct ? (
        <EdgeDetails edge={ed.direct} />
      ) : ed.selectedBody && ed.sel ? (
        <BodyProperties f={ed.sel} />
      ) : ed.sel ? (
        <Properties key={ed.sel.id} f={ed.sel} />
      ) : (
        <div className="empty">
          <BoxSelect size={29} />
          <strong>No selection</strong>
          <p>Tap a face to select it. Tap the same face again to select the whole body.</p>
        </div>
      )}
    </aside>
  )
}
function CombinePanel() {
  const c = ed.combo!,
    roots = ed.roots
  const options = Object.fromEntries(roots.map((f) => [f.id, f.name]))
  const swap = () => {
    ;[c.a, c.b] = [c.b, c.a]
    ed.notify()
  }
  return (
    <div className="combine-panel floating">
      <div className="section-h">
        <DrawIcon name="combine" />
        {ed.editingCombination ? 'Edit combination' : 'Combine'}
        <div className="spacer" />
        <button title="Cancel combination" onClick={() => ed.use('select')}>
          <X size={17} />
        </button>
      </div>
      {roots.length < 2 ? (
        <>
          <p>Sketch a second overlapping shape on the same plane to combine two bodies.</p>
          <div className="pair">
            <button className="soft" onClick={() => ed.use('rect')}>
              Rectangle
            </button>
            <button className="soft" onClick={() => ed.use('circle')}>
              Circle
            </button>
          </div>
        </>
      ) : (
        <>
          <div className="tabs">
            {(['join', 'cut', 'intersect'] as const).map((op) => (
              <button
                className={op === c.op ? 'on' : ''}
                key={op}
                onClick={() => {
                  c.op = op
                  ed.notify()
                }}
              >
                {opName[op]}
              </button>
            ))}
          </div>
          <div className="operand">
            <div>
              <small>Target</small>
              <Choice
                label="Target body"
                value={c.a}
                opts={options}
                onChange={(a) => {
                  if (c.b === a) swap()
                  else c.a = a
                  ed.notify()
                }}
              />
            </div>
            <button title="Swap bodies" disabled={!c.b} onClick={swap}>
              <ArrowLeftRight size={17} />
            </button>
            <div>
              <small>Tool</small>
              <Choice
                label="Tool body"
                value={c.b}
                opts={{ '': 'Pick a body', ...options }}
                onChange={(b) => {
                  if (c.a === b && c.b) swap()
                  else if (c.a !== b) c.b = b
                  ed.notify()
                }}
              />
            </div>
          </div>
          <p>
            {
              {
                cut: 'Remove the tool from the target.',
                join: 'Merge both volumes into one body.',
                intersect: 'Keep only the shared volume.',
              }[c.op]
            }{' '}
            {ed.editingCombination
              ? 'Preview shows this step alone.'
              : roots.some((f) => [c.a, c.b].includes(f.id) && !f.h) &&
                'Sketches take the other height or 10 mm.'}
          </p>
          <div className="pair">
            <label>
              <input
                type="checkbox"
                checked={ed.preview}
                onChange={() => {
                  ed.preview = !ed.preview
                  ed.notify()
                }}
              />
              Preview
            </label>
            <button className="primary" disabled={!c.b || !!ed.visibleError} onClick={() => ed.combine()}>
              {ed.editingCombination ? 'Update' : 'Apply'}
            </button>
          </div>
        </>
      )}
    </div>
  )
}
function OffsetPanel({ f }: { f: Feature }) {
  const [gap, setGap] = useState(3)
  const [inside, setInside] = useState(true)
  const [rounded, setRounded] = useState(false)
  const [onFace, face] = useState(true)
  const picked = ed.selectedFace
  const top = ed.canSupport(f) && !picked
  const source = picked
    ? f
    : top
      ? onFace
        ? f
        : undefined
      : !f.h
        ? ed.fs.find((a) => a.id === f.support)
        : undefined
  let result: ReturnType<typeof offsetProfiles> | undefined,
    warning = ''
  try {
    result = offsetProfiles(f, inside ? -gap : gap, rounded, source, picked)
    if (ed.fs.length + result.profiles.length > 500)
      throw Error('These outlines exceed the 500 item project limit.')
  } catch (e) {
    warning = e instanceof Error ? e.message : 'Could not make this offset.'
  }
  function create() {
    if (!result || warning) return
    const profiles = result.profiles.map((p) =>
      source
        ? {
            ...p,
            ...targetFor(ed.doc, source),
            on: p.on ?? (f.h ? { of: source.id, key: 'top' } : f.on),
            z: f.h ? p.z : f.z,
          }
        : p,
    )
    ed.panel = null
    ed.sideOpen = !ed.compact
    ed.tool = 'extrude'
    ed.update({ features: [...ed.fs, ...profiles], selected: profiles[0].id })
    if (profiles.length > 1) ed.startRegions()
    else ed.stage?.reveal(profiles[0])
  }
  return (
    <>
      {result && (
        <svg viewBox="0 0 300 160" className="rule-sketch" aria-label="Offset preview">
          <path d={result.paths[0]} stroke="#677892" strokeWidth="1.6" strokeDasharray="5 3" fill="none" />
          <path
            d={result.paths.slice(1).join(' ')}
            fillRule="evenodd"
            stroke="#1f5ded"
            strokeWidth="2"
            strokeLinejoin="round"
            fill="#2c6dff1c"
          />
        </svg>
      )}
      <div className="fields">
        <div className="row">
          Direction
          <Choice
            label="Offset direction"
            value={inside ? 'in' : 'out'}
            opts={{ in: 'Inward', out: 'Outward' }}
            onChange={(v) => setInside(v === 'in')}
          />
        </div>
        <div className="row">
          Distance
          <NumberBox label="Offset distance" value={gap} min={0.001} onChange={setGap} />
        </div>
        {f.shape !== 'circle' && (
          <div className="row">
            Joins
            <Choice
              label="Offset corners"
              value={rounded ? 'round' : 'sharp'}
              opts={{ sharp: 'Sharp', round: 'Rounded' }}
              onChange={(v) => setRounded(v === 'round')}
            />
          </div>
        )}
        {picked && (
          <div className="row">
            Sketch on<strong>{faceName(ed.fs, picked)}</strong>
          </div>
        )}
        {top && (
          <div className="row">
            Sketch on
            <Choice
              label="Offset plane"
              value={onFace ? 'top' : 'base'}
              opts={{ top: 'Top face', base: 'Base plane' }}
              onChange={(v) => face(v === 'top')}
            />
          </div>
        )}
      </div>
      {warning ? (
        <p className="error" role="alert">
          {warning}
        </p>
      ) : (
        <p>
          The dashed line is the original profile. The blue outline becomes a new sketch.{' '}
          {source
            ? 'Push in to cut or pull out to add material.'
            : 'Use Regions to extrude between two outlines.'}
        </p>
      )}
      <button className="primary wide" disabled={!!warning} onClick={create}>
        Create offset
      </button>
    </>
  )
}
function ConstraintPanel({ f }: { f: Feature }) {
  const pts = vertices(f),
    n = pts.length,
    i = ed.vertex
  const [other, choose] = useState((i + 1) % n)
  const [notice, warn] = useState('')
  const rules = f.rules || []
  const free = n <= 128 ? constraintStatus(sketchOf(f)).freedom : undefined
  const length = distance(pts[i], pts[(i + 1) % n])
  const apply = (rule: ProfileRule, dimensionEdit = false) => {
    try {
      const exists = rules.some((r) => matchRule(r, rule))
      if (exists && !dimensionEdit) ed.edit({ rules: rules.filter((r) => !matchRule(r, rule)) })
      else {
        const result = setRule(f, rule)
        ed.update({ features: ed.fs.map((a) => (a.id === f.id ? result : a)) })
      }
      warn('')
    } catch (e) {
      warn(e instanceof Error ? e.message : 'Cannot apply this constraint.')
    }
  }
  const toggle = (rule: ProfileRule, title: string) => {
    const active = rules.some((r) => matchRule(r, rule))
    return (
      <button
        className={active ? 'soft' : ''}
        aria-pressed={active}
        key={rule.type}
        onClick={() => apply(rule)}
      >
        {active && <Check size={13} />}
        {title}
      </button>
    )
  }
  const xs = pts.map((p) => p[0]),
    ys = pts.map((p) => p[1])
  const x = Math.min(...xs),
    y = Math.min(...ys),
    w = Math.max(...xs) - x,
    h = Math.max(...ys) - y
  const k = Math.min(268 / w, 108 / h)
  const drawn = pts.map(([a, b]) => [150 + (a - x - w / 2) * k, 70 - (b - y - h / 2) * k])
  const locked = rules.find((r) => r.type === 'length' && r.i === i)
  return (
    <>
      <div className="constraint-heading">
        <strong>
          Point {i + 1} · Edge {i + 1}
        </strong>
        {free !== undefined && <span>{free === 0 ? 'Fully defined' : free + ' degrees of freedom'}</span>}
      </div>
      <svg
        className="rule-sketch"
        viewBox="0 0 300 140"
        aria-label="Pick another edge to relate it to the blue edge"
      >
        <polygon points={drawn.map((p) => p.join(',')).join(' ')} fill="#e8effd" />
        {drawn.map(([x, y], index) => {
          const [u, v] = drawn[(index + 1) % n]
          return (
            <g
              key={index}
              onClick={() => {
                if (index !== i) {
                  choose(index)
                  warn('')
                }
              }}
            >
              <line
                x1={x}
                y1={y}
                x2={u}
                y2={v}
                stroke={index === i ? '#1959ef' : index === other ? '#de7815' : '#7085a7'}
                strokeWidth={index === i || index === other ? 4 : 1.5}
                strokeLinecap="round"
              />
              <line x1={x} y1={y} x2={u} y2={v} stroke="transparent" strokeWidth="14" />
            </g>
          )
        })}
        <circle cx={drawn[i][0]} cy={drawn[i][1]} r="5" fill="#1959ef" stroke="white" strokeWidth="2" />
      </svg>
      <div className="rule-buttons">
        {toggle({ type: 'fixed', i }, 'Pin point')}
        {toggle({ type: 'horizontal', i }, 'Horizontal')}
        {toggle({ type: 'vertical', i }, 'Vertical')}
      </div>
      <div className="row">
        {toggle({ type: 'length', i, value: length }, 'Lock length')}
        <NumberBox
          label="Driving length"
          min={0.001}
          max={15000}
          value={locked?.value ?? length}
          onChange={(value) => apply({ type: 'length', i, value }, true)}
        />
      </div>
      <div className="row">
        <span>
          Relate to <strong style={{ color: '#b9600a' }}>orange edge</strong>
        </span>
        <Choice
          label="Reference edge"
          opts={Object.fromEntries(pts.flatMap((_, j) => (j === i ? [] : [[String(j), 'Edge ' + (j + 1)]])))}
          value={String(other)}
          onChange={(s) => {
            choose(Number(s))
            warn('')
          }}
        />
      </div>
      <div className="rule-buttons">
        {toggle({ type: 'equal', i, j: other }, 'Equal')}
        {toggle({ type: 'parallel', i, j: other }, 'Parallel')}
        {toggle({ type: 'perpendicular', i, j: other }, 'Perpendicular')}
      </div>
      {notice ? (
        <p role="alert" className="error">
          {notice}
        </p>
      ) : (
        <p>
          Blue marks the active edge. Tap a second edge in the diagram to relate them. Directions use the
          original sketch axes.
        </p>
      )}
      {rules.length > 0 && (
        <details>
          <summary>
            All constraints ({rules.length}) <ChevronDown size={15} />
          </summary>
          {rules.map((r, index) => (
            <div key={index} className="saved-rule">
              <span>
                {r.type === 'fixed' ? 'Point ' : 'Edge '}
                {r.i + 1}
                {r.j !== undefined ? ' and ' + (r.j + 1) : ''} ·{' '}
                {r.type === 'length' ? round(r.value!) + ' mm' : r.type}
              </span>
              <button
                title={'Remove constraint ' + (index + 1)}
                onClick={() => {
                  ed.edit({ rules: rules.filter((_, k) => k !== index) })
                  warn('')
                }}
              >
                <X size={16} />
              </button>
            </div>
          ))}
          <button
            className="soft"
            onClick={() => {
              ed.edit({ rules: undefined })
              warn('')
            }}
          >
            Clear constraints
          </button>
        </details>
      )}
      <button className="primary wide" onClick={() => ed.show(null)}>
        Done
      </button>
    </>
  )
}
function PointBar({ f }: { f: Feature }) {
  const pts = vertices(f),
    i = ed.vertex,
    n = pts.length
  const a = pts[i],
    b = pts[(i + 1) % n],
    mode = ed.pointMode
  const select = (i: number) => {
    ed.vertex = (i + n) % n
    ed.notify()
  }
  return (
    <div className="context floating point-bar">
      <div>
        <Choice
          label="Edit mode"
          value={mode}
          opts={{ point: 'Point', edge: 'Edge', corner: 'Corner' }}
          onChange={(v) => {
            ed.pointMode = v
            ed.notify()
          }}
        />
        <button title="Previous point" onClick={() => select(i - 1)}>
          <ChevronRight size={16} style={{ transform: 'rotate(180deg)' }} />
        </button>
        <span>
          {i + 1} / {n}
        </span>
        <button title="Next point" onClick={() => select(i + 1)}>
          <ChevronRight size={16} />
        </button>
        <button
          title="Constraints"
          aria-label="Constraints"
          className="rule-trigger soft"
          onClick={() => ed.show('constraints')}
        >
          <Link2 size={15} />
          {f.rules?.length || ''}
        </button>
        <button className="close-tool" title="Finish editing points" onClick={() => ed.use('select')}>
          <Check size={18} />
        </button>
      </div>
      <div key={mode}>
        {mode === 'point' ? (
          <>
            <span>{f.plane === 'yz' ? 'Y' : isMain(f.plane) ? 'X' : 'Across'}</span>
            <NumberBox
              small
              label="Point horizontal"
              value={a[0]}
              onChange={(x) => ed.reshape({ kind: 'point', point: [x, a[1]] })}
            />
            <span>{!isMain(f.plane) ? 'Up' : f.plane && f.plane !== 'xy' ? 'Z' : 'Y'}</span>
            <NumberBox
              small
              label="Point vertical"
              value={a[1]}
              onChange={(y) => ed.reshape({ kind: 'point', point: [a[0], y] })}
            />
            <button className="soft" title="Insert midpoint" onClick={() => ed.reshape({ kind: 'add' })}>
              <Plus size={16} />
            </button>
            <button title="Delete point" disabled={n <= 3} onClick={() => ed.reshape({ kind: 'remove' })}>
              <Trash2 size={15} />
            </button>
          </>
        ) : mode === 'edge' ? (
          <>
            <NumberBox
              small
              label="Edge length"
              min={0.001}
              value={distance(a, b)}
              onChange={(value) => ed.reshape({ kind: 'length', value })}
            />
            <NumberBox
              small
              label="Edge angle"
              min={-360}
              max={360}
              unit="°"
              value={angleOf(sub(b, a))}
              onChange={(value) => ed.reshape({ kind: 'angle', value })}
            />
            <button className="soft" title="Make horizontal" onClick={() => ed.reshape({ kind: 'horizontal' })}>
              H
            </button>
            <button className="soft" title="Make vertical" onClick={() => ed.reshape({ kind: 'vertical' })}>
              V
            </button>
          </>
        ) : (
          <>
            <NumberBox
              small
              label="Corner size"
              min={0.01}
              value={ed.cornerSize}
              onChange={(size) => {
                ed.cornerSize = size
                ed.notify()
              }}
            />
            <button className="soft" onClick={() => ed.reshape({ kind: 'chamfer', value: ed.cornerSize })}>
              Bevel
            </button>
            <button className="soft" onClick={() => ed.reshape({ kind: 'fillet', value: ed.cornerSize })}>
              Round
            </button>
            <button
              className="soft"
              title="Round all corners"
              onClick={() => {
                try {
                  const result = roundAll(f, ed.cornerSize)
                  ed.vertex = 0
                  ed.update({ features: ed.fs.map((a) => (a.id === f.id ? result : a)) })
                } catch (e) {
                  ed.toast(e instanceof Error ? e.message : 'Could not round this polygon.')
                }
              }}
            >
              All
            </button>
          </>
        )}
      </div>
    </div>
  )
}
function ResumeFinish({ f, full = false }: { f?: Feature; full?: boolean }) {
  const spec = f?.edgeFinish
  if (!spec || !f?.sourceSTEP || !f.mesh || f.hidden || !f.h || (full && spec.detail)) return null
  const name = spec.kind === 'fillet' ? 'round' : 'chamfer'
  const label = spec.detail ? 'Edit edges' : 'Adjust ' + name
  const size = spec.detail ? '' : (spec.kind === 'fillet' ? 'R ' : '') + spec.size + ' mm'
  return (
    <button
      className={full ? 'soft resume-prop' : 'finish-again floating'}
      title={
        (spec.detail ? 'Edit the saved edge profile' : 'Drag the saved finish or enter a new size') +
        ' · ' +
        spec.keys.length +
        (spec.keys.length === 1 ? ' edge' : ' edges')
      }
      aria-label={spec.detail ? 'Edit edge profile' : 'Adjust edge finish'}
      onClick={() => ed.resumeFinish()}
    >
      <DrawIcon name={spec.kind} />
      {label}
      {size && <strong>{size}</strong>}
    </button>
  )
}
function ContextBar() {
  const f = ed.sel
  if (ed.tool === 'combine') return ed.compact || !ed.sideOpen ? <CombinePanel /> : null
  if (ed.tool === 'vertices' && f?.points) return <PointBar f={f} />
  if (ed.tool === 'regions' && ed.regions) {
    const r = ed.regions
    const total = r.areas.reduce((sum, a, i) => sum + (r.picked.has(i) ? a.area : 0), 0)
    return (
      <div
        className={'context floating region-bar' + (r.pull ? ' profile-bar' : '')}
        data-profile-pull={r.pull ? 'ready' : undefined}
      >
        <span>
          {r.pull ? 'Profile' : r.picked.size + ' / ' + r.areas.length + (ed.compact ? '' : ' areas')}
        </span>
        {!ed.compact && <span className="volume">{round(total)} mm²</span>}
        {r.support && (
          <Choice
            label="Region operation"
            value={r.pull?.distance ? (r.pull.distance < 0 ? 'cut' : r.op === 'new' ? 'new' : 'join') : r.op}
            opts={{ new: 'New body', join: 'Union', cut: 'Subtract' }}
            onChange={(op) => {
              r.op = op
              ed.notify()
            }}
          />
        )}
        {!r.pull && (
          <NumberBox
            small
            label="Region height"
            value={r.height}
            min={0.1}
            onChange={(n) => {
              r.height = n
              ed.notify()
            }}
          />
        )}
        {r.pull && !ed.compact && (
          <button className="soft" onClick={() => ed.openPath(r.pull!.item)}>
            Edit path
          </button>
        )}
        <button className="primary" disabled={!r.picked.size} onClick={() => ed.applyRegions()}>
          {r.pull
            ? r.pull.distance
              ? Math.abs(r.pull.distance) + ' mm'
              : (r.op === 'cut' ? 'Cut ' : 'Extrude ') + r.height + ' mm'
            : 'Extrude ' + (r.picked.size || '')}
        </button>
        <button className="close-tool" title="Cancel regions" onClick={() => ed.use('select')}>
          <X size={17} />
        </button>
      </div>
    )
  }
  if (ed.tool === 'select') {
    if (ed.batch) return <BatchTools group={ed.batch} />
    if (ed.surface) return <SurfaceTools edit={ed.surface} />
    if (ed.direct) return <EdgeTools edge={ed.direct} />
    const face = ed.selectedFace,
      pick = ed.highlighted
    if (ed.selectedBody && f)
      return (
        <div
          role="toolbar"
          aria-label="Body selection"
          className="context floating body-tools"
          data-selection="body"
        >
          <span className="picked-body" role="status">
            <Box size={17} />
            <strong>Body</strong>
            <span>{f.name}</span>
          </span>
          <ResumeFinish f={f} />
          <MoreBodies />
          <button className="soft" title="Move body" aria-label="Move body" onClick={() => ed.use('move')}>
            <Move size={16} />
            <span>Move</span>
          </button>
          <button
            className="soft"
            title="Duplicate body"
            aria-label="Duplicate body"
            onClick={() => ed.duplicate()}
          >
            <Copy size={16} />
            <span>Duplicate</span>
          </button>
          <button
            className="soft"
            title="Fit selected body (Space)"
            aria-label="Fit selected body"
            onClick={() => ed.stage?.focusSelection()}
          >
            <Maximize size={16} />
          </button>
          <button className="soft" title="Export body" onClick={() => ed.show('export')}>
            <Upload size={16} />
          </button>
          <button title="Clear selection" onClick={() => ed.select('')}>
            <X size={18} />
          </button>
        </div>
      )
    if (!face && pick?.kind !== 'face') return null
    const label =
      pick?.kind === 'face' && pick.merged
        ? 'Joined face'
        : face
          ? faceName(ed.fs, face)
          : pick?.kind === 'face' && pick.flat
            ? 'Flat face'
            : 'Curved face'
    return (
      <div
        role="toolbar"
        aria-label="Face selection"
        data-selection="face"
        className={'context floating face-tools' + (face ? ' drawing-face' : '')}
      >
        <span title={label} role="status">
          {label}
          {pick?.kind === 'face' && (
            <small>
              {ed.diameter
                ? (ed.diameter.count > 1 ? ed.diameter.count + ' × ' : '') +
                  ed.diameter.name +
                  ' · Ø ' +
                  ed.diameter.size +
                  ' mm'
                : mmSize(pick.area) + ' mm²'}
            </small>
          )}
        </span>
        <ResumeFinish f={f} />
        <button
          className="soft select-body"
          title="Select body · Click the same face again"
          aria-label="Select body"
          onClick={() =>
            ed.selectBody(pick?.mesh || ed.stage?.meshes.find((m) => m.id === resultRoot(ed.doc, f)?.id))
          }
        >
          <Box size={17} />
          <span>Select body</span>
        </button>
        {pick?.kind === 'face' && (
          <button
            className="soft focus-face"
            title="Focus face (Space)"
            aria-label="Focus face"
            onClick={() => ed.stage?.focusSelection()}
          >
            <Maximize size={16} />
          </button>
        )}
        {ed.canPress && <SurfaceAction />}
        {ed.canPress && (
          <button
            className="soft trace-face"
            aria-label="Trace face"
            title="Trace face · Sketch, DXF or SVG"
            onClick={() => ed.show('outline')}
          >
            <ScanLine size={16} />
          </button>
        )}
        {pick?.kind === 'face' && pick.flat && (ed.stage?.meshes.length || 0) > 1 && (
          <button
            className="soft align-reference"
            title="Align faces (Q)"
            aria-label="Align faces"
            onClick={() => ed.startAlignment()}
          >
            <Crosshair size={17} />
          </button>
        )}
        {face && (
          <>
            <button className="soft" title="Rectangle on face" onClick={() => ed.use('rect')}>
              <VectorSquare size={16} />
            </button>
            <button className="soft" title="Circle on face" onClick={() => ed.use('circle')}>
              <DrawIcon name="circle" />
            </button>
            <button className="soft" title="Path on face" onClick={() => ed.use('path')}>
              <Route size={16} />
            </button>
            <button className="soft" title="Hole on face" onClick={() => ed.use('holes')}>
              <CircleDot size={16} />
            </button>
            <button className="soft" title="Offset on face" onClick={() => ed.show('offset')}>
              <SquareStack size={16} />
            </button>
          </>
        )}
        {!(ed.compact && face && ed.canPress) && (
          <button title="Clear face" onClick={() => ed.select('')}>
            <X size={16} />
          </button>
        )}
      </div>
    )
  }
  return (
    <div
      className={
        'context floating ' + (ed.drawing ? 'draw-options' : ed.tool === 'measure' ? 'measure-options' : '')
      }
    >
      {ed.drawing ? (
        <>
          <Choice
            label="Draw on plane"
            value={
              ed.drawingGuide
                ? 'guide.' + ed.activeGuide
                : ed.face
                  ? ed.customFace
                    ? 'face'
                    : ed.face.of
                  : ed.support || ed.workplane
            }
            opts={{
              ...(ed.face && ed.customFace ? { face: faceName(ed.fs, ed.face) } : {}),
              'new-plane': '+ Construction plane',
              ...Object.fromEntries((ed.doc.planes || []).map((p) => ['guide.' + p.id, p.name])),
              ...(isMain(ed.workplane) ? {} : { [ed.workplane]: planeName(ed.workplane) }),
              xy: 'XY · Top',
              xz: 'XZ · Front',
              yz: 'YZ · Right',
              ...Object.fromEntries(
                ed.fs
                  .filter((a) => a.h && a.op !== 'cut' && !a.hidden && !a.revolve)
                  .map((a) => [a.id, 'On ' + a.name]),
              ),
            }}
            onChange={(s) => ed.setPlane(s)}
          />
          <Choice
            label="Sketch shape"
            value={ed.tool}
            opts={{
              rect: 'Rectangle',
              circle: 'Circle',
              polygon: 'Polyline',
              regular: 'Polygon',
              slot: 'Slot',
              freehand: 'Freehand',
            }}
            onChange={(s) => ed.use(s)}
          />
          {ed.tool === 'regular' && (
            <>
              <span>Sides</span>
              <NumberBox
                small
                label="Sides"
                value={ed.sides}
                min={3}
                max={64}
                unit=""
                onChange={(n) => {
                  ed.sides = Math.round(n)
                  ed.notify()
                }}
              />
            </>
          )}
          {ed.tool === 'slot' && (
            <>
              <span>Width</span>
              <NumberBox
                small
                label="Slot width"
                value={ed.slotWidth}
                min={0.1}
                max={500}
                onChange={(n) => {
                  ed.slotWidth = n
                  ed.notify()
                }}
              />
            </>
          )}
          {ed.tool === 'rect' && (
            <button
              className={'square ' + (ed.square ? 'soft' : '')}
              onClick={() => {
                ed.square = !ed.square
                ed.notify()
              }}
            >
              <Square size={16} />
              Square
            </button>
          )}
          <button
            className={'square keep ' + (ed.keepDrawing ? 'soft' : '')}
            aria-pressed={ed.keepDrawing}
            title="Draw multiple profiles before extruding"
            onClick={() => {
              ed.keepDrawing = !ed.keepDrawing
              ed.notify()
            }}
          >
            <SquareStack size={16} />
            {ed.compact ? '2D' : 'Stay in 2D'}
          </button>
          {ed.tool === 'polygon' && (
            <button className="soft" disabled={ed.points.length < 3} onClick={() => ed.polygon()}>
              Close loop
            </button>
          )}
        </>
      ) : ed.tool === 'measure' ? (
        <>
          <InspectPanel />
          {(ed.stage?.meshes.length || 0) > 1 && (
            <button
              className="soft check-measure"
              title="Check interference"
              aria-label="Check interference"
              onClick={() => ed.inspectFit()}
            >
              <ScanSearch size={17} />
              <span>Interference</span>
            </button>
          )}
          <button className="soft" title="Section view (X)" onClick={() => ed.use('section')}>
            Section
          </button>
          <button title="Model measurements" onClick={() => ed.show('metrics')} className="volume">
            {round((ed.stage?.meshes.reduce((s, m) => s + m.volume, 0) || 0) / 1000)} cm³
            <ChevronRight size={13} />
          </button>
        </>
      ) : !f ? (
        'Select an item'
      ) : ed.tool === 'revolve' ? (
        <>
          <span>{f.revolve ? 'Revolved' : 'Around left edge'}</span>
          <button
            className="primary"
            onClick={() => {
              ed.edit(
                f.revolve
                  ? { revolve: undefined, h: 0 }
                  : {
                      revolve: { angle: 360, offset: f.shape === 'circle' ? 5 : 0 },
                      h: 1,
                      rotation: 0,
                      size: 0,
                    },
              )
              ed.use('select')
              ed.stage?.fit()
            }}
          >
            {f.revolve ? 'To sketch' : 'Revolve'}
          </button>
        </>
      ) : ed.tool === 'move' ? (
        <>
          {resultRoot(ed.doc, f) ? (
            <>
              <Choice
                label="Move scope"
                value={ed.whole ? 'body' : 'feature'}
                opts={{ body: 'Body', feature: 'Feature' }}
                onChange={(value) => ed.setScope(value === 'body')}
              />
              {ed.whole && (
                <button className="soft" title="Move or copy bodies" onClick={() => ed.show('transform')}>
                  By value
                </button>
              )}
            </>
          ) : (
            <span>Drag to move</span>
          )}
          <button className="soft" onClick={() => ed.show('align')}>
            Align
          </button>
          {(!ed.compact || !ed.whole || !f.h) && (
            <button className="soft" onClick={() => ed.duplicate()}>
              Duplicate
            </button>
          )}
        </>
      ) : (
        <>
          {!f.through && (
            <span>
              {finish() ? (ed.tool === 'fillet' ? 'Fillet' : 'Chamfer') : f.op === 'cut' ? 'Depth' : 'Height'}
            </span>
          )}
          {f.through ? (
            <button className="soft" title="Set a finite depth" onClick={() => ed.edit({ through: false })}>
              Set depth
            </button>
          ) : (
            <NumberBox
              small
              label="Tool amount"
              value={finish() ? f.size : f.h}
              onChange={(n) => ed.amount(n)}
              min={!finish() && f.support ? -10000 : 0}
              max={finish() ? maxSize(f) : 10000}
            />
          )}
          {finish() && (
            <Choice
              label="Finish edges"
              value={f.rim}
              opts={{ top: 'Top', bottom: 'Bottom', both: 'Both' }}
              onChange={(rim) => ed.edit({ rim })}
            />
          )}
          {finish() && (
            <button
              className="soft"
              title="Replace the rim finish with selected edges"
              onClick={() =>
                ed.pickEdges({ mode: ed.tool === 'chamfer' ? 'chamfer' : 'fillet', replaceRim: true })
              }
            >
              Pick edges
            </button>
          )}
          {ed.tool === 'extrude' && canCenter(f) && (
            <>
              <Direction f={f} bar />
              {f.shape === 'rect' && !f.h && !f.radius && !f.pathLink && (
                <button
                  className="soft cube-pull"
                  aria-label="Make cube"
                  title="Use the width for all three dimensions"
                  onClick={() => {
                    ed.edit({ equalSides: true, h: f.w })
                    ed.stage?.fit()
                  }}
                >
                  <Box size={17} />
                  {!ed.compact && 'Cube'}
                </button>
              )}
            </>
          )}
          {ed.tool === 'extrude' && f.points && !f.outlines && !f.pattern && ed.compact && (
            <button className="soft" title="Edit points" onClick={() => ed.use('vertices')}>
              <PenLine size={16} />
            </button>
          )}
          {ed.tool === 'extrude' && f.support && (
            <Choice
              label="Extrusion type"
              value={f.through ? 'through' : f.op}
              opts={{ join: 'Union', cut: 'Subtract', through: 'Through all', new: 'New body' }}
              onChange={(op) => ed.extrusion(op)}
            />
          )}
        </>
      )}
      <button className="close-tool" title="Finish tool" onClick={() => ed.use('select')}>
        {ed.drawing || ed.tool === 'measure' || !f ? <X size={17} /> : <Check size={18} />}
      </button>
    </div>
  )
}
async function save(blob: Blob, name: string) {
  const submitted = () => {
    const ext = name.split('.').pop()?.toLowerCase()
    if (ext && ['planetopart', 'step', 'stl', '3mf', 'glb', 'svg', 'pdf', 'dxf'].includes(ext))
      ed.recordLessonEvent(ext)
  }
  if (await shareNative(blob, name)) return submitted()
  const link = document.createElement('a')
  link.href = URL.createObjectURL(blob)
  link.download = name
  document.body.append(link)
  link.click()
  submitted()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(link.href), 60000)
}
const formats = [
  ['step', 'STEP', 'Editable solids for other CAD tools', FileBox],
  ['stl', 'STL', 'Triangle mesh for 3D printing', Boxes],
  ['3mf', '3MF', 'Body colors for slicers · export only', Boxes],
  ['glb', 'GLB scene', 'Separate colored meshes for Blender and Nomad · visible shape only', Boxes],
  ['sheet', 'Drawing sheet', 'Orthographic views, dimensions, PDF and SVG', FileBox],
  ['dxf', 'DXF', '2D profiles on their local planes', VectorSquare],
  ['planetopart', 'PlaneToPart project', 'All items, dimensions and operations', FileJson],
] as const
let lastQuality = 'quick',
  lastTolerance = 0.01
function Export() {
  const active = useRef<AbortController | null>(null)
  const [status, notice] = useState('')
  useEffect(() => () => active.current?.abort(), [])

  const results = solidChoices(ed.doc)
  const multiple =
    ed.batch && ed.batch.ids.length > 1
      ? ed.batch.ids
      : ed.excluded.size
        ? results.filter((f) => !ed.excluded.has(f.id)).map((f) => f.id)
        : []
  const [scope, choose] = useState(
    results.length > 1 ? (multiple.length > 1 ? '@picked' : multiple[0] || ed.selectedBody?.mesh.id || '') : '',
  )

  const [busy, set] = useState('')
  const [err, error] = useState('')
  const planes = profilePlanes(ed.doc)
  const [dxfPlane, setPlane] = useState<Plane | ''>('')
  const [large, prepare] = useState<{
    blob: Blob
    name: string
    warning: NonNullable<ReturnType<typeof exportLimit>>
  }>()
  const [backedUp, markSaved] = useState(false)
  const [quality, setQuality] = useState(lastQuality)
  const [custom, setCustom] = useState(lastTolerance)
  const current = scope === '@picked' ? exportGroup(ed.doc, multiple) : solidExport(ed.doc, scope)
  const analytic =
    results.length > 0 &&
    !current.features.some((f) => !f.hidden && f.h > 0 && f.mesh && !f.loft && !f.sweep && !f.sourceSTEP)
  const resolution = analytic ? (quality === 'custom' ? custom : Number(quality) || 0) : 0
  async function make(ext: string) {
    if (ext === 'sheet') {
      ed.sheetScope = scope === '@picked' ? '' : scope
      ed.show('sheet')
      return
    }
    if (active.current) return
    const job = new AbortController()
    active.current = job
    set(ext)
    notice(
      ext === 'step'
        ? 'Preparing STEP…'
        : resolution && ['stl', '3mf'].includes(ext)
          ? 'Preparing print surfaces…'
          : '',
    )
    error('')
    try {
      await new Promise((resolve) => setTimeout(resolve, 50))
      job.signal.throwIfAborted()
      const {
        features,
        combines: cs,
        name,
      } = ['stl', 'step', '3mf', 'glb'].includes(ext) ? current : solidExport(ed.doc, '')
      const fs = expand(features)
      let blob: Blob
      let faces = 0
      if (ext === 'planetopart') blob = exportProject(ed.doc)
      else if (ext === 'dxf') blob = drawingDXF(ed.doc, dxfPlane)
      else if (ext === 'step') blob = await writeSTEP(features, cs, job.signal, notice)
      else if (resolution && (ext === 'stl' || ext === '3mf')) {
        blob = await writePrint(features, cs, { format: ext, tolerance: resolution, name }, job.signal, notice)
      } else {
        const meshes = buildSolids(fs, cs)
        if (!meshes.length) throw new Error('Extrude a sketch first, or show a hidden solid.')
        if (ext === 'glb') {
          const { exportScene } = await import('./exchange/glbExport')
          job.signal.throwIfAborted()
          faces = meshes.reduce((n, mesh) => n + mesh.positions.length / 9, 0)
          blob = exportScene(fs, meshes)
        } else blob = ext === '3mf' ? export3MF(ed.doc, meshes) : exportSTL(meshes)
      }
      job.signal.throwIfAborted()
      const filename = name.replace(/[^\p{L}\p{N}_ .-]/gu, '_') + '.' + ext
      const warning = exportLimit(ext, blob.size, faces)
      if (warning) {
        prepare({ blob, name: filename, warning })
        markSaved(false)
        return
      }
      await save(blob, filename)
      if (!job.signal.aborted) {
        if (large && ext === 'planetopart') markSaved(true)
        else ed.show(null)
      }
    } catch (e) {
      if (!job.signal.aborted) error(e instanceof Error ? e.message : 'Could not export this model.')
    } finally {
      if (active.current === job) active.current = null
      set('')
    }
  }
  if (large) {
    const {
      warning: { format, amount, limits },
    } = large
    const release = async () => {
      if (busy) return
      set('large')
      try {
        await save(large.blob, large.name)
        ed.show(null)
      } catch (e) {
        error(e instanceof Error ? e.message : 'Could not save this file.')
      } finally {
        set('')
      }
    }
    return (
      <div className="export-limit">
        <strong>
          {format} ready · {amount}
        </strong>
        <p role="status">
          This file exceeds PlaneToPart’s import limit of {limits}. You can save the full-detail {format}. Save
          a project too if you’ll need to reopen it here.
        </p>
        {err && (
          <p className="error" role="alert">
            {err}
          </p>
        )}
        <button disabled={!!busy} className="primary wide" onClick={release}>
          <Download size={17} />
          Save {format}
        </button>
        <button disabled={!!busy} className="soft wide" onClick={() => make('planetopart')}>
          <FileJson size={17} />
          {backedUp ? 'Save project again' : 'Save project first'}
        </button>
        <button
          disabled={!!busy}
          className="soft wide"
          onClick={() => {
            prepare(undefined)
            error('')
          }}
        >
          Change export settings
        </button>
      </div>
    )
  }
  return (
    <>
      <p>
        Save a project to keep features and operations. GLB converts millimeters to meters and keeps each selected body separate.
      </p>
      {ed.canPress && (
        <button className="soft wide trace-shortcut" onClick={() => ed.show('outline')}>
          <ScanLine size={17} /> Trace face · DXF or SVG
        </button>
      )}
      {results.length > 1 && (
        <div className="scope-selection">
          <span>{scope === '@picked' ? 'STEP, STL, 3MF & GLB' : '3D files & sheet'}</span>
          <Choice
            label="Solids to export"
            value={scope}
            opts={{
              '': ed.excluded.size ? 'All shown in Items' : 'All visible bodies',
              ...(multiple.length > 1 ? { '@picked': multiple.length + ' selected bodies' } : {}),
              ...Object.fromEntries(results.map((a, i) => [a.id, i + 1 + ' · ' + a.name])),
            }}
            onChange={(v) => {
              if (!busy) {
                choose(v)
                error('')
              }
            }}
          />
        </div>
      )}
      {scope === '@picked' && (
        <p>Drawing sheets open with the whole project. Select a single body for a part sheet.</p>
      )}
      {analytic && (
        <>
          <div className="scope-selection">
            <span>STL &amp; 3MF</span>
            <Choice
              label="Mesh quality"
              value={quality}
              opts={{
                quick: 'Quick · as shown',
                '0.02': 'Standard · 0.02 mm',
                '0.01': 'Fine · 0.01 mm',
                '0.005': 'Extra fine · 0.005 mm',
                custom: 'Custom tolerance',
              }}
              onChange={(v) => {
                if (!busy) {
                  lastQuality = v
                  setQuality(v)
                  error('')
                }
              }}
            />
          </div>
          {quality === 'custom' && (
            <div className="scope-selection">
              <span>Surface tolerance</span>
              <NumberBox
                small
                label="Print tolerance"
                min={0.001}
                max={0.1}
                value={custom}
                onChange={(v) => {
                  if (!busy) {
                    lastTolerance = v
                    setCustom(v)
                    error('')
                  }
                }}
              />
            </div>
          )}
          {!!resolution && (
            <p className="print-note">
              Rebuilds curves from the solid. Smaller tolerances take longer. Maximum 500,000 triangles.
            </p>
          )}
        </>
      )}
      {!!results.length && !analytic && (
        <p className="print-note">
          The selection includes a mesh. STL and 3MF use the displayed triangles. Select a solid by itself for
          finer detail.
        </p>
      )}
      {planes.length > 1 && (
        <>
          <div className="scope-selection">
            <span>DXF profiles</span>
            <Choice
              label="DXF planes"
              opts={{ '': 'All orientations', ...Object.fromEntries(planes.map((p) => [p, planeName(p)])) }}
              value={dxfPlane}
              onChange={(v) => {
                if (!busy) setPlane(v)
              }}
            />
          </div>
          <p className="print-note" role="note">
            {dxfPlane
              ? 'DXF includes visible profiles in this orientation.'
              : 'DXF places profiles from ' +
                planes.length +
                ' orientations in their own local coordinates. They may overlap.'}{' '}
            For a cut outline through a solid, use Section.
          </p>
        </>
      )}
      {busy && !!status && (
        <div role="status" className="job-status">
          <span>{status}</span>
          {status !== foreground && (
            <button className="soft" onClick={() => active.current?.abort()}>
              Cancel export
            </button>
          )}
        </div>
      )}
      {err && (
        <p className="error" role="alert">
          {err}
        </p>
      )}
      {formats.map(([ext, title, hint, I]) => (
        <button key={ext} disabled={!!busy} onClick={() => make(ext)} className="format">
          <I />
          <div>
            <strong>{title}</strong>
            <small>{busy === ext ? 'Building file…' : hint}</small>
          </div>
          <Download size={17} />
        </button>
      ))}
      {!!results.length && (
        <button className="format" disabled={!!busy} onClick={() => ed.show('designReview')}>
          <FileBox />
          <div>
            <strong>Design review</strong>
            <small>All visible bodies · Compare changes, export a parts list or save a ZIP</small>
          </div>
          <ArrowRight size={17} />
        </button>
      )}
    </>
  )
}
function Rename() {
  const item = ed.panel === 'itemName'
  const [name, set] = useState(item ? ed.sel!.name : ed.doc.name)
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault()
        if (!name.trim()) return
        item ? ed.edit({ name: name.trim() }) : ed.update({ name: name.trim() })
        ed.show(null)
      }}
    >
      <input
        className="name"
        autoFocus
        onFocus={(e) => e.target.select()}
        maxLength={48}
        value={name}
        onChange={(e) => set(e.target.value)}
        aria-label="Name"
      />
      <button className="primary wide">Save name</button>
    </form>
  )
}
function Help() {
  return (
    <div className="help">
      <button className="soft wide" onClick={() => explainTool()}>
        <CircleHelp size={17} /> What does this do? · See examples
      </button>
      <button className="soft wide" onClick={() => ed.show('learn')}>
        <GraduationCap size={17} />
        Guided builds and skill practice
      </button>
      <section className="engine-credit" aria-label="Open CASCADE Technology">
        <p>
          PlaneToPart uses <strong>Open CASCADE Technology 8.0.1</strong> for exact solids and STEP files under
          the GNU LGPL 2.1 with the Open CASCADE exception.
        </p>
        {import.meta.env.VITE_PTP_LOCAL_CREDITS === 'workshop' && (
          <a href="./licenses/index.html" target="_blank" rel="noopener noreferrer">
            License, source and library replacement
          </a>
        )}
        <details className="software-notices">
          <summary>Software and font licenses</summary>
          <pre tabIndex={0} aria-label="Third-party licenses">
            {softwareNotices.trim() + '\n\n' + fontNotices}
          </pre>
        </details>
      </section>
      <h4>Find a tool</h4>
      <p>
        Tap the magnifying glass or open the project menu and choose Find tools and items. Type a name or a
        familiar word like “round”, “bevel” or “cut”. On a keyboard, press / or Ctrl / ⌘ + K. Use the arrows and
        Enter to run a command.
      </p>
      <h4>From sketch to solid</h4>
      <p>
        Choose New design. Drag a rectangle on the grid or tap two corners. Turn on Square for equal sides. Drag
        the blue arrow up, or enter a height. Tap Cube to use the width for all three dimensions. Choose
        Symmetric to grow equally on both sides. For a sharp rectangle or a circle, use Draft angle in
        Properties to taper the solid. Dimension fields accept arithmetic, fractions and units such as 3/8 in or
        25 + 5 mm. Tap a unit beside a number to open the text keyboard for expressions on a phone.
      </p>
      <h4>Trace a picture</h4>
      <p>
        Choose Trace picture in the project menu. Use a PNG, JPG, WebP or GIF with clear outlines. Select a flat
        face first to raise or engrave a logo. Use Open file to start a separate design.
      </p>
      <p>
        Choose Set scale and mark two points with a known distance, such as two hole centers. Enter the distance
        in millimeters or inches, then use Apply scale. You can also enter a width or height. Check the outline
        and holes before printing. A tilted photo distorts lengths. The project keeps the curves and leaves the
        picture on your device.
      </p>
      <h4>Change mounting hole spacing</h4>
      <p>
        Select a plate with two round through holes. Open Hole spacing in Properties or Find tools. Choose which
        hole to hold still, or keep the midpoint fixed to move both equally. Set the distance between centers
        and optionally a common diameter. Use Pattern &amp; mirror for repeated holes.
      </p>
      <h4>Move separate bodies to a 3D scene</h4>
      <p>
        Use GLB scene for colored objects in Blender or Nomad. In Sculpt, open Layers and use Save sculpt GLB for a single form with editable shape keys. This includes hidden layers before any CAD cuts. Open one uncompressed GLB to select objects, set a size or keep the original placement. Only closed meshes can become bodies.
      </p>
      <h4>Edit holes in a mesh plate</h4>
      <p>
        Open a flat plate with straight walls and round through holes. Select the body and choose Edit STL plate
        in Properties or Find tools. Check the preview, then make an editable copy. The original stays in My
        designs. Check the estimated diameters before printing. Stepped, tapered and beveled plates need the
        original mesh.
      </p>
      <h4>Use an SVG drawing</h4>
      <p>
        Open an SVG file from the project menu. Choose Sketch for editable outlines or Extrude fills for solid
        parts. Turn off a fill color to leave those areas open. File text must be converted to outlines first.
      </p>
      <p>
        To add a logo to a part, select a flat face and choose Insert into design. Drag the drawing into
        position on the face preview or enter offsets from the center. Choose Raise to add material or Engrave
        to remove it. The sketch and the tools stay in Items. Undo removes the whole operation.
      </p>
      <h4>Pick a face or a whole body</h4>
      <p>
        Move the pointer over a face for a preview. Tap a face to highlight it. Tap the same face again,
        double-click or choose Select body to include the entire finished part. Tap another face to change the
        selection. Space fits the selection and turns flat faces toward you. Escape or a tap on empty space
        clears it. Choose an entry in Items to edit one feature.
      </p>
      <h4>Round or chamfer an edge</h4>
      <p>
        In Select, tap a sharp edge. Drag the blue handle up to round or down to chamfer. Move back past zero to
        change the finish. Release to apply. Type a size for precision. Use + to pick more edges, a loop or
        matching edges. Shift-click also works. While the handle is active, drag again to adjust or type zero to
        remove the finish. Your original stays in Items with visibility off. Use Edit edges to revise the
        finished copy later. Choose Advanced finish to give a chamfer two different distances or an angle, or
        vary the radius from end to end along a straight edge.
      </p>
      <h4>Draw on a face</h4>
      <p>
        In Select, tap any flat face, including sloped sides. Pick a sketch tool. Pull the arrow out to add a
        pad or push in to make a pocket. A negative depth cuts. Choose Through all to keep cutting as the part
        grows. A typed depth stays fixed. Drag the arrow on a box wall to move that side alone. Flat faces on
        finished parts and imported solids can also support sketches, offsets and holes.
      </p>
      <h4>Construction planes</h4>
      <p>
        Choose Plane or press N. Use Offset or Angle on a picked face, choose two parallel faces for Midplane,
        or tap three points. Drag the blue dot for distance or angle. Save &amp; sketch starts a rectangle.
        Choose any saved plane in Items to reuse it. Planes stay in place when bodies move.
      </p>
      <h4>Resize a cylinder</h4>
      <p>
        Tap the cylindrical wall of a post or a hole. Drag the arrow away from its axis to enlarge the diameter,
        or type the diameter. On counterbores, tap the wide recess or the shaft to set its own diameter. On a
        hollow cylinder, resizing the inside changes the wall thickness.
      </p>
      <h4>Push a face or hollow a solid</h4>
      <p>
        Select a flat face and choose Press / Pull. Drag out for a pad or in for a cut. Type a signed distance
        for precision. The outline follows holes in the face. To remove this face and hollow the body, switch to
        Shell and enter wall thickness. Apply keeps a new solid and hides the source. Choose Edit face operation
        in Properties to revise it. Use a PlaneToPart or STEP solid for these operations.
      </p>
      <h4>Drill a hole</h4>
      <p>
        Select a face and choose Hole, or press O. Tap to place centers, then drag or type coordinates. Choose
        Simple, Counterbore or Countersink and set Through or Blind. Check Preview, then cut. Select the hole in
        Items and choose Edit hole to adjust it. To drill a circular pattern, choose Bolt circle, then set pitch
        diameter, count and start angle. Drag any hole to resize and turn the group. Drag the middle to move it.
        Select the pattern in Items to edit all the holes together.
      </p>
      <h4>Work with several bodies</h4>
      <p>
        Select a whole body. Tap + and pick the others, or Shift-click in Items or on the model. Blue is the
        target. For Subtract, orange shows what will be removed. Preview the result and swap the target if
        needed. One Undo restores the group. You can also isolate, move, copy or export a selection.
      </p>
      <h4>Overlapping shapes</h4>
      <p>
        Use Stay in 2D to draw several shapes. Choose Regions and tap the areas to extrude together. For
        independent bodies, select a principal plane. Use Combine for Union, Subtract or Intersect. Tap the
        pencil beside a saved operation to change the order or replace either body.
      </p>
      <h4>Finish and edit</h4>
      <p>
        Select a feature to change its dimensions. Chamfer and Fillet treat the top rim, bottom rim or both. For
        vertical corners, change the rectangle’s corner radius. Use Pick edges for individual edges, even after
        a Boolean operation. This creates a finished copy and hides the source bodies. Choose Shell in the
        properties menu to hollow a rectangular or circular body. Use the grid button beside Duplicate to make a
        pattern or mirror an item. Tap the first point to close a polyline. Select Edit points to drag corners,
        set an edge length or round one corner. Use the link button to pin a point, lock a length or relate two
        edges.
      </p>
      <h4>Lines, arcs and sweeps</h4>
      <p>
        Choose Path. Tap points for a connected line, or use 3-point arc for start, middle and end. End a chain
        before starting a separate curve. Aim a line, type its length and press Enter. For a rectangle, try 60 ×
        40. Tap Select to dimension a segment. Use Trim to remove a stretch between intersections. Areas
        extrudes closed regions. Sweep makes a rod, tube or rectangular section along a single route. Reopen
        paths in Items.
      </p>
      <h4>Loft between shapes</h4>
      <p>
        Select a sketch, choose Loft, and set the top profile and height. Use + for intermediate sections. To
        change a saved loft, select it and use Edit loft.
      </p>
      <h4>Project or repeat a sketch</h4>
      <p>
        In Path, open Project solid to copy a silhouette or cross section. In Select, choose Mirror or pattern
        for a grid, a circular layout or a reflection. Green dashed curves preview the new copies.
      </p>
      <h4>Drawing sheets</h4>
      <p>
        Choose Export and Drawing sheet. Change the paper size, scale and title. Open Dimensions to add
        measurements between snapped points or label circular rims. Download SVG or PDF and print at actual
        size. Done stores the layout in the project.
      </p>
      <h4>Shared dimensions</h4>
      <p>
        Open Variables from the project menu or press U. Give a value a name, then link it to one or more
        dimensions. For example, use pitch * 2 for a width. In Properties, ƒx marks a formula. Directly editing
        its value releases the link.
      </p>
      <h4>Move and inspect</h4>
      <p>
        Choose Move and Body to carry a complete result with its holes. By value lets you move or copy several
        bodies. In Measure, choose Faces for area and parallel spacing, Edges for length and circular diameters,
        or Angle for three points. Pick the vertex second.
      </p>
      <h4>Look inside</h4>
      <p>
        Choose Measure and then Section. Slide the plane, flip the side, or enter an exact position. Trace
        sketches turns the outlines into editable profiles. Closing the view leaves the original model intact.
        Choose Split body to divide a part at that plane. Keep both sides or just one. The original stays hidden
        in Items.
      </p>
      <h4>Bring in an assembly</h4>
      <p>
        Open the project menu. Under 3D import settings, keep file coordinates to line up matching parts. Choose
        several STEP or STL files at once, then insert or open them. Individual bodies lets you move, finish and
        export the solids from a STEP file separately.
      </p>
      <h4>Trace face</h4>
      <p>
        Select a flat face. Open Export and tap Trace face. Include the openings or choose Outer only. Create
        sketch copies the visible edges into an editable Path. DXF and SVG save the outline at full size in
        millimeters. Check the preview for approximated curves before cutting.
      </p>
      <h4>Write on a part</h4>
      <p>
        Select a flat face, choose Path on face and then Text (W). Tap where the text should stand and type.
        Pick a font, the letter height, an angle and the alignment. Extrude or engrave this text takes all of
        its letters as one item. To change the words later, select that item and choose Edit text. You can also
        open a TTF or OTF file of your own. It stays on this device.
      </p>
      <h4>Curves in Path</h4>
      <p>
        Choose Spline (S) and tap points along the curve, or Ellipse (E) to set a center, an axis and the other
        radius. Curves stay editable on the path. STEP can keep smooth boundaries. The preview and DXF use short
        arcs.
      </p>
      <h4>Align faces and circular rims</h4>
      <p>
        Choose Align faces in the project menu, or press Q in Select. Pick the moving face or rim, then the
        fixed one. Drag the blue handle for a gap or type a size. A negative gap inserts the part. Use the
        orientation button to reverse the part, or Copy to keep the original. Alignment places the body once.
      </p>
      <p>
        Try the Angled guide example in Top view. Pick the Ø8 pin tip, then the Ø8.2 bore. Set Gap to −36 mm and
        Twist to 30°. Compare with the Seated pin example.
      </p>
      <h4>Check interference</h4>
      <p>
        Select a group or leave all bodies visible. Choose Check interference in the project menu. Enter a
        minimum clearance to catch tight gaps. Tap a result to inspect the pair or zoom in on the common
        material. The CSV includes every checked body and the totals, including clear pairs. A trace is a very
        thin overlap worth inspecting closely.
      </p>
      <h4>Print quality</h4>
      <p>
        In Export, Quick uses the visible triangles. For curved solids, Fine or Extra fine remeshes the original
        surfaces. A lower custom tolerance can make much larger files. For imported STL use Quick.
      </p>
      <h4>Move around</h4>
      <p>
        Drag empty space to orbit. Pinch to zoom and pan with two fingers. With a mouse, scroll to zoom and
        right-drag to pan. Use the cube to face a plane and the rotate button to return to 3D. The house opens
        CAD Home. Drawing with a pen lets you orbit with one finger. Use the grid menu to change touch input.
      </p>
      <div className="keys">
        {[
          ...tools.map((t) => [t[1], t[2]]),
          ['Edit points', 'I'],
          ['Section view', 'X'],
          ['Split body', 'K'],
          ['Pick edges', 'J'],
          ['Fit', 'F'],
          ['Finish', 'Esc'],
          ['Undo', '⌘ Z'],
          ['Redo', '⇧ ⌘ Z'],
          ['Duplicate', '⌘ D'],
        ].map(([name, k]) => (
          <div key={k}>
            {name}
            <kbd>{k}</kbd>
          </div>
        ))}
      </div>
    </div>
  )
}
function Align({ f }: { f: Feature }) {
  const solids = ed.stage?.meshes || []
  const whole = ed.movingBody && solids.some((m) => m.id === f.id)
  const targets = whole
    ? ed.fs.filter((a) => a !== f && solids.some((m) => m.id === a.id))
    : ed.fs.filter(
        (a) =>
          a !== f &&
          !a.hidden &&
          (a.plane || 'xy') === (f.plane || 'xy') &&
          !f.revolve &&
          !a.revolve &&
          a.body !== f.id,
      )
  const [id, pick] = useState(targets[0]?.id || '')
  const target = targets.find((a) => a.id === id)
  const [x, setX] = useState('center'),
    [y, setY] = useState('center'),
    [z, setZ] = useState('keep')
  const opts = {
    keep: 'Keep current',
    center: 'Center',
    min: 'Minimum edge',
    max: 'Maximum edge',
    before: 'Before target',
    after: 'After target',
  }
  const bounds = (a: Feature) =>
    whole ? boundingBox(solids.find((m) => m.id === a.id)!.positions) : groupBounds([a])
  function apply() {
    const b = bounds(f),
      t = target ? bounds(target) : null
    const shift = [x, y, z].map((option, i) => {
      const lo = t?.min[i] || 0,
        hi = t?.max[i] || 0
      const values = {
        keep: 0,
        center: (lo + hi - b.min[i] - b.max[i]) / 2,
        min: lo - b.min[i],
        max: hi - b.max[i],
        before: lo - b.max[i],
        after: hi - b.min[i],
      }
      return values[option as keyof typeof values]
    })
    if (whole) {
      try {
        ed.update(transformBodies(ed.doc, [f], { by: [shift[0], shift[1], shift[2]] }), false, true)
      } catch (e) {
        ed.toast((e as Error).message)
        return
      }
    } else ed.edit({ x: f.x + shift[0], y: f.y + shift[1], z: f.z + shift[2] })

    ed.show(null)
  }
  return (
    <>
      <p>
        Move {f.name} by aligning its{' '}
        {whole ? 'solid bounds along the world axes' : 'bounds in the sketch plane'}.
      </p>
      {solids.length > 1 && (
        <button className="soft wide" onClick={() => ed.startAlignment()}>
          <Crosshair size={17} /> Align faces or circular rims
        </button>
      )}
      <div className="fields">
        <div className="row">
          Target
          <Choice
            label="Align target"
            value={id}
            onChange={pick}
            opts={{ '': 'Origin', ...Object.fromEntries(targets.map((f) => [f.id, f.name])) }}
          />
        </div>
        <div className="row">
          X<Choice label="Align X" value={x} onChange={setX} opts={opts} />
        </div>
        <div className="row">
          Y<Choice label="Align Y" value={y} onChange={setY} opts={opts} />
        </div>
        <div className="row">
          Z<Choice label="Align Z" value={z} onChange={setZ} opts={opts} />
        </div>
        <button className="primary" onClick={apply}>
          Apply alignment
        </button>
      </div>
    </>
  )
}
function Metrics() {
  const data = measureAssembly(ed.stage?.meshes || [])
  const show = (n: number) => (round(n) || 0).toLocaleString('en-US')
  const dim = (v: number[]) => v.map(show).join(' × ')
  return (
    <>
      <p>
        All visible solids. Overlapping bodies are counted separately until you unite them. Dimensions use the
        display mesh.
      </p>
      {data.bodyCount > 1 && (
        <button className="soft wide" onClick={() => ed.inspectFit()}>
          <ScanSearch size={18} /> Check interference
        </button>
      )}
      <div className="row">
        Bodies<strong>{data.bodyCount}</strong>
      </div>
      <div className="row">
        Bounds<strong>{dim(data.bounds.size)} mm</strong>
      </div>
      <div className="row">
        Volume<strong>{show(data.volume)} mm³</strong>
      </div>
      <div className="row">
        Surface area<strong>{show(data.surfaceArea)} mm²</strong>
      </div>
      <div className="row">
        Centroid<strong>{data.centroid.map(show).join(', ')} mm</strong>
      </div>
      {ed.measureMode === 'points' && ed.points.length === 2 && (
        <>
          <hr />
          {['X', 'Y', 'Z'].map((d, i) => (
            <div key={d} className="row">
              Δ{d}
              <strong>{show(ed.points[1][i] - ed.points[0][i])} mm</strong>
            </div>
          ))}
        </>
      )}
    </>
  )
}
const DesignReview = React.lazy(() => import('./review/DesignReview'))
const SculptPanel = React.lazy(() => import('./sculpt/SculptPanel'))
const AgentPanel = React.lazy(() => import('./agent/AgentPanel'))
function modalPanel(p: typeof ed.panel) {
  return (
    p === 'designReview' ||
    p === 'agent' ||
    p === 'learn' ||
    p === 'artwork' ||
    p === 'sceneImport' ||
    p === 'spacing' ||
    p === 'plate' ||
    p === 'builder'
  )
}
function Panels() {
  const p = ed.panel
  const [agentTitle, labelAgent] = useState('')
  const dialog = useRef<HTMLDivElement>(null)
  useEffect(() => {
    if (!modalPanel(p) && !ed.homeOpen) return
    dialog.current?.focus({ preventScroll: true })
    return () => {
      // The hint may have closed, so focus a control that still exists.
      if (ed.panel) return
      const back =
        p === 'builder' && document.querySelector('.toolbar [data-help-tool="Part builder"]')
          ? '.toolbar [data-help-tool="Part builder"]'
          : document.querySelector('.coach [aria-label="Step hint"]')
            ? '.coach [aria-label="Step hint"]'
            : 'header [aria-label="Project menu"]'
      document.querySelector<HTMLElement>(back)?.focus({ preventScroll: true })
    }
  }, [p])
  if (!p || p === 'home') return null
  const overlay = modalPanel(p) || ed.homeOpen
  if (p === 'sculpt')
    return (
      <React.Suspense
        fallback={
          <div className="scrim">
            <span className="dialog" role="status">
              Opening Sculpt…
            </span>
          </div>
        }
      >
        <SculptPanel save={save} />
      </React.Suspense>
    )
  if (p === 'commands') return <CommandPanel importFile={importFile} />
  if (p === 'sheet') return <SheetPanel save={save} />
  const close = () => ed.closePanel()
  const title = {
    designReview: 'Design review',
    agent: agentTitle || 'Connect agent',
    variables: 'Design variables',
    offset: 'Offset profile',
    constraints: 'Sketch constraints',
    outline: 'Trace face',
    align: 'Align items',
    transform: 'Move or copy bodies',
    loading: 'Importing file…',
    fileOptions: '3D import settings',
    importReview: 'Review DXF import',
    sceneImport: 'Review GLB scene',
    spacing: 'Hole spacing',
    plate: ed.sel?.mesh?.format === 'glb' ? 'Edit GLB plate' : 'Edit STL plate',
    builder: 'Part builder',
    artwork:
      (ed.artworkReview?.insert ? 'Insert ' : 'Import ') +
      (isPicture(ed.artworkReview?.file.name || '') ? 'picture' : 'SVG'),
    pattern: 'Pattern & mirror',
    metrics: 'Model measurements',
    project: 'Design',
    new: 'New design',
    rename: 'Rename design',
    export: 'Export design',
    help: 'Using PlaneToPart',
    learn: 'Learn PlaneToPart',
    delete: ed.selectedBody ? 'Delete body?' : 'Delete item?',
    views: 'View',
    snap: 'Grid & snapping',
    more: 'Item actions',
    examples: 'Example projects',
    library: 'My designs',
    itemName: 'Rename item',
    removeProject: 'Remove design',
    appearance: 'Appearance',
  }[p]
  return (
    <div
      className="scrim"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) close()
      }}
    >
      <div
        role="dialog"
        aria-label={title}
        className={'dialog ' + p}
        ref={dialog}
        tabIndex={overlay ? -1 : undefined}
        aria-modal={overlay || undefined}
        onKeyDown={(e) => {
          if (!overlay || e.key !== 'Tab') return
          const controls = Array.from(
            e.currentTarget.querySelectorAll<HTMLElement>(
              'a[href], summary, button:enabled, input:enabled, textarea:enabled, select:enabled, [tabindex="0"]',
            ),
          ).filter((el) => el.getClientRects().length)
          const first = controls[0],
            last = controls.at(-1)
          if (e.shiftKey && (document.activeElement === first || e.target === e.currentTarget)) {
            e.preventDefault()
            last?.focus()
          } else if (!e.shiftKey && document.activeElement === last) {
            e.preventDefault()
            first?.focus()
          }
        }}
      >
        <div className="section-h">
          {p === 'project' ? <span className="project-title">{ed.doc.name}</span> : title}
          <div className="spacer" />
          <button className="icon" title="Close" onClick={close}>
            <X />
          </button>
        </div>
        <DialogLessonNote />
        {p === 'designReview' && (
          <React.Suspense fallback={<p role="status">Preparing the parts list…</p>}>
            <DesignReview save={save} />
          </React.Suspense>
        )}
        {p === 'agent' && (
          <React.Suspense fallback={<p role="status">Loading preview tools…</p>}>
            <AgentPanel key={ed.draftText || ed.draftStarter || 'setup'} save={save} label={labelAgent} />
          </React.Suspense>
        )}
        {p === 'variables' && <VariablePanel save={save} />}
        {p === 'constraints' && ed.sel?.points && !ed.sel.outlines && <ConstraintPanel f={ed.sel} />}
        {p === 'fileOptions' && <ImportSettings />}
        {p === 'importReview' && <ImportReview />}
        {p === 'sceneImport' && <ReviewScene />}
        {p === 'artwork' && <ReviewArt />}
        {p === 'spacing' && <HoleSpacingPanel />}
        {p === 'plate' && <PlatePanel />}
        {p === 'builder' && <PartBuilder />}
        {p === 'project' && (
          <>
            <button onClick={() => ed.show('home')}>
              <Home />
              Home
            </button>
            <button onClick={() => ed.show('commands')}>
              <Search />
              Find tools and items
            </button>
            <button onClick={() => explainTool()}>
              <CircleHelp />
              What does this do?
            </button>
            <button onClick={() => ed.create()}>
              <FilePlus2 />
              New design
            </button>
            <button
              onClick={() => ed.show('builder')}
              disabled={!!ed.builderIssue}
              title={ed.builderIssue || 'Build a storage bin, gear or fastener'}
            >
              <PackageOpen />
              Part builder
            </button>
            <button disabled={!!ed.builderIssue} onClick={() => ed.startSculpt()}>
              <Brush /> Add a sculpted body
            </button>
            <button onClick={() => ed.show('library')}>
              <FolderOpen />
              My designs
            </button>
            <button
              onClick={() => ed.show('agent')}
              disabled={!!ed.builderIssue}
              title={
                ed.builderIssue
                  ? 'Finish the current edit to review a draft.'
                  : 'Connect via MCP or open a draft'
              }
            >
              <Cable /> Connect agent
            </button>
            {!!ed.stage?.meshes.length && (
              <button onClick={() => ed.show('designReview')} disabled={!!ed.builderIssue}>
                <FileBox /> Design review
              </button>
            )}
            <button onClick={() => ed.restore()}>
              <RotateCw />
              Recover previous version
            </button>
            {(ed.stage?.meshes.length || 0) > 1 && (
              <>
                <button onClick={() => ed.startAlignment()}>
                  <Crosshair /> Align faces
                </button>
                <button onClick={() => ed.inspectFit()}>
                  <ScanSearch /> Check interference
                </button>
              </>
            )}
            <button onClick={() => ed.show('variables')}>
              <SlidersHorizontal />
              Variables
            </button>
            <button onClick={() => ed.show('rename')}>
              <PenLine />
              Rename design
            </button>
            <button
              onClick={() =>
                ed.open({ ...ed.doc, id: uid(), modified: Date.now(), name: ed.doc.name + ' copy' })
              }
            >
              <Copy />
              Make a copy
            </button>
            <hr />
            <button onClick={() => importFile()}>
              <Import />
              Open file
            </button>
            <button onClick={() => importFile(true)}>
              <SquareStack />
              Insert into design
            </button>
            <button onClick={() => importFile(true, true)}>
              <ImagePlus />
              Trace picture
            </button>
            <button onClick={() => ed.show('fileOptions')}>
              <SlidersHorizontal />
              3D import settings
            </button>
            <button onClick={() => ed.show('learn')}>
              <GraduationCap />
              Learn PlaneToPart
            </button>
            <button onClick={() => ed.show('examples')}>
              <Box />
              Example projects
            </button>
            <button onClick={() => ed.show('help')}>
              <CircleHelp />
              Help & shortcuts
            </button>
            <small className="local">
              <HardDrive size={15} />
              {ed.storage ? 'Saved on this device' : 'Storage full · Export a project'}
            </small>
            <OfflineStatus />
          </>
        )}
        {p === 'offset' && ed.sel && <OffsetPanel f={ed.sel} />}
        {p === 'more' && (
          <>
            <button onClick={() => ed.show('itemName')}>
              <PenLine />
              Rename item
            </button>
            <button onClick={() => ed.duplicate()}>
              <Copy />
              Duplicate
            </button>
            {ed.sel && !ed.sel.revolve && ((!ed.sel.pattern && !ed.sel.mesh) || ed.selectedFace) && (
              <button onClick={() => ed.show('offset')}>
                <SquareStack />
                Offset profile
              </button>
            )}
            {ed.sel?.op === 'new' &&
              ed.sel.h > 0.2 &&
              !ed.sel.draft &&
              !ed.sel.mesh &&
              !ed.sel.revolve &&
              ed.sel.shape !== 'polygon' &&
              Math.min(ed.sel.w, ed.sel.d) > 0.31 && (
                <button
                  onClick={() => {
                    ed.edit({
                      shell: ed.sel?.shell ? undefined : { wall: Math.max(2, ed.sel!.size + 0.5), open: 'top' },
                    })
                    close()
                  }}
                >
                  <BoxSelect />
                  {ed.sel.shell ? 'Remove shell' : 'Shell'}
                </button>
              )}
            {ed.sel && ed.sel.h > 0 && !ed.sel.hidden && (
              <button onClick={() => ed.startSplit()}>
                <SplitSquareHorizontal />
                Split body
              </button>
            )}
            <button onClick={() => ed.show('pattern')}>
              <Grid2X2 />
              Pattern & mirror
            </button>
            <button
              disabled={!!ed.sel?.mesh || !!ed.sel?.shell || !!ed.sel?.draft}
              onClick={() => ed.use('revolve')}
            >
              <Rotate3D />
              Revolve profile
            </button>
            <button onClick={() => ed.show('delete')}>
              <Trash2 />
              Delete
            </button>
          </>
        )}
        {p === 'delete' && (
          <>
            <p>
              Remove {ed.sel?.name}
              {ed.selectedBody
                ? ' and all its combined parts and dependent features'
                : ed.fs.some((a) => a.body === ed.sel?.id && a !== ed.sel)
                  ? ' and its dependent features'
                  : ''}{' '}
              from the design? You can undo this change.
            </p>
            <button className="primary wide danger" onClick={() => ed.remove()}>
              Delete
            </button>
          </>
        )}
        {p === 'examples' && <Examples />}
        {p === 'library' && (
          <>
            <div className="pair">
              <button className="soft" onClick={() => importFile()}>
                <Import size={17} />
                Open file
              </button>
              <button className="primary" onClick={() => ed.create()}>
                <Plus size={16} />
                New design
              </button>
            </div>
            <button className="soft example-open" onClick={() => ed.show('examples')}>
              <Box size={16} /> Example projects
            </button>
            <p>Saved on this device. Export a project file to open it on another device.</p>
            {ed.library.map((d) => (
              <div className="library-entry" key={d.id}>
                <button className="format" onClick={() => ed.open(d)}>
                  <Box />
                  <div>
                    <strong>{d.name}</strong>
                    <small>
                      {d.features.length + (d.paths?.length || 0)} items ·{' '}
                      {new Date(d.modified).toLocaleDateString()}
                    </small>
                  </div>
                  {d.id === ed.doc.id ? <Check /> : <ChevronRight />}
                </button>
                <button
                  className="icon"
                  title={'Delete ' + d.name}
                  onClick={() => {
                    ed.removeId = d.id
                    ed.show('removeProject')
                  }}
                >
                  <Trash2 size={16} />
                </button>
              </div>
            ))}
          </>
        )}
        {p === 'removeProject' && (
          <>
            <p>
              Delete {ed.library.find((d) => d.id === ed.removeId)?.name} and its backup from this device? This
              cannot be undone.
            </p>
            <div className="pair">
              <button className="soft" onClick={() => ed.show('library')}>
                Cancel
              </button>
              <button className="primary danger" onClick={() => ed.removeProject()}>
                Delete design
              </button>
            </div>
          </>
        )}
        {p === 'help' && <Help />}
        {p === 'learn' && <Learn save={save} />}
        {p === 'loading' && (
          <div className="job-status" role="status">
            <span>{ed.importStatus}</span>
            {ed.importStatus !== foreground && (
              <button className="soft" onClick={close}>
                Cancel import
              </button>
            )}
          </div>
        )}
        {p === 'pattern' && <PatternPanel />}
        {p === 'align' && ed.sel && <Align f={ed.sel} />}
        {p === 'transform' && ed.sel && <TransformPanel f={ed.sel} />}
        {p === 'metrics' && <Metrics />}
        {p === 'outline' && <OutlinePanel save={save} />}
        {p === 'export' && <Export />}
        {(p === 'rename' || p === 'itemName') && <Rename />}
        {p === 'snap' && (
          <>
            <div className="row">
              Touch input
              <Choice
                label="Touch input"
                value={ed.penMode}
                opts={{ auto: 'Auto', all: 'Draw', pen: 'Orbit' }}
                onChange={(mode) => ed.setPenMode(mode)}
              />
            </div>
            <p className="input-tip">
              Auto switches one finger to orbit after the first pen stroke. Two fingers pan and zoom.
            </p>
            <div className="row">
              Spacing
              <Choice
                label="Grid spacing"
                value={String(ed.step)}
                opts={Object.fromEntries([0.1, 0.5, 1, 2, 5, 10, 25].map((n) => [n, n + ' mm']))}
                onChange={(n) => {
                  ed.step = Number(n)
                  ed.notify()
                }}
              />
            </div>
            <button
              onClick={() => {
                ed.snapping = !ed.snapping
                ed.notify()
              }}
            >
              <Magnet />
              Snap to grid
              <div className="spacer" />
              {ed.snapping && <Check />}
            </button>
            <button
              onClick={() => {
                ed.objects = !ed.objects
                ed.notify()
              }}
            >
              <VectorSquare />
              Snap to geometry
              <div className="spacer" />
              {ed.objects && <Check />}
            </button>

            <button
              onClick={() => {
                ed.grid = !ed.grid
                ed.notify()
              }}
            >
              <Grid3X3 />
              Show grid
              <div className="spacer" />
              {ed.grid && <Check />}
            </button>
            <button
              onClick={() => {
                ed.wire = !ed.wire
                ed.notify()
              }}
            >
              <BoxSelect />
              X-ray view
              <div className="spacer" />
              {ed.wire && <Check />}
            </button>
          </>
        )}
      </div>
    </div>
  )
}
function Footer() {
  return (
    <footer>
      <button title="Grid and snapping" onClick={() => ed.show('snap')}>
        <Grid3X3 size={17} />
        {ed.step} mm
        <ChevronDown size={14} />
      </button>
      <button
        title="Snap to grid"
        className={ed.snapping ? 'blue' : ''}
        onClick={() => {
          ed.snapping = !ed.snapping
          ed.notify()
        }}
      >
        <Magnet size={17} />
      </button>
      <div className="spacer" />
      <div className="mouse-guide">
        <Orbit />
        Orbit<span>Drag</span>
        <Hand />
        Pan<span>Right drag</span>
        <Mouse />
        Zoom<span>Scroll</span>
      </div>
      <div className="spacer" />
      <button title="Zoom out" onClick={() => ed.stage?.zoom(0.8)}>
        <Minus size={16} />
      </button>
      <button className="percent" onClick={() => ed.stage?.zoom(100 / ed.view)}>
        {ed.view < 1 ? ed.view : Math.round(ed.view)}%
      </button>
      <button title="Zoom in" onClick={() => ed.stage?.zoom(1.25)}>
        <Plus size={16} />
      </button>
      <i className="divider" />
      <button title="Fit to screen (F)" onClick={() => ed.stage?.fit()}>
        <Maximize size={17} />
      </button>
    </footer>
  )
}
function App() {
  useSyncExternalStore(ed.watch, ed.getVersion)
  const root = useRef<HTMLDivElement>(null)
  const [failure, setFailure] = useState('')
  const editing = ed.ready && !ed.homeOpen
  useEffect(() => {
    if (!ed.ready) return
    try {
      history.replaceState({ ...history.state, ptpEditing: editing }, '')
    } catch {}
    document.title = editing ? ed.doc.name + ' · PlaneToPart' : 'PlaneToPart'
  }, [editing, ed.ready])
  useEffect(() => {
    const refresh = () => {
      if (ed.homeOpen || ed.panel === 'learn') ed.notify()
    }
    window.addEventListener('storage', refresh)
    return () => window.removeEventListener('storage', refresh)
  }, [])
  useEffect(listenForDrafts, [])
  useEffect(() => {
    let requestedSheet = false
    const openSheet = () => {
      ed.sheetScope = ed.selectedBody?.mesh.id || ''
      ed.show('sheet')
    }
    const incoming = takeAgentLaunch()
    const launch = incoming ? undefined : landingProject()
    Promise.all([initKernel(), ed.load(launch?.design)])
      .then(() => {
        new Stage(root.current!)
        ed.ready = true
        if (launch) {
          launch.clean()
          if (launch.design === 'new') ed.stage?.reset(true)
          else if (launch.frame) launch.frame()
          else if (launch.design.name !== 'Bearing mount') ed.stage?.fit()
        }
        launchLesson(!launch)
        if (incoming) ed.show('agent')
        else if (!launch && new URL(location.href).searchParams.get('sculpt') === '1') {
          const url = new URL(location.href)
          url.searchParams.delete('sculpt')
          try {
            history.replaceState(history.state, '', url.pathname + url.search + url.hash)
          } catch {}
          ed.show('home')
          ed.startSculpt()
        }
        if (launch?.demo) offerDemo(launch.demo, launch.startDemo)
        if (
          import.meta.env.VITE_PTP_LOCAL_CREDITS === 'workshop' &&
          location.protocol === 'file:' &&
          ['#builder', '#gears', '#hardware'].includes(location.hash)
        ) {
          const tab = location.hash === '#gears' ? 'gear' : location.hash === '#hardware' ? 'hardware' : 'bin'
          ed.leaveHome()
          ed.show('builder', tab)
        } else if (requestedSheet && !ed.homeOpen) openSheet()
        else ed.notify()
        bindDesktop(receiveFiles, save)
      })
      .catch((err) => {
        console.error(err)
        setFailure('Could not start 3D view. Open in a recent browser with WebGL 2 enabled.')
      })
    const query = matchMedia('(max-width:900px)')
    query.addEventListener('change', () => {
      ed.compact = query.matches
      ed.sideOpen = !ed.compact
      ed.notify()
    })
    window.addEventListener('keydown', (e) => {
      if (
        ed.panel === 'sculpt' ||
        ed.panel === 'commands' ||
        e.isComposing ||
        e.defaultPrevented ||
        document.querySelector('dialog[data-tool-example][open]')
      )
        return
      if (ed.homeOpen) {
        if (e.key === 'Escape' && ed.panel !== 'home' && !document.fullscreenElement) {
          e.preventDefault()
          ed.closePanel()
        }
        return
      }
      // These dialogs are usable mid-sketch. Keys must not edit the model underneath.
      if (modalPanel(ed.panel)) {
        if (e.key === 'Escape' && !document.fullscreenElement) {
          e.preventDefault()
          ed.show(null)
        }
        return
      }
      // The stored design and the solid kernel load independently. A keyboard
      // shortcut during cold start must not measure the temporary sample.
      if (!ed.ready) {
        if (e.key === 'Escape') requestedSheet = false
        if (!e.metaKey && !e.ctrlKey && !e.altKey && e.key.toLowerCase() === 'y') requestedSheet = true
        return
      }
      if (ed.alignment) {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
        if (e.key === 'Escape') ed.finishAlignment()
        else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.finishAlignment(true)
        } else if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) ed.stage?.fit()
        return
      }
      if (ed.fitCheck) {
        if (e.target instanceof HTMLInputElement || e.target instanceof HTMLSelectElement) return
        if (e.key === 'Escape') ed.finishFit()
        if (e.key.toLowerCase() === 'f' && !e.ctrlKey && !e.metaKey) ed.stage?.fitStudy()
        if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.stage?.fitStudy(true)
        }
        return
      }
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLSelectElement ||
        e.target instanceof HTMLTextAreaElement
      )
        return
      if (
        !ed.panel &&
        !ed.start &&
        ed.ready &&
        canSearch() &&
        !e.altKey &&
        (((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') ||
          (!e.ctrlKey && !e.metaKey && e.key === '/'))
      ) {
        e.preventDefault()
        if (!e.repeat) ed.show('commands')
        return
      }
      if (ed.panel === 'loading') {
        if (e.key === 'Escape') ed.show(null)
        return
      }
      if (ed.path) {
        const k = e.key.toLowerCase()
        if (ed.path.repeat) {
          if (k === 'escape') ed.path.cancelRepeat()
          if (k === 'enter' && !(e.target instanceof HTMLButtonElement)) ed.path.commitRepeat()
          if (k === 'f') ed.stage?.fit()
          return
        }
        if (e.ctrlKey || e.metaKey) {
          if (k === 'z' || k === 'y') {
            e.preventDefault()
            ed.pathUndo(k === 'y' || e.shiftKey)
          }
          return
        }
        // A size typed while drawing. Buttons keep Enter, Space and Tab to themselves.
        if (
          !e.altKey &&
          !(e.target instanceof HTMLButtonElement && /^(Enter|Tab| )$/.test(e.key)) &&
          ed.path.entry(e.key)
        ) {
          e.preventDefault()
          return
        }
        if (!e.altKey && ed.path.pickRecent(k)) flushSync(() => ed.notify())
        if (/^[0-9.,]$/.test(k) && !e.altKey && ed.path.selected && ed.path.picked.length === 1) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('planetopart-entry', { detail: k }))
          return
        }
        if (k === 'escape') {
          if (ed.path.chain.length || ed.path.active) ed.path.stop()
          else ed.use('select')
        }
        if (k === 'enter' && !(e.target instanceof HTMLButtonElement)) ed.path.stop()
        if (k === 'delete' || k === 'backspace') {
          e.preventDefault()
          if (ed.path.selected || ed.path.point) ed.path.remove()
          else ed.pathUndo()
        }
        if (k === 'f') ed.stage?.fit()
        if (k === 'l') ed.path.choose('line')
        if (k === 'a') ed.path.choose('arc')
        if (k === 'c') ed.path.choose('circle')
        if (k === 's') ed.path.choose('spline')
        if (k === 'e') ed.path.choose('ellipse')
        if (k === 't') ed.path.choose('trim')
        if (k === 'w') ed.path.choose('text')
        if (k === 'v') ed.path.choose('select')
        return
      }
      if (
        !ed.panel &&
        !e.ctrlKey &&
        !e.metaKey &&
        !e.altKey &&
        ed.tool === 'select' &&
        !ed.surface &&
        !ed.construction &&
        !ed.start &&
        e.key.toLowerCase() === 'q'
      ) {
        e.preventDefault()
        if (!e.repeat) ed.startAlignment()
        return
      }
      if (ed.batch && !ed.panel) {
        const k = e.key.toLowerCase()
        if (e.key === 'Escape') {
          if (ed.batch.mode) ed.previewBatch()
          else ed.select('')
          return
        }
        if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.applyBatch()
          return
        }
        if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.stage?.focusSelection()
          return
        }
        if ((e.metaKey || e.ctrlKey) && k === 'a') {
          e.preventDefault()
          ed.setBatch(ed.batch.pool.map((m) => m.id))
          return
        }
        if (k === 'delete' || k === 'backspace') {
          e.preventDefault()
          ed.toast('Choose one body in Items to delete it.')
          return
        }
      }
      if (ed.surface && !ed.panel) {
        if (e.key === 'Escape') ed.surface.cancel()
        else if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.surface.apply()
        } else if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.stage?.fit()
        } else if (/^[0-9.,-]$/.test(e.key) && !e.ctrlKey && !e.metaKey && !e.altKey) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('planetopart-entry', { detail: e.key }))
        }
        return
      }
      if (ed.direct && !ed.panel && !e.ctrlKey && !e.metaKey && !e.altKey) {
        const edge = ed.direct
        if (e.key === 'Escape') {
          edge.cancel()
          return
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault()
          if (edge.dirty) edge.setSize(0)
          else edge.cancel()
          return
        }
        if (e.code === 'Space' && !(e.target instanceof HTMLButtonElement)) {
          e.preventDefault()
          ed.stage?.focusSelection()
          return
        }
        if (e.key === 'Enter' && !(e.target instanceof HTMLButtonElement)) {
          edge.done()
          return
        }
        if (/^[0-9.,-]$/.test(e.key) && !edge.dragging && !edge.error) {
          e.preventDefault()
          window.dispatchEvent(new CustomEvent('planetopart-entry', { detail: e.key }))
          return
        }
      }
      if (
        ed.construction ||
        ed.holes ||
        ed.tool === 'sweep' ||
        ed.tool === 'loft' ||
        ed.tool === 'edges' ||
        ed.section
      ) {
        if (e.key === 'Escape') ed.use('select')
        if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey) ed.stage?.fit()
        return
      }
      if (e.key === 'Escape') {
        if (ed.panel) ed.show(null)
        else if (ed.stage?.cancelPull()) return
        else if (ed.pullWarning) ed.clearPullWarning()
        else if (ed.start) ed.end(true)
        else if (ed.compact && ed.sideOpen) toggleSide()
        else if (ed.tool !== 'select') ed.use('select')
        else if (ed.excluded.size && !ed.selection && !ed.direct && !ed.doc.selected) ed.exitIsolation()
        else ed.select('')
        return
      }
      if (ed.panel) return
      const k = e.key.toLowerCase()
      if (e.metaKey || e.ctrlKey) {
        if (['z', 'y', 'd', 's', 'o'].includes(k)) e.preventDefault()
        if (k === 'z' || k === 'y') ed.undo(e.shiftKey || k === 'y')
        if (k === 's') ed.show('export')
        if (k === 'd') ed.duplicate()
        if (k === 'o') importFile()
        return
      }
      if (ed.profilePull && !e.altKey && (/^[0-9.,-]$/.test(k) || k === 'backspace')) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('planetopart-entry', { detail: k }))
        return
      }
      if (
        (ed.tool === 'extrude' || finish() || !!ed.grabbed || ed.pullTop || !!ed.diameter) &&
        (!ed.sel?.through || !!ed.grabbed || !!ed.diameter) &&
        ed.sel &&
        !e.altKey &&
        !ed.start &&
        (/^[0-9.,]$/.test(k) || k === 'backspace' || (k === '-' && ed.tool === 'extrude' && ed.sel.support))
      ) {
        e.preventDefault()
        window.dispatchEvent(new CustomEvent('planetopart-entry', { detail: k }))
        return
      }
      if (e.key === 'Enter' && ed.tool === 'regions' && !(e.target instanceof HTMLButtonElement)) {
        ed.applyRegions()
        return
      }
      if (e.key === 'Enter' && ed.tool === 'polygon') {
        ed.polygon()
        return
      }
      if (
        e.code === 'Space' &&
        ed.tool === 'select' &&
        ed.selection &&
        (!(e.target instanceof HTMLButtonElement) || e.target.matches('#gizmo .arrow'))
      ) {
        e.preventDefault()
        ed.stage?.focusSelection()
        return
      }
      if (k === 'y' && !ed.start) {
        openSheet()
        return
      }
      if (k === 'u' && !ed.start) {
        ed.show('variables')
        return
      }
      if (k === 'x' && !ed.start && !ed.inPlane && ed.tool !== 'combine') ed.use('section')
      if (k === 'k' && !ed.start && !ed.inPlane && ed.tool !== 'combine') ed.startSplit()
      if (k === 'j' && !ed.start) ed.pickEdges({ mode: 'chamfer' })
      if (k === 'i') ed.use('vertices')
      if (ed.tool === 'vertices' && (k === 'delete' || k === 'backspace')) {
        e.preventDefault()
        ed.reshape({ kind: 'remove' })
        return
      }
      if (k === 'f') ed.stage?.fit()
      if (k === '?') ed.show('help')
      if ((k === 'delete' || k === 'backspace') && ed.sel) ed.show('delete')
      const t = tools.find((a) => a[2].toLowerCase() === k)
      if (t) ed.use(t[0])
    })
  }, [])
  const f = ed.sel
  const studio =
    !!ed.alignment ||
    !!ed.fitCheck ||
    !!ed.construction ||
    !!ed.holes ||
    ed.tool === 'path' ||
    ed.tool === 'sweep' ||
    ed.tool === 'loft' ||
    ed.tool === 'edges' ||
    !!ed.section
  const editError =
    ed.pullWarning ||
    ed.visibleError ||
    ed.profilePull?.problem ||
    ed.surface?.error ||
    ed.surface?.problem ||
    ed.direct?.problem ||
    (ed.compact && ed.direct?.error)
  const message =
    editError ||
    ed.status ||
    (ed.batch ? groupHint(ed.batch) : '') ||
    (ed.surface
      ? ed.surface.busy
        ? ed.surface.progress || 'Checking the shape…'
        : ed.surface.shell
          ? 'Set the wall thickness · Apply to open this face'
          : ed.surface.valid
            ? ed.surface.amount > 0
              ? 'Pull · Add material'
              : 'Push · Cut material'
            : 'Drag the arrow or enter a signed distance'
      : '') ||
    (ed.tool === 'vertices'
      ? 'Drag a point or tap an edge to dimension it'
      : ed.tool === 'regions'
        ? ed.profilePull
          ? activeLesson() && !ed.tutorial?.compact && ['raise', 'recess', 'button'].includes(ed.tutorial!.task)
            ? ''
            : ed.profilePull.hasOpenings && !ed.regions?.support
              ? 'Pull to make a separate body with openings'
              : ed.regions?.support && ed.regions.op !== 'new'
                ? 'Pull out to add or push in to cut'
                : 'Drag the arrow or type a height'
          : 'Tap areas to add or remove them from the extrusion'
        : ed.drawing && !ed.tutorial?.compact && activeLesson()
          ? ''
          : ed.drawing
            ? ed.tool === 'freehand'
              ? 'Draw a closed shape in one stroke'
              : ed.tool === 'slot'
                ? 'Drag between the two end centers'
                : ed.tool === 'regular'
                  ? 'Drag from center to a corner'
                  : ed.tool === 'polygon'
                    ? 'Tap corners, then tap the first point to close'
                    : ed.tool === 'circle'
                      ? 'Drag from the center to set the radius'
                      : 'Drag or tap two opposite corners'
            : ed.tool === 'extrude' && !f?.h
              ? f?.support
                ? f.on
                  ? 'Pull out to add or push in to cut'
                  : 'Pull up to add or down to cut'
                : 'Pull the arrow up or enter a height'
              : '')
  return (
    <>
      {!studio && <Header />}
      {ed.ready && !ed.homeOpen && <Coach />}
      {ed.ready && !studio && !ed.homeOpen && !ed.panel && !activeLesson() && ed.handoff && (
        <Handoff save={save} />
      )}
      {ed.ready &&
        (!studio || (ed.section && ed.demo?.slug === 'v8' && ed.demo.started)) &&
        !ed.homeOpen &&
        !activeLesson() &&
        ed.demo && <ExampleDemo />}
      <main
        inert={
          !ed.ready ||
          ed.homeOpen ||
          ed.panel === 'learn' ||
          ed.panel === 'builder' ||
          ed.panel === 'agent' ||
          ed.panel === 'designReview' ||
        ed.panel === 'sceneImport' ||
          ed.panel === 'sculpt'
        }
        aria-hidden={ed.homeOpen}
        aria-busy={!ed.ready}
        className={studio ? 'loft-workspace' : ''}
      >
        <div className="editor">
          <div className="viewport" ref={root}>
            <canvas
              aria-label="3D modeling workspace"
              className={ed.inPlane || ed.tool === 'measure' ? 'cross' : ''}
            />
            <svg id="guides" width="100%" height="100%" />
            <svg id="handles" width="100%" height="100%" />
            {ed.fitCheck ? <FitTag view={ed.fitCheck} /> : <Isolated />}
            <SurfaceGrip />
            <EdgeGrip edge={ed.direct} />
            <div id="gizmo">
              <button
                className="arrow"
                tabIndex={-1}
                title={
                  ed.diameter ? 'Drag to change diameter' : finish() ? 'Drag to adjust edge' : 'Drag to extrude'
                }
              >
                <svg viewBox="0 0 44 86">
                  <path d="M22 78V18" stroke="white" strokeWidth="6" />
                  <path d="M22 78V18" stroke="#225bf3" strokeWidth="3" />
                  <path
                    d="M22 4 32 25 22 22 12 25Z"
                    fill="#225bf3"
                    stroke="white"
                    strokeWidth="1.8"
                    strokeLinejoin="round"
                  />
                  <circle cx="22" cy="78" r="5" fill="#235ff4" stroke="white" strokeWidth="2" />
                </svg>
              </button>
              {ed.profilePull ? (
                <NumberBox
                  key="profile-height"
                  small
                  label="Handle dimension"
                  value={ed.profilePull.distance}
                  onChange={(n) => ed.setProfileDistance(n)}
                />
              ) : (
                f && (
                  <NumberBox
                    small
                    label="Handle dimension"
                    value={
                      ed.diameter?.size ?? (ed.grabbed ? faceSize(ed.fs, ed.grabbed)! : finish() ? f.size : f.h)
                    }
                    onChange={(n) => ed.amount(n)}
                    min={ed.diameter ? 0.1 : !ed.grabbed && !finish() && f.support ? -10000 : 0}
                    max={finish() ? maxSize(f) : 10000}
                  />
                )
              )}
            </div>
            <div className={ed.path ? 'view-control sketch-orientation' : 'view-control'}>
              <svg id="cube" viewBox="0 0 116 116" aria-label="View cube" role="img" />
              <div className="view-actions">
                <button className="home" title="CAD home" aria-label="CAD home" onClick={() => ed.show('home')}>
                  <Home size={17} />
                </button>
                <button
                  className="reset-view"
                  title="Reset 3D view"
                  aria-label="Home view"
                  onClick={() => {
                    if (ed.holes && !ed.holes.orbit) return ed.stage?.workView()
                    if (ed.inPlane && !ed.path) ed.use('select')
                    ed.stage?.orient('home')
                  }}
                >
                  <Rotate3D size={18} />
                </button>
              </div>
            </div>
            {!studio && !ed.sideOpen && (
              <button title="Open sidebar" className="show-side floating icon desktop" onClick={toggleSide}>
                <PanelRightOpen />
              </button>
            )}
            {!studio && <ContextBar />}
            {ed.direct && !ed.panel && !message && (!ed.direct.ready || ed.direct.pending) && (
              <EdgeWait key={ed.direct.id} edge={ed.direct} />
            )}
            <div className={'feedback ' + (editError ? 'error' : '')} role={editError ? 'alert' : 'status'}>
              {editError && <TriangleAlert size={17} aria-hidden="true" />}
              {!ed.ready ? failure || 'Starting PlaneToPart…' : message}
              {ed.pullWarning && (
                <button title="Dismiss message" onClick={() => ed.clearPullWarning()}>
                  <X size={16} />
                </button>
              )}
            </div>
            <div className="triad">
              <svg viewBox="0 0 96 92" id="triad" />
            </div>
          </div>
          {!studio && (
            <>
              <Toolbar />
              <Footer />
            </>
          )}
        </div>
        {ed.construction && <PlanePanel draft={ed.construction} />}
        {ed.holes && <HolePanel d={ed.holes} />}
        {ed.tool === 'path' && ed.path && <PathPanel ui={ed.path} />}
        {ed.tool === 'sweep' && ed.sweep && <SweepPanel initial={ed.sweep} />}
        {ed.tool === 'loft' && f && <LoftPanel f={f} />}
        {ed.tool === 'edges' && f && ed.edgeRequest && <EdgePanel f={f} request={ed.edgeRequest} />}
        {ed.alignment && <AlignPanel state={ed.alignment} />}
        {ed.fitCheck && <FitPanel view={ed.fitCheck} save={save} />}
        {ed.section && <SectionPanel view={ed.section} save={save} />}
        {!studio && ed.sideOpen && (
          <>
            {ed.compact && <div className="shade" onClick={toggleSide} />}
            <Sidebar />
          </>
        )}
      </main>
      {!ed.ready && !failure && (
        <div className="studio-splash" role="status">
          <img src={logo} alt="" />
          Starting PlaneToPart…
        </div>
      )}
      {ed.homeOpen && <StudioHome />}
      <Panels />
      {ed.ready && !ed.homeOpen && <ToolGuide />}
    </>
  )
}
// Install keyboard commands before the browser reports the editor as loaded.
const reactRoot = createRoot(document.getElementById('root')!)
flushSync(() => reactRoot.render(<App />))
if (
  import.meta.env.PROD &&
  location.hostname !== 'editor.planetopart.invalid' &&
  location.protocol !== 'file:' &&
  !isNative() &&
  'serviceWorker' in navigator
) {
  const link = document.createElement('link')
  link.rel = 'manifest'
  link.href = './manifest.webmanifest'
  document.head.append(link)
  navigator.serviceWorker.register('./sw.js').catch(console.warn)
}
