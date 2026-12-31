// Each exercise exposes an unfinished feature in the detailed model. The keys
// refer to the live Properties fields or the regular Extrude and Chamfer tools.
export type PracticeEdit = {
  part: string
  field: 'h' | 'w' | 'size' | 'x' | 'y' | 'z' | 'radius' | 'angle'
  initial: number
  goal: number
}
export const v8Steps = [
  {
    id: 'v8-pin',
    title: 'Extrude the crankpin',
    through: 'pin1',
    edits: [
      { part: 'pin1', field: 'h', initial: 0, goal: 18 },
      { part: 'pin1', field: 'size', initial: 0, goal: 0.4 },
    ],
    instruction: 'Extrude the selected 9 mm circle to 18 mm. Choose Chamfer and set Both edges to 0.4 mm.',
    hint: 'The sketch is on the XZ plane, 11 mm off the shaft axis. The pin carries two rods. Chamfer both ends for a lead-in on each side.',
    success: 'The 18 mm pin has two beveled ends.',
    action: 'Extrude and Chamfer',
  },
  {
    id: 'v8-rod',
    title: 'Bore the connecting rod',
    through: 'journalB1',
    edits: [
      { part: 'journalB1', field: 'w', initial: 7, goal: 9.2 },
      { part: 'journalB1', field: 'h', initial: 4, goal: 10 },
    ],
    instruction: 'Set Diameter to 9.2 mm on Journal bore B1. Choose Extrude and cut 10 mm deep.',
    hint: 'The big end of the rod is 8 mm thick. Starting 1 mm before it and cutting 10 mm clears both faces. A 9.2 mm bore leaves a 0.1 mm gap on each side of the pin.',
    success: 'The rod fits around the 9 mm crankpin.',
    action: 'Properties and Extrude',
  },
  {
    id: 'v8-piston',
    title: 'Hollow the piston',
    through: 'wristB1',
    edits: [{ part: 'skirtB1', field: 'h', initial: 5, goal: 14 }],
    instruction: 'Choose Extrude on Piston skirt B1. Set Depth to 14 mm.',
    hint: 'The cutter starts 2 mm below the piston, so a 14 mm cut removes 12 mm of material. The remaining 4 mm at the top is the crown.',
    success: 'The pocket clears the wrist pin.',
    action: 'Extrude',
  },
  {
    id: 'v8-bore',
    title: 'Size the piston',
    through: 'wristB1',
    instruction: 'In Properties, open Variables. Set Bore to 34 mm and choose Apply changes.',
    hint: 'Under Linked dimensions, the piston diameter follows Bore − 0.6 mm. Watch it change from 31.4 to 33.4 mm.',
    success: 'The piston leaves 0.3 mm of clearance per side.',
    action: 'Variables',
    variable: { name: 'Bore', initial: '32 mm', goal: 34 },
  },
  {
    id: 'v8-pair',
    title: 'Fit the second rod',
    through: 'main1',
    edits: [
      { part: 'journalA1', field: 'w', initial: 8, goal: 9.2 },
      { part: 'journalA1', field: 'h', initial: 3, goal: 10 },
    ],
    instruction: 'Set Diameter to 9.2 mm on Journal bore A1. Use Extrude to cut 10 mm deep.',
    hint: 'Both connecting rods share a pin. Their centers sit 9 mm apart along the pin, with one piston leaning 45° each way.',
    success: 'Both rods fit the pin and form a 90° V.',
    action: 'Properties and Extrude',
  },
  {
    id: 'v8-four',
    title: 'Offset the second pin',
    through: 'main2',
    edits: [{ part: 'pin2', field: 'y', initial: 43.778, goal: 28.222 }],
    instruction: 'In Properties, expand Position on Crankpin 2. Set Vertical to 28.222 mm.',
    hint: 'The shaft is at 36 mm. Set the pin 7.778 mm below it instead of above. Keeping Horizontal at 7.778 mm puts this throw a quarter turn from the first one.',
    success: 'The second crankpin lines up with both rods.',
    action: 'Position',
  },
  {
    id: 'v8-eight',
    title: 'Extend the shaft',
    through: 'tail',
    edits: [
      { part: 'snout', field: 'h', initial: 12, goal: 34 },
      { part: 'tail', field: 'h', initial: 7, goal: 27.5 },
    ],
    instruction: 'Extrude Crankshaft nose to 34 mm. Select Flywheel shaft in Items and extrude it to 27.5 mm.',
    hint: 'The nose carries the front drive. The shorter shaft at the other end supports the flywheel. Orbit the model to see the four crankpins and eight pistons.',
    success: 'The crankshaft now reaches both end assemblies.',
    action: 'Extrude',
  },
  {
    id: 'v8-case',
    title: 'Cut the crankcase',
    through: 'passA4',
    edits: [
      { part: 'tunnel', field: 'w', initial: 30, goal: 42 },
      { part: 'tunnel', field: 'h', initial: 102, goal: 186 },
    ],
    instruction: 'Set Crankshaft tunnel to 42 mm in Diameter. Choose Extrude and cut 186 mm deep.',
    hint: 'The 184 mm case needs 1 mm of cutting travel beyond each end. The sloped openings on either side give the rods room to move.',
    success: 'The tunnel runs through the entire case.',
    action: 'Properties and Extrude',
  },
  {
    id: 'v8-sump',
    title: 'Round the oil pan',
    through: 'rear',
    edits: [
      { part: 'sump', field: 'radius', initial: 0, goal: 8 },
      { part: 'sump', field: 'size', initial: 0, goal: 2 },
    ],
    instruction: 'Set Corner radius to 8 mm on Oil pan. Choose Chamfer for a 2 mm bevel on Both rims.',
    hint: 'Corner radius rounds the rectangular outline at every height. Chamfer slopes the top and bottom edges. Orbit underneath to compare them.',
    success: 'The oil pan has round corners and beveled rims.',
    action: 'Properties and Chamfer',
  },
  {
    id: 'v8-bank',
    title: 'Finish the first bank',
    through: 'gussetB4',
    edits: [{ part: 'boreB4', field: 'h', initial: 10, goal: 58 }],
    instruction: 'Choose Extrude on Cylinder bore B4. Set Depth to 58 mm.',
    hint: 'The four bores are 43 mm apart. Their diameters follow Bore. A depth of 58 mm clears the 56 mm bank by 1 mm on each side.',
    success: 'All four cylinders are open.',
    action: 'Extrude',
  },
  {
    id: 'v8-head',
    title: 'Shape the cam cover',
    through: 'boltB3r',
    edits: [
      { part: 'coverB', field: 'radius', initial: 0, goal: 8 },
      { part: 'coverB', field: 'size', initial: 0, goal: 3 },
    ],
    instruction: 'Set Corner radius to 8 mm on Cam cover B. Choose Chamfer and set Both rims to 3 mm.',
    hint: 'The red cover sits on a seal above the silver head. Check that the top bevel leaves room for the bolts along both sides.',
    success: 'The cover has a 3 mm bevel around each rim.',
    action: 'Properties and Chamfer',
  },
  {
    id: 'v8-ribs',
    title: 'Raise five ribs at once',
    through: 'boltB3r',
    instruction: 'In Properties, open Variables. Set FinHeight to 2.5 mm and choose Apply changes.',
    hint: 'All five ribs share one height formula. The bolt heads stay at 2.2 mm. View the cover from the side to compare them.',
    success: 'All five ribs stand 0.3 mm above the bolts.',
    action: 'Variables',
    variable: { name: 'FinHeight', initial: '1 mm', goal: 2.5 },
  },
  {
    id: 'v8-port',
    title: 'Set two sweep angles',
    through: 'bandB1',
    edits: [
      { part: 'elbowB1', field: 'angle', initial: 15, goal: 45 },
      { part: 'bellB1', field: 'angle', initial: 180, goal: 360 },
    ],
    instruction:
      'In Properties, set Sweep angle to 45° on Header bend B1. Select Intake trumpet B1 in Items and set its Sweep angle to 360°.',
    hint: 'A partial revolution bends the copper pipe down to the header. A full revolution spins the intake outline into a hollow trumpet.',
    success: 'The bend meets the pipe and the trumpet closes.',
    action: 'Sweep angle',
  },
  {
    id: 'v8-collector',
    title: 'Bore the collector',
    through: 'outletB',
    edits: [
      { part: 'collectorBoreB', field: 'w', initial: 8, goal: 14 },
      { part: 'collectorBoreB', field: 'h', initial: 24, goal: 184 },
    ],
    instruction: 'Set Diameter to 14 mm on Tailpipe bore B. Use Extrude to cut 184 mm deep.',
    hint: 'The collector brings four pipes together. Subtract the 14 mm bore from the 19 mm outside diameter, then divide by two to get the wall thickness.',
    success: 'The collector has a 2.5 mm wall.',
    action: 'Properties and Extrude',
  },
  {
    id: 'v8-second',
    title: 'Stagger the banks',
    through: 'boltA3r',
    edits: [{ part: 'bankA', field: 'x', initial: -4.5, goal: 4.5 }],
    instruction: 'In Properties, expand Position on Cylinder bank A. Change Horizontal from −4.5 to 4.5 mm.',
    hint: 'The second bank faces the other way. Moving it 9 mm on its local horizontal axis carries its four bore cuts with it and centers the bank beneath the head.',
    success: 'The two banks now have the correct 9 mm stagger.',
    action: 'Position',
  },
  {
    id: 'v8-intake',
    title: 'Close the last intake',
    through: 'outletA',
    edits: [{ part: 'bellA4', field: 'angle', initial: 120, goal: 360 }],
    instruction: 'In Properties, set Sweep angle on Intake trumpet A4 to 360°.',
    hint: 'A full turn closes the gap in the last trumpet. Keep the 7 mm Axis offset so its center stays hollow. Look down the valley to count eight intakes.',
    success: 'Both rows have four complete trumpets.',
    action: 'Sweep angle',
  },
  {
    id: 'v8-drive',
    title: 'Open the drive belt',
    through: 'nut2',
    edits: [{ part: 'beltCut', field: 'h', initial: 3, goal: 10 }],
    instruction: 'Choose Extrude on Belt opening and cut 10 mm deep to reveal all three pulleys.',
    hint: 'The inner profile starts 1 mm behind the 8 mm belt. A 10 mm cut clears both faces without removing material from the separate pulleys.',
    success: 'The belt forms an open loop around three pulleys.',
    action: 'Extrude',
  },
  {
    id: 'v8-badge',
    title: 'Cut both openings in the 8',
    through: 'aperture1',
    edits: [
      { part: 'aperture-1', field: 'h', initial: 1.5, goal: 3 },
      { part: 'aperture1', field: 'h', initial: 1.5, goal: 3 },
    ],
    instruction:
      'Choose Extrude and cut Badge opening 1 to 3 mm. Select Badge opening 2 in Items and cut it to 3 mm too.',
    hint: 'Both cuts belong to the 8, so the red plate stays intact. After finishing, choose Measure → Section, select XZ and set Y to −69 mm to see the first piston.',
    success: 'The red plate shows through both holes in the 8.',
    action: 'Extrude',
  },
] as const

export type V8Step = (typeof v8Steps)[number]['id']
export function isV8Step(task: string): task is V8Step {
  return v8Steps.some((stage) => stage.id === task)
}
