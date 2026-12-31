import { assemblyStage, assemblyTitles, isAssemblyStep } from './guidedAssemblies.ts'
import { buildLesson } from './guidedActions.ts'
import { isBuildStep, buildTitles } from './guidedBuilds.ts'
import type { Step, Lab, Task } from './tutorialPart.ts'

export const labTitles: Record<Lab, string> = {
  combine: 'Combine overlapping solids',
  edge: 'Drag a single edge',
  plane: 'Sketch on a tilted plane',
  rules: 'Constrain a triangle',
  loft: 'Loft a transition',
  turn: 'Revolve a profile',
  align: 'Align two parts',
  fit: 'Inspect a fit',
  art: 'Engrave an SVG',
  split: 'Split a body',
  variables: 'Link dimensions',
  offset: 'Offset a face',
  text: 'Engrave editable text',
  ring: 'Cut a ring-shaped pocket',
  spacing: 'Fit a mounting plate',
}

export const titles: Record<Task, string> = {
  outline: 'Sketch the housing',
  height: 'Raise the case',
  bevel: 'Soften the corners',
  triangle: 'Start on the top face',
  close: 'Close the triangle',
  raise: 'Lift the triangle',
  recess: 'Try a shallow cut',
  button: 'Make the key separate',
  dial: 'Draw a volume dial',
  round: 'Round the rim',
  shell: 'Hollow the underside',
  mounts: 'Mirror four mounts',
  grips: 'Add dial grips',
  slot: 'Cut the slider track',
  slider: 'Add the slider',
  lights: 'Copy the indicators',
  route: 'Bend the cable',
  sweep: 'Sweep the cable',
  measure: 'Check a dimension',
  section: 'Look inside',
  drawing: 'Make a drawing',
  export: 'Keep an editable copy',
  ...labTitles,
  ...buildTitles,
  ...assemblyTitles,
}

type Lesson = { title: string; instruction: string; hint: string; success: string }

// Content only. The current selection, tool and draft determine the live prompt in lessonGuide.
const lessons: Record<Step | Lab, [instruction: string, hint: string, success: string]> = {
  outline: [
    'Draw a centered 110 × 70 mm rectangle on the XY grid.',
    'Choose Rectangle and tap the two corners at (−55, 35) and (55, −35). To correct a sketch, select it in Items. Set Width and Depth in Properties and both coordinates under Position to 0.',
    'Centered rectangle · 110 × 70 mm',
  ],
  height: [
    'Extrude the rectangle to 28 mm.',
    'Drag the blue arrow or tap its number and enter 28. You can also type 14*2. Height starts at the sketch plane.',
    'The housing is 28 mm tall.',
  ],
  bevel: [
    'Set Corner radius to 7 mm in Properties, then use Chamfer on the top rim at 2 mm.',
    'Corner radius rounds the four vertical corners. Chamfer cuts a sloping face around the rim. Choose Top for all the upper edges.',
    '7 mm corners and a 2 mm top chamfer.',
  ],
  triangle: [
    'Select the broad top face, then choose Path on face.',
    'Tap the flat center once. A second tap selects the whole body. The sketch plane should sit 28 mm above the grid.',
    'The path is on the top of the housing.',
  ],
  close: [
    'Use Line to connect 1 → 2 → 3 → 1. A blue fill confirms a closed profile.',
    'For exact coordinates, use Enter a point for (−35, −10), (−10, 5) and (−35, 20). Close joins the ends. End leaves the path open.',
    'The blue area is a closed profile.',
  ],
  raise: [
    'Select the filled triangle and use Union to raise it 6 mm.',
    'Tap the shaded center, clear of the outline. Pull profile in the sketch panel also selects the area. Union joins the new material to the housing.',
    'The 6 mm projection belongs to the housing.',
  ],
  recess: [
    'Undo the pull and cut a 3 mm recess from the same triangle.',
    'Choose Undo in the editor. Select the blue fill again, choose Subtract and enter 3. A blind cut leaves material under the key.',
    'The pocket is 3 mm deep.',
  ],
  button: [
    'Undo the cut and raise the triangle as a 6 mm New body.',
    'Select the filled triangle and choose New body before entering 6. A separate key can move independently of the case.',
    'The play key is a separate body.',
  ],
  dial: [
    'Sketch a 32 mm circle on the top face. Make it a 10 mm New body.',
    'Choose Circle on face. Tap (20, 5) for the center, then (36, 5) for a 16 mm radius. Choose New body before entering the height.',
    'A separate 32 mm dial sits on the housing.',
  ],
  round: [
    'Use Fillet on the top rim of the dial. Set the radius to 2 mm.',
    'Select the dial in Items, then choose Fillet in the toolkit. Top rounds only the upper edge so the base stays flat.',
    'The upper rim has a 2 mm fillet.',
  ],
  shell: [
    'Use Shell in the housing’s Properties. Open the bottom and leave 6 mm walls.',
    'Select the original housing in Items. Shell removes the interior. Choose Bottom to keep the top face and its controls.',
    'The housing is hollow underneath.',
  ],
  mounts: [
    'Use Hole on face to mirror a counterbore to all four corners.',
    'Choose Counterbore and Through. Use a 5 mm hole, a 10 mm head and a 3 mm recess. Place it at face center and set offsets to 45 and 25 mm. Mirror to four corners, preview and cut.',
    'Four recessed screw mounts are ready.',
  ],
  grips: [
    'Cut ten shallow grips in a circle on top of the dial.',
    'Select the dial’s top face. In Hole on face, use Bolt circle with 2.5 mm holes, a 22 mm pitch diameter and a count of 10. Choose Blind and enter 1.5 mm.',
    'Ten evenly spaced grips surround the dial.',
  ],
  slot: [
    'Sketch a 6 mm wide slot on the housing and cut it 4 mm deep.',
    'Choose Rectangle on face, change Sketch shape to Slot and set Slot width to 6 mm. Place the two centers at (−30, −20) and (5, −20). Subtract leaves the bottom of the housing intact.',
    'The slider track is 4 mm deep.',
  ],
  slider: [
    'Draw a 10 × 12 mm rectangle across the slot. Raise it as a 5 mm New body.',
    'Select the flat housing beside the track so the sketch starts at 28 mm. The rectangle corners are (−20, −14) and (−10, −26).',
    'The separate slider spans the track.',
  ],
  lights: [
    'Make a 4 mm indicator, 1.5 mm tall. Duplicate it twice at 8 mm intervals.',
    'Sketch a circle at (20, −20) with radius 2. Raise it as a New body. In Properties, choose Duplicate and expand Position to set Horizontal to 28 mm. Duplicate again at 36 mm.',
    'Three indicators are spaced 8 mm apart.',
  ],
  route: [
    'Draw an open cable path on XY at 14 mm. Use Line, Tangent, then Line.',
    'Set Path plane offset to 14 mm. Use Line from (15, 35) to (15, 45), Tangent to (25, 55) and Line to (50, 55). Choose End to leave the route open for a sweep.',
    'The cable route bends smoothly away from the case.',
  ],
  sweep: [
    'Use Sweep on the open route and give the cable a 5 mm round section.',
    'Open the route from Items if needed. Choose Sweep at the bottom of the path panel. Round carries a circular cross section along the bend.',
    'A 5 mm cable follows the route.',
  ],
  measure: [
    'Use Measure and Edges to inspect the inner edge of a mounting hole.',
    'Tap the smaller circle inside a counterbore. Its diameter is 5 mm. The larger rim is the 10 mm head recess.',
    'The through hole measures 5 mm across.',
  ],
  section: [
    'Open Section view, choose XZ and set the position to 25 mm.',
    'Find Section view in Measure. A vertical slice at 25 mm cuts through the rear mounts. Section view leaves the solid intact.',
    'You can see the mounts and wall thickness in section.',
  ],
  drawing: [
    'From Export, open Drawing sheet and save a drawing.',
    'Check the projected views and scale. You can keep the sheet in the design or export a PDF or SVG for someone else.',
    'Your design has a drawing.',
  ],
  export: [
    'Choose PlaneToPart project from Export to keep an editable copy.',
    'The project file keeps the sketches, dimensions and features together. You can reopen it to revise the design.',
    'Your controller is complete.',
  ],
  combine: [
    'Use Combine to preview operations on the overlapping solids, then choose Apply.',
    'Union keeps both volumes. Subtract removes the tool volume from the target. Intersect keeps only their overlap.',
    'The combination can be edited in Items.',
  ],
  edge: [
    'Select the front edge. Drag its handle to round or chamfer it, then confirm.',
    'Drag up for a round or down for a chamfer. Enter 2 mm for a precise finish. Shift-click or tap + to select more edges.',
    'The selected edge has a finish.',
  ],
  plane: [
    'Select the top face, then use Plane to save a 25° workplane.',
    'Choose Angle in the Plane tool. Set Plane angle to 25°, then choose Save & sketch to work on the tilted plane.',
    'The new plane is available for sketches.',
  ],
  rules: [
    'Select the upright line of the triangle and set its length to 31 mm.',
    'Use Select in the path panel to pick the marked curve, then edit Curve size. The sketch keeps this dimension as a constraint.',
    'The sketch now has a constraint.',
  ],
  loft: [
    'Use Loft to blend the base into a 16 mm circle at a height of 24 mm.',
    'Choose Circle for the section profile. Set diameter to 16 mm and height to 24 mm, then choose Create loft.',
    'The loft transitions between two profiles.',
  ],
  turn: [
    'Revolve the profile, then set Sweep angle to 270° and Axis offset to 8 mm.',
    'Choose Revolve in the toolkit and confirm the preview. In Properties, change the angle for a three-quarter turn and offset the axis to leave a central opening.',
    'The profile sweeps through 270° about an offset axis.',
  ],
  align: [
    'Choose Align faces in the project menu. Select the pin end, then the fixed face. Set the gap to −36 mm and twist to 30°.',
    'Use the two marked faces in order. Set Alignment gap to −36 mm and Twist to 30° before you confirm.',
    'The two parts are aligned.',
  ],
  fit: [
    'Open Check interference in the project menu and check a 0.25 mm clearance.',
    'Minimum clearance flags parts that are close together even when their volumes do not overlap.',
    'The fit check is complete.',
  ],
  art: [
    'Select the top face, then use Insert into design to engrave an SVG 0.8 mm deep.',
    'Download the practice SVG here or choose your own closed artwork. Select the top face and use the project menu to insert the file. Choose Engrave and enter a thickness of 0.8 mm.',
    'The artwork is part of the solid.',
  ],
  split: [
    'Use Split body to divide the part on the YZ plane at 0 mm.',
    'Section view lets you preview the cut. Choose Split body and keep both sides to create two independent solids.',
    'Both sides are separate bodies.',
  ],
  variables: [
    'In Variables, define pitch as 15 mm and link the housing width to pitch * 7.',
    'Add a variable named pitch and give it the expression 15 mm. Link the width dimension, enter pitch * 7 as its formula and apply changes.',
    'The width is driven by a formula.',
  ],
  offset: [
    'Select the top face and use Offset on face to create a 4 mm offset.',
    'Enter 4 for Offset distance and choose Create offset. The new outline follows the original boundary at a constant distance.',
    'You created a parallel outline.',
  ],
  text: [
    'Use Text in a face sketch and engrave the letters 1 mm deep.',
    'Choose Path on face, then Text. Tap the marker and enter P8 or your own label. Choose Extrude or engrave this text, Subtract and a height of 1 mm.',
    'Your lettering is recessed by 1 mm.',
  ],
  ring: [
    'Draw circles of radius 20 and 10 mm at the origin. Cut the band between them 4 mm deep.',
    'Choose Path on face, then Circle. Draw radii of 20 mm and 10 mm from the center. Switch to Select and tap between the outlines. Choose Subtract and enter 4 mm.',
    'A 4 mm recess surrounds the center island.',
  ],
  spacing: [
    'Use Hole spacing to place two 6.35 mm holes 55 mm apart about the midpoint.',
    'Select the plate in Items. In Properties, open Hole spacing. Enter 55 for Center spacing and 1/4 in for Both diameters. Choose Midpoint to move the two holes equally.',
    'The two holes are centered 55 mm apart.',
  ],
}

export function lesson(task: Task): Lesson {
  if (isBuildStep(task)) return buildLesson(task)
  if (isAssemblyStep(task)) {
    const { title, instruction, hint, success } = assemblyStage(task)
    return { title, instruction, hint, success }
  }
  const [instruction, hint, success] = lessons[task]
  return { title: titles[task], instruction, hint, success }
}
