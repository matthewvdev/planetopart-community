import type { Task, Lab } from './tutorialPart.ts'
import type { Course } from './courseCatalog.ts'

// Optional recall prompts. Opening an answer never credits a CAD operation.
// Keep the same unit conventions, terms and examples in print and on screen.
export const checks: Record<Task, [tool: string, question: string, answer: string]> = {
  'tag-start': [
    'Extrude',
    'What changes when you pull the arrow?',
    'The outline stays 60 × 26 mm. A 4 mm pull adds thickness perpendicular to the sketch.',
  ],
  'tag-corners': [
    'Corner radius',
    'Why change the outline before finishing the rim?',
    'A corner radius rounds the whole side of the tag. The chamfer in the last step only trims the top edge.',
  ],
  'tag-hole': [
    'Hole',
    'Why is the hole center at −21 mm?',
    'The tag starts at X = −30 mm. Move 9 mm toward the middle to reach −21. A 3 mm radius leaves 6 mm of material to the left.',
  ],
  'tag-bevel': [
    'Chamfer',
    'Which face stays flat against a table?',
    'The bottom. Selecting Top trims only the upper perimeter, leaving the full outline underneath.',
  ],
  'tray-start': [
    'Extrude',
    'Which dimension will set the floor thickness?',
    'The difference between the outside height and the pocket depth. A 20 mm block with a 17 mm cut leaves 3 mm.',
  ],
  'tray-corners': [
    'Corner radius',
    'How can a curved wall stay 4 mm thick?',
    'Use concentric arcs. The inner radius is the 8 mm outer radius minus the 4 mm wall thickness.',
  ],
  'tray-left': [
    'Subtract',
    'What would Through all do here?',
    'It would cut out the floor. A blind cut stops at a specified depth and leaves the bottom intact.',
  ],
  'tray-right': [
    'Duplicate',
    'How wide is the divider?',
    'The centers are 48 mm apart. Each pocket extends 22 mm toward the middle, leaving 48 − 22 − 22 = 4 mm.',
  ],
  'spacer-start': [
    'Extrude',
    'Why use the grid origin?',
    'The shoulder and bore will share this center. A common axis makes the sections easy to align.',
  ],
  'spacer-shoulder': [
    'Union',
    'How many bodies should you see?',
    'One. The shoulder touches the flange and Union adds its material to that body. Both dimensions stay editable.',
  ],
  'spacer-bore': [
    'Through all',
    'What if you make the shoulder taller?',
    'Through all follows the thickness of the target body. The bore still opens at both ends.',
  ],
  'spacer-bevel': [
    'Chamfer',
    'Why bevel just the top?',
    'The sloped edge guides another part onto the shoulder. The wide face of the flange remains available as a seat.',
  ],
  'gears-start': [
    'Gear settings',
    'How do you find the pitch diameter?',
    'Multiply module by tooth count. At module 1.5, a 20-tooth gear has a pitch diameter of 30 mm.',
  ],
  'gears-driver': [
    'Driver bore',
    'Does a bigger shaft hole change the gear ratio?',
    'No. It changes the material around the shaft. The tooth counts determine the ratio.',
  ],
  'gears-pair': [
    'Gear pair',
    'How many turns does the larger gear make?',
    'One turn for every two driver turns. The two external gears rotate in opposite directions.',
  ],
  'gears-driven': [
    'Driven bore',
    'Why are the shaft centers 45 mm apart?',
    'The pitch circles touch. Adding their radii gives 15 + 30 = 45 mm, independent of the bore sizes.',
  ],

  outline: [
    'Rectangle',
    'Why start at opposite signed coordinates?',
    'The midpoint of −55 and 55 is zero. Centering both axes makes later holes and controls easy to mirror.',
  ],
  height: [
    'Extrude',
    'Where does the next sketch sit?',
    'The base is at Z = 0. A positive 28 mm extrusion puts the top face at Z = 28 mm.',
  ],
  bevel: [
    'Chamfer',
    'Which operation creates a flat sloping face?',
    'Chamfer. Corner radius changes the outline, while a fillet would blend the rim with a curved surface.',
  ],
  triangle: [
    'Path on face',
    'Why pick the face just once?',
    'A face defines the sketch plane. A second pick selects the whole body and changes the tools available.',
  ],
  close: [
    'Line',
    'How do you know you can pull the triangle?',
    'A closed boundary fills blue. An open chain can guide a sweep, but it has no enclosed area to extrude.',
  ],
  raise: [
    'Union',
    'Can you move this key on its own?',
    'Union adds material to the case. You can revise the feature, but the result is still one solid.',
  ],
  recess: [
    'Subtract',
    'Where is the bottom of the pocket?',
    'A 3 mm cut from the top at Z = 28 mm puts the pocket floor at Z = 25 mm.',
  ],
  button: [
    'New body',
    'What stays editable when the key is separate?',
    'You can reposition or recolor the key without moving the case. The sketch still defines its outline.',
  ],
  dial: [
    'Circle',
    'Why does dot 2 sit 16 mm from the center?',
    'Circle uses a radius. The diameter in Properties spans the full circle and reads 32 mm.',
  ],
  round: [
    'Fillet',
    'Which rim still meets the case squarely?',
    'The lower rim. A top fillet blends the upper edge while keeping the full bottom face flat.',
  ],
  shell: [
    'Shell',
    'How much room is inside the housing?',
    'Before cutting the openings, subtract two 6 mm walls from each horizontal span. The inside spans 98 × 58 mm at its widest.',
  ],
  mounts: [
    'Counterbore',
    'Why are there two circles at each mount?',
    'The 5 mm opening passes through. The wider 10 mm recess stops after 3 mm to form a flat seat for the screw head.',
  ],
  grips: [
    'Bolt circle',
    'How far apart are neighboring grips in degrees?',
    'Ten equally spaced holes divide a full turn into 36° intervals. Their centers lie 11 mm from the dial axis.',
  ],
  slot: [
    'Slot',
    'Why is this slot 41 mm long?',
    'Its end centers are 35 mm apart. Two rounded ends add 3 mm each, half the 6 mm width.',
  ],
  slider: [
    'New body',
    'What keeps the slider from becoming part of the case?',
    'New body gives the slider its own solid. Its footprint can cover the track while the pocket stays editable underneath.',
  ],
  lights: [
    'Duplicate',
    'How much space is between neighboring indicators?',
    'The center spacing is 8 mm. The two half-diameters take up 4 mm, leaving a 4 mm gap.',
  ],
  route: [
    'Tangent arc',
    'Why end the path instead of closing it?',
    'A cable follows an open centerline. The tangent arc changes direction without a sharp kink.',
  ],
  sweep: [
    'Sweep',
    'What controls the cable thickness?',
    'The round profile sets the diameter. The route controls the length and bends separately.',
  ],
  measure: [
    'Measure edges',
    'What if the reading is 10 mm?',
    'That is the counterbore for the screw head. Pick the smaller circular edge below it to measure the through hole.',
  ],
  section: [
    'Section view',
    'Does the section remove material?',
    'The slice only changes the view. Setting Y to 25 mm passes through the rear pair of holes, so you can compare both recesses.',
  ],
  drawing: [
    'Drawing sheet',
    'Why include more than one view?',
    'The top view shows the hole pattern. A side view shows the case height and the controls above it.',
  ],
  export: [
    'Project export',
    'Which file should a teammate use to revise the design?',
    'The .planetopart project keeps the feature list, sketches and dimensions. Keep a project copy alongside any print mesh.',
  ],

  'watch-outline': [
    'Circle',
    'Which value will Properties show?',
    'A radius of 21 mm gives a diameter of 42 mm. Placing the center at the origin gives every hand and marker the same reference.',
  ],
  'watch-raise': [
    'Extrude',
    'What identifies the top of the case?',
    'Its top plane is 6 mm above XY. Later features can use that face as their starting plane.',
  ],
  'watch-chamfer': [
    'Chamfer',
    'Why leave the bottom edge square?',
    'A top chamfer catches the light around the dial. The full bottom face stays flat.',
  ],
  'watch-seat': [
    'Subtract',
    'How wide is the bezel before the bevel?',
    'The case diameter exceeds the pocket diameter by 6 mm. That gives a 3 mm band on each side.',
  ],
  'watch-insert': [
    'New body',
    'Why is the radial gap only 0.2 mm?',
    'The difference in diameters is 0.4 mm. Centering the dial splits that allowance equally between opposite sides.',
  ],
  'watch-paint': [
    'Body color',
    'What does a color change tell you?',
    'If the dial changes color on its own, it has its own body. It can be revised independently of the case.',
  ],
  'watch-window': [
    'Through all',
    'Why can you still see a floor?',
    'The cut belongs to the dial. The case is a separate solid below it and keeps its floor.',
  ],
  'watch-rotor': [
    'New body',
    'How much room surrounds the wheel?',
    'The opening is 8.4 mm and the wheel is 7.8 mm across. The centered wheel leaves 0.3 mm per side.',
  ],
  'watch-wheel-bore': [
    'Through all',
    'Why offset the first hole from the axis?',
    'The offset becomes the radius of the pattern. A centered hole would repeat in the same spot.',
  ],
  'watch-wheel-pattern': [
    'Circular pattern',
    'Why use the wheel center for the pattern?',
    'The six cuts need to orbit the small wheel at Y = −7.5 mm. The case center would spread them across the dial.',
  ],
  'watch-jewel': [
    'New body',
    'Why place the jewel on the wheel axis?',
    'The six cutouts leave a solid hub at the center. A separate cap can have its own color and height.',
  ],
  'watch-index': [
    'Rectangle',
    'Why start at twelve o’clock?',
    'The first bar sets the direction of every copy. Centering it on X = 0 gives the pattern a straight reference.',
  ],
  'watch-hours': [
    'Circular pattern',
    'What does Rotate copies change?',
    'It turns each bar with its position, so the long side always points toward the center. A fixed orientation would leave all twelve bars parallel.',
  ],
  'watch-minute-dot': [
    'Circle',
    'Will the tiny dot stay inside the dial?',
    'Its outer edge reaches 16.9 + 0.3 = 17.2 mm from the center. The dial radius is 17.8 mm.',
  ],
  'watch-minute-ring': [
    'Circular pattern',
    'Why does every fifth dot meet an hour bar?',
    'The minute spacing is 6°. Five intervals make 30°, exactly one hour spacing.',
  ],
  'watch-hour-hand': [
    'Rectangle',
    'Why start with the short hand upright?',
    'A straight sketch lets you set width and length precisely. Move can set the angle separately.',
  ],
  'watch-hour-angle': [
    'Move by value',
    'Why translate and rotate together?',
    'Move turns the hand around its middle. The X and Y offsets bring the end back to the shaft.',
  ],
  'watch-minute-hand': [
    'New body',
    'Why sketch on the short hand?',
    'It sets the longer hand one level higher. Check the stack from the side to see how the hand clears the markers.',
  ],
  'watch-minute-angle': [
    'Move by value',
    'Why does the ten-minute position use −60°?',
    'Viewed from above, a negative Z rotation turns clockwise. Each minute spans 6°, so ten marks span 60°.',
  ],
  'watch-hub': [
    'Circle',
    'Why center the cap at the origin?',
    'Both hands turn around the same point. A centered cap covers their inner ends at different display angles.',
  ],
  'watch-winder': [
    'YZ plane',
    'Which way will this extrusion travel?',
    'The YZ plane is perpendicular to X. Its base offset moves the crown outward from the side of the case.',
  ],
  'watch-lug': [
    'Union',
    'Why set the base offset to 1 mm?',
    'A 4 mm lug centered on a 6 mm case leaves 1 mm above and below it. Union attaches it to the case.',
  ],
  'watch-reflect': [
    'Mirror',
    'How do two mirror lines produce four lugs?',
    'The vertical line gives a left and right pair. Mirroring each across the horizontal centerline makes the opposite pair.',
  ],
  'watch-strap': [
    'Corner radius',
    'Why is the strap 18 mm wide?',
    'The lug openings run from X = −9 to X = 9 mm. The band uses that full span in this display model.',
  ],
  'watch-reflect-strap': [
    'Mirror',
    'Which coordinate changes sign?',
    'A horizontal mirror through the origin reverses Y while preserving X. Both bands stay centered.',
  ],
  'watch-hole': [
    'Through all',
    'How much band remains beside the hole?',
    'With the hole centered, subtract 3 mm from the 18 mm band and divide by two. Each side has 7.5 mm.',
  ],
  'watch-hole-row': [
    'Linear pattern',
    'Why does the third hole sit at Y = −54 mm?',
    'Count includes the first hole. Two more intervals of 7 mm run downward from −40 mm.',
  ],

  'v8-pin': [
    'Extrude and Chamfer',
    'Why bevel both ends of the pin?',
    'Two rods share this pin. A bevel on each end gives a lead-in on either side without changing the diameter along the middle.',
  ],
  'v8-rod': [
    'Diameter and depth',
    'Why cut deeper than the rod thickness?',
    'The tool starts 1 mm before an 8 mm rod. A 10 mm cut clears the far face by another millimeter.',
  ],
  'v8-piston': [
    'Extrude',
    'Why does 14 mm of travel remove 12 mm of material?',
    'The first 2 mm are below the piston. The rest hollows the skirt and leaves a 4 mm crown.',
  ],
  'v8-bore': [
    'Variables',
    'What happens if Bore increases by 2 mm?',
    'The linked piston diameter also grows by 2 mm. Bore − 0.6 mm keeps 0.3 mm of nominal clearance on each side.',
  ],
  'v8-pair': [
    'Diameter and depth',
    'What keeps the two rods side by side?',
    'They share a crankpin axis but their centers are offset along it. Orbit the pin to compare their positions.',
  ],
  'v8-four': [
    'Position',
    'Why use 28.222 mm for this throw?',
    'The shaft center is at 36 mm. Moving the pin 7.778 mm below it puts it a quarter turn from the previous throw.',
  ],
  'v8-eight': [
    'Extrude',
    'Why edit each shaft end separately?',
    'The front nose and the flywheel end support different parts. Their heights can change independently.',
  ],
  'v8-case': [
    'Extrude',
    'Where do the extra 2 mm of depth go?',
    'The tunnel spans the 184 mm case plus 1 mm of travel outside each end. Check both end faces for an opening.',
  ],
  'v8-sump': [
    'Radius and Chamfer',
    'Which value changes the outline in plan view?',
    'The 8 mm corner radius sets the outline of the pan. The 2 mm chamfers slope its top and bottom edges.',
  ],
  'v8-bank': [
    'Extrude',
    'Why do the four cylinders share a diameter?',
    'A shared Bore variable keeps each cylinder consistent. The individual depth still determines whether each cut breaks through.',
  ],
  'v8-head': [
    'Radius and Chamfer',
    'Where should you look for an oversized chamfer?',
    'Check the narrow strip along the bolt row. A larger bevel reduces the flat area available around the heads.',
  ],
  'v8-ribs': [
    'Variables',
    'How far do the ribs stand above the bolt heads?',
    'The shared rib height is 2.5 mm. The bolt heads stay at 2.2 mm, a difference of 0.3 mm.',
  ],
  'v8-port': [
    'Revolve',
    'When do you need a full revolution?',
    'The intake uses a full turn to close its wall. A partial turn makes the header bend end in a new direction.',
  ],
  'v8-collector': [
    'Diameter and depth',
    'How thick is the tube wall?',
    'The outside diameter is 19 mm and the bore is 14 mm. Half the 5 mm difference gives a 2.5 mm wall.',
  ],
  'v8-second': [
    'Position',
    'How far does the bank travel?',
    'From −4.5 mm to +4.5 mm is a 9 mm move along its local horizontal axis. The supported bores follow.',
  ],
  'v8-intake': [
    'Revolve',
    'Why is the opening still there after a full turn?',
    'The profile stays away from the rotation axis. The offset preserves a central opening even when the wall closes.',
  ],
  'v8-drive': [
    'Subtract',
    'Why do the pulleys stay intact?',
    'The cut targets the belt. The pulleys are separate bodies, so the same cutting volume leaves them alone.',
  ],
  'v8-badge': [
    'Subtract',
    'What should show through the two openings?',
    'Both cuts belong to the numeral. The red plate underneath is a separate body and remains visible through the 8.',
  ],

  combine: [
    'Combine',
    'What happens if you swap the two bodies?',
    'Union and Intersect keep the same volume. Subtract changes because the first body is the one you keep.',
  ],
  edge: [
    'Single edge',
    'Why select the edge instead of the face?',
    'An edge pick limits the finish to that edge. Selecting a whole loop can change every edge around the rim.',
  ],
  plane: [
    'Workplane',
    'What does a tilted plane change?',
    'It changes the local sketch axes and the direction of a future pull. The existing body stays where it is.',
  ],
  rules: [
    'Length constraint',
    'What does a constraint preserve?',
    'A driving length holds the distance between the endpoints as other parts of the sketch move.',
  ],
  loft: [
    'Loft',
    'What controls the transition?',
    'The first section sets the base. The upper profile sets the other end, and the height controls how quickly the shape changes.',
  ],
  turn: [
    'Revolve',
    'How much of a turn is missing?',
    'A full circle is 360°. A 270° sweep leaves an open quarter, which makes the cross section easy to see.',
  ],
  align: [
    'Align faces',
    'Why enter a negative gap?',
    'The sign selects the direction along the face normal. Here a negative gap seats the pin in the bore. Twist rotates it around the same axis.',
  ],
  fit: [
    'Check interference',
    'Can a clearance check flag parts that never overlap?',
    'Yes. A gap smaller than the requested minimum can fail a clearance check even when there is no shared volume.',
  ],
  art: [
    'SVG engraving',
    'Why choose closed artwork?',
    'A closed outline encloses material to remove. An open stroke by itself has no area to engrave.',
  ],
  split: [
    'Split body',
    'Which axis is perpendicular to YZ?',
    'X. At X = 0 the plane divides this centered case into left and right halves.',
  ],
  variables: [
    'Variables',
    'What if pitch changes from 15 to 16 mm?',
    'A width linked to pitch × 7 grows from 105 to 112 mm. Changing the variable updates every linked dimension.',
  ],
  offset: [
    'Offset on face',
    'Why does width shrink by 8 mm?',
    'The inset moves both opposite sides in by 4 mm. Measure from the top face boundary, which is already smaller than the base.',
  ],
  text: [
    'Editable text',
    'Why try P8?',
    'The P has one opening and the 8 has two. After the cut, look for three small islands of uncut material.',
  ],
  ring: [
    'Nested profiles',
    'What keeps the center island?',
    'Selecting the band uses the inner circle as a hole in the cutting tool. The center stays at the original height.',
  ],
  spacing: [
    'Hole spacing',
    'How far does each hole move?',
    'Adding 5 mm to the spacing about the midpoint moves each hole outward by 2.5 mm. A quarter inch equals 6.35 mm.',
  ],
}

export const challenges: Record<Course['id'] | Lab, string> = {
  tag: 'Move the hole 2 mm toward the center. Use Measure to compare the material on either side.',
  tray: 'Change both pocket depths to leave a 5 mm floor. Check the result in Section view.',
  spacer: 'Raise the shoulder by 4 mm. Look underneath to check that the bore still passes through.',
  gears: 'Try a 3∶1 pair. Predict the output speed before you run Motion.',
  controller: 'Make the dial 2 mm taller. Check the grips from the side, then update the drawing sheet.',
  watch: 'Give the two hands contrasting colors. Zoom out and check that you can still tell them apart.',
  v8: 'Inspect an XZ section at Y = −69 mm. Find the piston, pin and cylinder wall.',
  combine: 'Edit Operation 1 in Items. Compare the volume left by Intersect and Subtract.',
  edge: 'Undo, then try a chamfer on the same edge. Compare the two profiles from the side.',
  plane: 'Draw a circle on the saved plane and pull it 8 mm. Orbit to inspect the angle.',
  rules: 'Move another corner. Check which dimensions the sketch can still change.',
  loft: 'Make a second loft with a wider top and compare its slope in a side view.',
  turn: 'Increase the sweep to 360°. Inspect the central opening from above.',
  align: 'Try a different twist angle. Check whether the centers still line up.',
  fit: 'Run the check again at a different clearance. Compare contact and interference.',
  art: 'Try your own closed SVG. Compare a raised mark with a shallow engraving.',
  split: 'Move one half aside. Inspect the newly exposed face from both directions.',
  variables: 'Set pitch to 16 mm. Verify that the width updates to 112 mm.',
  offset: 'Turn the inset sketch into a shallow pocket. Check the wall width in plan view.',
  text: 'Edit P8 to B8. Count the islands left after the engraving updates.',
  ring: 'Change the inner radius. Check which part of the recess stays fixed.',
  spacing: 'Hold Hole A fixed and change the spacing again. Compare the new midpoint.',
}
