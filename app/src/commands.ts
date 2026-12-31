import { itemSearchInfo } from './commandMatch.ts'
import { ed } from './store'
import { explainTool } from './ToolGuide'
import { canLoft } from './loft'
import { visibleSketches } from './regionTool'
import { holeLayout } from './holeSpacing'
import { isSTLPlateCandidate } from './plateRecovery'
import type { SearchEntry } from './commandMatch'
import type { Combine, Tool } from './model'

export type Command = SearchEntry & { run: () => void }
export function listCommands(importFile: (insert?: boolean, pictureOnly?: boolean) => void) {
  const entries: Command[] = []
  const add = (
    category: string,
    name: string,
    keywords: string,
    hint: string,
    run: () => void,
    key = '',
    need = '',
    suggested = 0,
    item = false,
  ) => {
    entries.push({ category, name, keywords, hint, run, key, need, suggested, item })
  }
  const f = ed.sel,
    e = ed.direct,
    face = ed.surface,
    group = ed.batch
  const solid = !!(f?.h && !f.hidden),
    sketch = !!(f && !f.h && !f.hidden)
  const anyBody = !!ed.stage?.meshes.length
  const flat = ed.selectedFace
  const needsItem = f ? '' : 'Select an item first'
  const needsSolid = solid ? '' : 'Select a visible solid first'
  const needsFace = ed.canPress ? '' : 'Click a flat face on a solid'
  const needsAny = anyBody ? '' : 'Extrude or import a solid first'
  const needsFlat = ed.selection?.kind === 'face' && !flat ? 'Select a flat face or clear the selection' : ''
  const needsEdge = e
    ? e.error
      ? 'Choose an editable edge'
      : !e.ready
        ? 'Opening the edge…'
        : ''
    : needsSolid ||
      (f?.mesh && !f.loft && !f.sweep && !f.sourceSTEP ? 'Choose a PlaneToPart or STEP solid' : '')
  const goto = (t: Tool) => () => ed.use(t)
  const bool = (op: Combine['op']) => () => {
    if (group && group.ids.length > 1) return ed.previewBatch(op)
    ed.use('combine')
    if (ed.combo) {
      ed.combo.op = op
      ed.notify()
    }
  }
  if (e) {
    add(
      'Edge',
      'Advanced finish',
      'variable radius angle two distances fillet chamfer edge profile',
      'Keep these edges and set an exact profile',
      () => e.advanced(),
      '',
      needsEdge,
      120,
    )
    if (e.amount)
      add('Edge', 'Apply edge finish', 'done confirm', 'Keep this preview', () => e.done(), 'Enter', '', 110)
    add(
      'Edge',
      'Clear edge selection',
      'cancel finish',
      'Return to the original solid',
      () => e.cancel(),
      'Esc',
      '',
      65,
    )
  }
  if (face) {
    add(
      'Face',
      'Apply face edit',
      'done confirm',
      'Keep this preview',
      () => face.apply(),
      'Enter',
      face.valid ? '' : 'Enter a valid distance',
      120,
    )
    add('Face', 'Cancel face edit', 'clear', 'Return to the original solid', () => face.cancel(), 'Esc', '', 80)
  }
  if (!face) {
    add(
      'Edge',
      'Fillet',
      'round radius soften smooth edge corner',
      'Round a sharp edge',
      goto('fillet'),
      'L',
      needsEdge,
      e ? 100 : solid ? 49 : 0,
    )
    add(
      'Edge',
      'Chamfer',
      'bevel angled edge corner',
      'Cut a flat bevel',
      goto('chamfer'),
      'H',
      needsEdge,
      e ? 98 : solid ? 48 : 0,
    )
    if (!e && f?.edgeFinish)
      add(
        'Edge',
        'Adjust edge finish',
        'edit resume radius restore fillet chamfer round bevel size change remove',
        'Reopen the saved finish on this part',
        () => ed.resumeFinish(),
        '',
        needsSolid,
        101,
      )
    if (!e)
      add(
        'Edge',
        'Edge profile',
        'variable radius two distances angle asymmetric advanced finish unequal',
        'Pick one or several edges for a custom finish',
        () => ed.pickEdges({ mode: 'chamfer' }),
        'J',
        needsEdge,
      )
  }
  if (!e) {
    add(
      'Face',
      'Press / Pull',
      'push extend pocket recess cut offset face move',
      'Add or remove material on this face',
      () => (face ? face.choose('press') : ed.startFaceEdit()),
      '',
      face ? '' : needsFace,
      105,
    )
    add(
      'Face',
      'Shell',
      'hollow open wall thickness',
      'Open this face and set a wall thickness',
      () => (face ? face.choose('shell') : ed.startFaceEdit()?.choose('shell')),
      '',
      face ? '' : needsFace,
      94,
    )
  }
  add('View', 'Fit model', 'zoom all extent frame', 'Bring the design into view', () => ed.stage?.fit(), 'F')
  add(
    'View',
    'Focus selection',
    'zoom to normal face look at',
    'Center the current selection',
    () => ed.stage?.focusSelection(),
    'Space',
    ed.selection || group || e ? '' : 'Pick a face, edge or body',
  )
  // Keep changes in progress safe. View and edit commands still work.
  if (face || e?.amount) return entries
  add(
    'Sketch',
    'Rectangle',
    'box square sketch cube draw',
    'Pick opposite corners',
    goto('rect'),
    'R',
    needsFlat,
    flat ? 75 : 61,
  )
  add(
    'Sketch',
    'Circle',
    'disk sketch cylinder draw',
    'Place a center and set a radius',
    goto('circle'),
    'C',
    needsFlat,
    flat ? 74 : 59,
  )
  add(
    'Sketch',
    'Trace face',
    'surface outline inner holes copy boundary convert project profile etch stencil cut laser 2d dxf svg',
    'Make a sketch, DXF or SVG from one flat face',
    () => ed.show('outline'),
    '',
    ed.canPress ? '' : 'Select a flat face on a modeled or STEP solid',
    ed.canPress ? 97 : 0,
  )
  add(
    'Sketch',
    'Spline',
    'free curve bezier smooth interpolated points',
    'Draw a smooth curve through points',
    () => {
      ed.use('path')
      ed.path?.choose('spline')
    },
    '',
    needsFlat,
  )
  add(
    'Sketch',
    'Ellipse',
    'oval conic elliptical orbit',
    'Draw an ellipse by center and radii',
    () => {
      ed.use('path')
      ed.path?.choose('ellipse')
    },
    '',
    needsFlat,
  )
  add(
    'Sketch',
    'Text',
    'words letters font type write label engrave emboss name plate sign lettering',
    'Write words to pull up or engrave',
    () => {
      ed.use('path')
      ed.path?.choose('text')
    },
    '',
    needsFlat,
  )
  add(
    'Sketch',
    'Path',
    'line arc tangent trim constraints draw',
    'Draw lines, arcs and connected curves',
    goto('path'),
    'A',
    needsFlat,
    40,
  )
  add(
    'Sketch',
    'Polyline',
    'polygon outline line draw',
    'Tap corners and close the outline',
    goto('polygon'),
    'P',
    needsFlat,
  )
  add(
    'Sketch',
    'Regular polygon',
    'hexagon octagon triangle pentagon',
    'Set the side count and drag from the center',
    goto('regular'),
    '',
    needsFlat,
  )
  add('Sketch', 'Slot', 'oblong capsule rounded', 'Place the two end centers', goto('slot'), '', needsFlat)
  add(
    'Sketch',
    'Freehand',
    'pen trace pencil free sketch',
    'Draw a closed outline',
    goto('freehand'),
    '',
    needsFlat,
  )
  add(
    'Sketch',
    'Construction plane',
    'workplane three points midpoint offset angled tilt',
    'Build a plane to sketch on',
    goto('construction'),
    'N',
    '',
    flat ? 65 : 33,
  )
  add(
    'Sketch',
    'Regions',
    'overlap intersect negative cut area',
    'Choose the areas to extrude',
    goto('regions'),
    'G',
    visibleSketches(ed.doc).length || ed.doc.paths?.some((p) => !p.hidden) ? '' : 'Draw a closed sketch first',
    sketch ? 95 : 0,
  )
  add(
    'Sketch',
    'Edit points',
    'corner vertex vertices dimensions constraints',
    'Drag a corner or size an edge',
    goto('vertices'),
    'I',
    f?.points && !f.outlines && !f.hidden && !f.pattern ? '' : 'Select a visible polyline',
  )
  add(
    'Sketch',
    'Offset profile',
    'outline inset outset wall',
    'Create a parallel sketch',
    () => ed.show('offset'),
    '',
    f && !f.revolve && ((!f.pattern && !f.mesh) || flat) ? '' : 'Select a profile or flat face',
    flat ? 69 : 0,
  )
  add(
    'Shape',
    'Extrude',
    'raise height lift depth push pull solid prism',
    'Drag the height arrow or enter a value',
    goto('extrude'),
    'E',
    !f || f.mesh || f.revolve || f.hidden ? 'Select a visible sketch or extrusion first' : '',
    sketch ? 120 : 5,
  )
  add(
    'Shape',
    'Hole',
    'screw hole bore drill countersink counterbore bolt circle pattern screw holes fastener',
    'Place holes and set the depth',
    goto('holes'),
    'O',
    solid && !f?.revolve && ((!f?.mesh && !f?.pattern) || flat) ? '' : 'Choose a solid or a flat face',
    flat ? 100 : solid ? 65 : 0,
  )
  const canRecover = isSTLPlateCandidate(ed.doc, f)
  add(
    'Shape',
    f?.mesh?.format==='glb'?'Edit GLB plate':'Edit STL plate',
    'recover convert mesh mounting plate holes spacing rebuild editable copy stl glb',
    'Check for a flat plate and rebuild its through holes in a copy',
    () => ed.show('plate'),
    '',
    canRecover ? '' : 'Select an unmodified STL or GLB plate',
    canRecover ? 105 : 0,
  )
  add(
    'Shape',
    'Hole spacing',
    'holes mounting center to center distance centres bolt spacing dimensions diameter plate pattern',
    canRecover
      ? 'Check this mesh for round holes and make an editable copy first'
      : 'Move two through holes together or keep one center fixed',
    () => ed.show(canRecover ? 'plate' : 'spacing'),
    '',
    canRecover || holeLayout(ed.doc, f) ? '' : 'Choose a plate with two individual round through holes',
  )
  add(
    'Shape',
    'Revolve',
    'spin lathe turn cylinder axis',
    'Rotate a profile about an axis',
    goto('revolve'),
    'W',
    f && !f.mesh && !f.shell && !f.draft && !f.drill ? '' : 'Select a sketch or a simple extrusion',
  )
  add(
    'Shape',
    'Loft',
    'transition profiles blend sections',
    'Connect different cross sections',
    goto('loft'),
    'T',
    canLoft(f) ? '' : 'Select a simple profile or loft',
  )
  const paths = ed.doc.paths?.filter((p) => !p.hidden) || []
  const sweep = f?.sweep ? f : paths.length === 1 ? paths[0] : null
  if (paths.length <= 1 || f?.sweep)
    add(
      'Shape',
      'Sweep',
      'pipe tube profile rail',
      'Follow a path with a profile',
      () => sweep && ed.useSweep(sweep),
      '',
      sweep ? '' : 'Draw a connected path first',
    )
  else
    for (const p of paths)
      add('Shape', 'Sweep · ' + p.name, 'pipe tube profile rail', 'Follow this path with a profile', () =>
        ed.useSweep(p),
      )
  const needTwo = ed.roots.length > 1 ? '' : 'Make two overlapping solid bodies first'
  add(
    'Combine',
    'Subtract',
    'cut remove negative boolean difference combine',
    'Use the second solid as a cutter',
    bool('cut'),
    'B',
    needTwo,
    group ? 115 : 50,
  )
  add(
    'Combine',
    'Union',
    'join merge add fuse boolean combine',
    'Join solids into one body',
    bool('join'),
    '',
    needTwo,
    group ? 114 : 49,
  )
  add(
    'Combine',
    'Intersect',
    'intersection overlap common boolean combine',
    'Keep only the shared volume',
    bool('intersect'),
    '',
    needTwo,
    group ? 113 : 48,
  )
  add(
    'Shape',
    'Split body',
    'slice cut apart divide separate',
    'Cut a solid with a plane',
    () => ed.startSplit(),
    'K',
    needsSolid,
  )
  add(
    'Transform',
    'Move',
    'translate rotate position shift',
    'Move a feature or body',
    goto('move'),
    'M',
    '',
    group || ed.selectedBody ? 95 : 4,
  )
  add(
    'Transform',
    'Align faces',
    'line up concentric center rim mate cylinder shaft pin hole bolt flush snap stand-off gap mount fitting assemble plane point seat part',
    'Match two flat faces or circular rims',
    () => ed.startAlignment(),
    'Q',
    (ed.batch?.pool.length || ed.stage?.meshes.length || 0) > 1 ? '' : 'Show two separate solids',
    ed.selection?.kind === 'face' || e?.diameter ? 99 : 44,
  )
  add(
    'Transform',
    'Align items',
    'center position match flush',
    'Align the bounds of two items',
    () => ed.show('align'),
    '',
    needsItem || (ed.fs.length < 2 ? 'Add a second item' : ''),
  )
  add(
    'Transform',
    'Pattern & mirror',
    'linear circular radial array reflect repeat',
    'Repeat a feature or mirror a sketch',
    () => ed.show('pattern'),
    '',
    needsItem,
  )
  add(
    'Transform',
    'Duplicate',
    'make a copy clone copy part duplicate item',
    'Make a copy of this item',
    () => ed.duplicate(),
    '',
    needsItem,
  )
  const ids = group?.ids || (ed.selection ? [ed.selection.mesh.id] : [])
  if (ed.excluded.size)
    add(
      'View',
      'Exit isolation',
      'show all unhide restore',
      'Return to all visible bodies',
      () => ed.exitIsolation(),
      '',
      '',
      116,
    )
  add(
    'View',
    'Isolate',
    'focus hide others isolate selection',
    'Show only the selected bodies',
    () => ed.isolate(ids),
    '',
    ids.length ? '' : 'Pick a face or body',
    group ? 93 : 0,
  )
  add(
    'Inspect',
    'Measure',
    'distance angle dimensions diameter inspection',
    'Pick points, lines and surfaces',
    goto('measure'),
    'D',
    '',
    solid ? 54 : 31,
  )
  add(
    'Inspect',
    'Check interference',
    'clash collision overlap assembly contact clearance fit gap parts',
    'Find overlapping parts and check gaps',
    () => ed.inspectFit(),
    '',
    (ed.batch?.pool.length || ed.stage?.meshes.length || 0) > 1 ? '' : 'Show two or more separate solids',
    group ? 106 : 39,
  )
  add(
    'Inspect',
    'Section view',
    'cross section plane cutaway slice',
    'Look inside without cutting the model',
    goto('section'),
    'X',
    needsAny,
  )
  add(
    'Inspect',
    'Model measurements',
    'volume area mass weight bounding box dimensions',
    'Inspect dimensions and volume',
    () => ed.show('metrics'),
    '',
    needsAny,
  )
  add(
    'Design',
    'Drawing sheet',
    'blueprint print pdf orthographic dimension drawing',
    'Create dimensioned views of the model',
    () => {
      ed.sheetScope = ed.selectedBody?.mesh.id || ''
      ed.show('sheet')
    },
    'Y',
    needsAny,
  )
  add(
    'Design',
    'Variables',
    'parameters equations formula expressions',
    'Drive dimensions with formulas',
    () => ed.show('variables'),
    'U',
  )
  add(
    'Design',
    'Grid & snapping',
    'units snap increment magnet precision',
    'Adjust grid spacing and snapping',
    () => ed.show('snap'),
  )
  add('Design', 'Items and properties', 'list features history tree', 'Browse and edit the design', () => {
    ed.sideOpen = true
    ed.notify()
  })
  for (const side of ['home', 'top', 'front', 'right', 'left', 'back', 'bottom']) {
    const name = side[0].toUpperCase() + side.slice(1) + ' view'
    add('View', name, side === 'home' ? 'isometric iso camera' : 'camera orthographic', 'Turn the camera', () =>
      ed.stage?.orient(side),
    )
  }
  add(
    'Files',
    'Trace picture',
    'image photo scan logo picture drawing outline trace artwork raster png jpg jpeg gif webp calibrate scale reference',
    ed.selectedFace
      ? 'Sketch, raise or engrave a picture on this face'
      : 'Scale and trace a picture in this design',
    () => importFile(true, true),
  )
  add(
    'Files',
    'Open file',
    'import svg vector logo artwork picture photo image png jpg trace qr step stp dxf project stl glb gltf blender nomad',
    'Open a design or geometry file',
    () => importFile(),
  )
  add(
    'Files',
    'Insert into design',
    'insert svg artwork logo picture photo image png jpg trace qr import assembly step stp dxf stl glb gltf blender nomad add',
    'Place files in the current design',
    () => importFile(true),
  )
  add(
    'Files',
    '3D import settings',
    'origin separate parts placement assembly units',
    'Choose placement and parts',
    () => ed.show('fileOptions'),
  )
  add(
    'Files',
    'Export',
    '3d print 3d printing print model save download share step stp stl 3mf glb gltf blender nomad dxf project',
    'Save a copy or export the model',
    () => ed.show('export'),
  )
  add(
    'Design',
    'Learn PlaneToPart',
    'guided project exercises lessons path triangle extrude build controller walkthrough tutorial',
    'Start a tutorial or continue your practice',
    () => ed.show('learn'),
  )
  add(
    'Shape',
    'Sculpt',
    'clay brush mesh organic form hand smooth inflate pinch deform freeform carve sphere',
    'Add a new sculpted body or refine a mesh',
    () => ed.startSculpt(ed.sel?.sculpted ? ed.sel.id : undefined),
    '',
    ed.builderIssue ? 'Finish this edit first.' : '',
  )
  add(
    'Design',
    'Design review',
    'compare changes revisions class assignment review package parts list zip bom csv',
    'Review visible bodies and save a report',
    () => ed.show('designReview'),
    '',
    ed.builderIssue || (!ed.stage?.meshes.length ? 'Open a design with visible solids.' : ''),
  )
  add(
    'Design',
    'Connect agent',
    'mcp agent ai claude codex paste draft connector',
    'Review an editable draft or connect over MCP',
    () => ed.show('agent'),
    '',
    ed.builderIssue ? 'Finish this edit first.' : '',
  )
  add(
    'Design',
    'Part builder',
    'storage container organizer organiser bin compartments dividers slots tray round caddy grid box template',
    'Build bins, gears or metric hardware',
    () => ed.show('builder'),
    '',
    ed.builderIssue,
    34,
  )
  add(
    'Design',
    'Spur gears',
    'gear pair teeth shaft transmission involute module ratio backlash pinion',
    'Model a gear or a matching pair and preview the motion',
    () => ed.show('builder', 'gear'),
    '',
    ed.builderIssue,
  )
  add(
    'Design',
    'Metric hardware',
    'socket cap screw bolt nut washer DIN M3 M4 M5 M6 M8 fastener hardware',
    'Add a screw, bolt, nut or washer at a hole or face',
    () => ed.show('builder', 'hardware'),
    '',
    ed.builderIssue,
  )
  add('Files', 'Home', 'dashboard tutorials projects', 'Go to PlaneToPart home', () => ed.show('home'))
  add('Files', 'My designs', 'library projects open', 'Open a saved project', () => ed.show('library'))
  add(
    'Design',
    'What does this do?',
    'tool help examples before after tooltips explanation guide',
    'Explore tools without changing the model',
    () => explainTool(),
  )
  add('Files', 'Example projects', 'tutorial sample learn starter', 'Explore editable designs', () =>
    ed.show('examples'),
  )
  add(
    'Design',
    'Help & shortcuts',
    'guide keyboard tips learn',
    'Gestures and keyboard shortcuts',
    () => ed.show('help'),
    '?',
  )
  for (const p of ed.doc.planes || [])
    add('Plane', p.name, 'plane', 'Start a sketch here', () => ed.drawOnGuide(p), '', '', 0, true)
  for (const p of ed.doc.paths || [])
    add('Path', p.name, 'path', 'Edit this path', () => ed.openPath(p), '', '', 0, true)
  const info = itemSearchInfo(ed.fs)
  for (const [i, item] of ed.fs.entries())
    add(
      'Item',
      item.name,
      info[i].keywords,
      info[i].hint,
      () => {
        ed.use('select')
        ed.select(item.id, true)
      },
      '',
      '',
      0,
      true,
    )
  return entries
}
