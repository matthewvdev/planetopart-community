// This course has its own step IDs. Work on the former assembly demonstration
// stays in the library without awarding credit for these sketch exercises.
export const watchSteps = [
  {
    id: 'watch-outline',
    title: 'Sketch the watch face',
    action: 'Circle',
    instruction: 'Choose Circle in the toolbar. Tap dot 1 at (0, 0), then dot 2 at (21, 0).',
    hint: 'Dot 1 sets the center on XY. Dot 2 sets a 21 mm radius for a 42 mm face. Leave it flat for now.',
    success: 'Your 42 mm circle is centered on the origin.',
  },
  {
    id: 'watch-raise',
    title: 'Raise the case',
    action: 'Extrude',
    instruction: 'Choose Extrude with the circle selected. Enter 6 mm for Height.',
    hint: 'Type 6 in the Height field or beside the blue arrow. Press Enter to confirm.',
    success: 'The flat sketch is now a 6 mm solid.',
  },
  {
    id: 'watch-chamfer',
    title: 'Bevel the bezel',
    action: 'Chamfer',
    instruction: 'Choose Chamfer in the toolbar. Set the edge to Top and enter 0.8 mm.',
    hint: 'Top bevels the whole upper rim. Check that the lower rim stays square.',
    success: 'The bevel runs all the way around the top rim.',
  },
  {
    id: 'watch-seat',
    title: 'Cut a seat for the dial',
    action: 'Circle',
    instruction: 'Draw a 36 mm circle on the case top. Choose Extrude and enter −2 mm.',
    hint: 'Start at (0, 0) and place the rim 18 mm away. The minus sign cuts down into the case, leaving a 4 mm floor.',
    success: 'The pocket leaves a solid floor and a concentric bezel.',
  },
  {
    id: 'watch-insert',
    title: 'Sketch the recessed dial',
    action: 'Circle',
    instruction:
      'Draw a 35.6 mm circle on the pocket floor. Choose Extrude → New body and set Height to 0.6 mm.',
    hint: 'The second dot sets a 17.8 mm radius. Choose New body before entering the height to keep the dial separate.',
    success: 'Your dial sits inside the case with 0.2 mm clearance.',
  },
  {
    id: 'watch-paint',
    title: 'Give the dial a finish',
    action: 'Midnight blue',
    instruction: 'Open Properties for the dial. Under Body color, choose Midnight blue.',
    hint: 'On a phone, tap Items and properties. Scroll down to the color swatches and check that only the dial changes.',
    success: 'The dial has its own finish.',
  },
  {
    id: 'watch-window',
    title: 'Open a window at six',
    action: 'Circle',
    instruction: 'Center an 8.4 mm circle at (0, −7.5) on the dial. Choose Extrude → Through all.',
    hint: 'The opening sits at six o’clock. Through all cuts the selected dial and leaves the case floor visible.',
    success: 'The window reveals the case floor.',
  },
  {
    id: 'watch-rotor',
    title: 'Draw a balance wheel',
    action: 'Circle',
    instruction:
      'Draw a 7.8 mm circle at (0, −7.5) inside the window. Choose Extrude → New body and set Height to 0.4 mm.',
    hint: 'Sketch on the case floor. Look for a 0.3 mm gap around the rim of this decorative wheel.',
    success: 'A small wheel fits inside the opening.',
  },
  {
    id: 'watch-wheel-bore',
    title: 'Pierce the wheel',
    action: 'Circle',
    instruction: 'Center a 1.6 mm circle at (0, −5.1) on the wheel. Choose Extrude → Through all.',
    hint: 'Place the first dot 2.4 mm above the wheel center. The outer rim should stay intact.',
    success: 'One opening cuts through the wheel.',
  },
  {
    id: 'watch-wheel-pattern',
    title: 'Pattern six openings',
    action: 'Pattern or mirror',
    instruction:
      'In Properties, open Pattern or mirror → Circular. Set Count to 6, Center X to 0 and Center Y to −7.5 mm.',
    hint: 'Keep Sweep at 360° and Rotate copies on. Choose Create copies. The six holes sit 60° apart around the wheel.',
    success: 'Six openings surround the center of the wheel.',
  },
  {
    id: 'watch-jewel',
    title: 'Sketch a ruby bearing',
    action: 'Circle',
    instruction:
      'Draw a 1.6 mm circle at (0, −7.5) on the wheel. Choose Extrude → New body and set Height to 0.45 mm.',
    hint: 'Put the center on the wheel axis. The jewel should sit between the six holes.',
    success: 'The jewel marks the balance pivot.',
  },
  {
    id: 'watch-index',
    title: 'Sketch the twelve o’clock bar',
    action: 'Rectangle',
    instruction:
      'Draw from (−0.6, 16.1) to (0.6, 12.9) on the dial. Choose Extrude → New body and set Height to 0.3 mm.',
    hint: 'Tap the two opposite corners in order. The 1.2 × 3.2 mm bar leaves room for a minute dot above it.',
    success: 'One hour marker stands above the dial.',
  },
  {
    id: 'watch-hours',
    title: 'Mark all twelve hours',
    action: 'Pattern or mirror',
    instruction: 'Open Pattern or mirror → Circular. Set Count to 12, center (0, 0) and Sweep to 360°.',
    hint: 'Keep Rotate copies on so every bar points toward the shaft. Choose Create copies to space the bars 30° apart.',
    success: 'Twelve radial bars divide the dial into hours.',
  },
  {
    id: 'watch-minute-dot',
    title: 'Sketch one minute dot',
    action: 'Circle',
    instruction:
      'Center a 0.6 mm circle at (0, 16.9) on the dial. Choose Extrude → New body and set Height to 0.2 mm.',
    hint: 'The view zooms in for this tiny circle. Place it between the hour bar and the edge of the blue disc.',
    success: 'One raised dot starts the minute track.',
  },
  {
    id: 'watch-minute-ring',
    title: 'Divide the minute track',
    action: 'Pattern or mirror',
    instruction: 'Open Pattern or mirror → Circular. Set Count to 60, center (0, 0) and Sweep to 360°.',
    hint: 'Keep Rotate copies on and choose Create copies. The original counts as one dot. Every fifth dot lines up with an hour bar.',
    success: 'The minute dots are spaced 6° apart.',
  },
  {
    id: 'watch-hour-hand',
    title: 'Sketch the short hand',
    action: 'Rectangle',
    instruction:
      'Draw from (−0.9, 10) to (0.9, 0) on the dial. Choose Extrude → New body and set Height to 0.35 mm.',
    hint: 'Start with the hand pointing up. The lower edge of this 1.8 × 10 mm rectangle straddles the shaft.',
    success: 'The short hand points to twelve.',
  },
  {
    id: 'watch-hour-angle',
    title: 'Aim the hour hand',
    action: 'Move',
    instruction: 'Choose Move → By value. Enter X −4.1, Y −2.13 and Z 0 mm. Turn by 55° around Z.',
    hint: 'Select only the short hand and choose Move 1 body. The offsets keep its base on the shaft as it turns about its center.',
    success: 'The short hand points just past ten.',
  },
  {
    id: 'watch-minute-hand',
    title: 'Sketch the long hand',
    action: 'Rectangle',
    instruction:
      'Draw from (−0.5, 14) to (0.5, 0) above the short hand. Choose Extrude → New body and set Height to 0.3 mm.',
    hint: 'The top of the short hand sets the sketch level. The 1 × 14 mm minute hand clears the hour markers by 0.05 mm.',
    success: 'The long hand sits above the short hand.',
  },
  {
    id: 'watch-minute-angle',
    title: 'Set the minute hand',
    action: 'Move',
    instruction: 'Choose Move → By value. Enter X 6.06, Y −3.5 and Z 0 mm. Turn by −60° around Z.',
    hint: 'Select only the long hand and choose Move 1 body. A negative angle turns it clockwise to the ten-minute mark.',
    success: 'Your hands read 10:10.',
  },
  {
    id: 'watch-hub',
    title: 'Cap the central pivot',
    action: 'Circle',
    instruction:
      'Draw a 2.6 mm circle at (0, 0) on the long hand. Choose Extrude → New body and set Height to 0.45 mm.',
    hint: 'Start at the shaft and place the rim 1.3 mm away. The cap should cover the inner ends of both hands.',
    success: 'The pivot cap covers the ends of both hands.',
  },
  {
    id: 'watch-winder',
    title: 'Build a side crown',
    action: 'Circle',
    instruction: 'Draw a 5 mm circle at (0, 3) on YZ. Choose Extrude and set Height to 3.5 mm.',
    hint: 'In Properties → Position, set Base offset to 20.5 mm. The YZ sketch faces right, so this moves the crown along X.',
    success: 'The winding crown sits at three o’clock.',
  },
  {
    id: 'watch-lug',
    title: 'Sketch a strap lug',
    action: 'Rectangle',
    instruction: 'On XY, draw from (9, 25) to (12, 17). Choose Extrude and set Height to 4 mm.',
    hint: 'Open Properties → Position and set Base offset to 1 mm. Set Operation to Union and check that the target is the case.',
    success: 'The first lug extends past the top of the case.',
  },
  {
    id: 'watch-reflect',
    title: 'Mirror the lugs',
    action: 'Pattern or mirror',
    instruction:
      'Open Pattern or mirror → Mirror. Choose Vertical line, set the offset to 0 mm and choose Create copies.',
    hint: 'Repeat twice with Horizontal line and 0 mm offset. The guide selects the next lug each time. Choose Create copies for each one.',
    success: 'Four matching lugs frame two strap openings.',
  },
  {
    id: 'watch-strap',
    title: 'Sketch the strap',
    action: 'Rectangle',
    instruction: 'On XY, draw from (−9, 59) to (9, 21). Choose Extrude and set Height to 3 mm.',
    hint: 'In Properties → Position, set Base offset to 1.5 mm. Then set Corner radius to 1.5 mm. Check the 18 mm band fits between the lugs.',
    success: 'The band fits the upper pair of lugs.',
  },
  {
    id: 'watch-reflect-strap',
    title: 'Mirror the strap',
    action: 'Pattern or mirror',
    instruction: 'Open Pattern or mirror → Mirror. Choose Horizontal line and set the offset to 0 mm.',
    hint: 'Choose Create copies. An offset of 0 places the mirror line through the center of the watch.',
    success: 'A matching strap extends below the case.',
  },
  {
    id: 'watch-hole',
    title: 'Punch a sizing hole',
    action: 'Circle',
    instruction: 'Draw a 3 mm circle at (0, −40) on the lower strap. Choose Extrude → Through all.',
    hint: 'Keep the hole centered across the band. Through all keeps it open if you change the band thickness later.',
    success: 'The first hole goes through the lower band.',
  },
  {
    id: 'watch-hole-row',
    title: 'Space the sizing holes',
    action: 'Pattern or mirror',
    instruction:
      'Open Pattern or mirror → Linear. Set Count to 3, Spacing to 7 mm, Direction to −90° and Rows to 1.',
    hint: 'Choose Create copies. The holes should line up at Y = −40, −47 and −54 mm. Choose Finish, then Fit to screen to see your watch.',
    success: 'Your wristwatch is complete, from one circle to a fitted strap.',
  },
] as const

export type WatchStep = (typeof watchSteps)[number]['id']
const ids = new Set<string>(watchSteps.map((s) => s.id))
export function isWatchStep(task: string): task is WatchStep {
  return ids.has(task)
}
