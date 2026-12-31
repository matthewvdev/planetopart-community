import { buildTitles, type BuildStep } from './guidedBuilds.ts'

export function buildLesson(task: BuildStep) {
  const say = (instruction: string, hint: string, success: string) => ({
    title: buildTitles[task],
    instruction,
    hint,
    success,
  })
  switch (task) {
    case 'tag-start':
      return say(
        'Raise the 60 × 26 mm outline by 4 mm to make a solid tag.',
        'Choose Extrude in the toolkit and set Height to 4 mm. A positive height adds material above the sketch.',
        'The tag is 4 mm thick.',
      )
    case 'tag-corners':
      return say(
        'Give all four corners a 9 mm radius.',
        'In Properties, enter 9 for Corner radius. This changes the shape of the outline at every height. A rim finish only affects the top or bottom edge.',
        'All four corners have a 9 mm radius.',
      )
    case 'tag-hole':
      return say(
        'Cut a 6 mm hole through the tag, 9 mm from its left end.',
        'In Hole, keep Simple, Diameter 6 and Through. Choose At face center. The left end is at −30, so set Center X to −21 and leave Center Y at 0. Choose Cut hole.',
        'The ring hole goes all the way through.',
      )
    case 'tag-bevel':
      return say(
        'Cut a 1 mm chamfer around the top of the tag.',
        'Chamfer trims a sharp edge at an angle. Choose Top and set the distance to 1 mm. This leaves the back flat and the ring hole straight.',
        'Your key tag has a beveled rim.',
      )
    case 'tray-start':
      return say(
        'Raise the 100 × 64 mm outline to 20 mm.',
        'Start with the full outside size. Choose Extrude and enter 20 mm. The next cuts will leave the walls and the floor in this block.',
        'The block is 20 mm high.',
      )
    case 'tray-corners':
      return say(
        'Round the four outside corners to an 8 mm radius.',
        'Set Corner radius to 8 in Properties. With a 4 mm wall, the matching radius inside each outer corner will be 4 mm.',
        'The outside corners are rounded.',
      )
    case 'tray-left':
      return say(
        'Cut a 44 × 56 mm pocket on the left. Stop 3 mm above the bottom.',
        'Subtract the 3 mm floor from the 20 mm block to get the cutting depth. On the top face, center a rectangle at X −24, Y 0. Use 4 mm corners and a blind cut 17 mm deep.',
        'The first pocket leaves a 3 mm floor.',
      )
    case 'tray-right':
      return say(
        'Copy the pocket 48 mm to the right to leave a 4 mm divider.',
        'The left pocket is centered at X −24. Choose Duplicate. In Position, set Horizontal to 24 and keep Vertical at 0. The centers are 48 mm apart and each pocket is 44 mm wide.',
        'Two equal pockets share a 4 mm divider.',
      )
    case 'spacer-start':
      return say(
        'Raise the 44 mm circle to make a 5 mm thick flange.',
        'The flange is the wide foot of the spacer. Choose Extrude and enter 5 mm. Its center is at X 0, Y 0.',
        'The flange is 5 mm thick.',
      )
    case 'spacer-shoulder':
      return say(
        'Join a 26 mm cylinder to the top. Raise it by 13 mm.',
        'Draw a centered circle on the flange’s top face. Set diameter to 26 and extrude with Union by 13 mm. The two sections should form one solid, 18 mm tall.',
        'The shoulder and flange form one solid.',
      )
    case 'spacer-bore':
      return say(
        'Drill a 12 mm hole through the center of both sections.',
        'Choose Hole on the shoulder. Use X 0 and Y 0, set diameter to 12 and choose Through. The hole will stay open if you make the shoulder taller later.',
        'Both sections share a 12 mm bore.',
      )
    case 'spacer-bevel':
      return say(
        'Chamfer the outer edge of the shoulder by 1 mm.',
        'Pick the shoulder in Items and choose Chamfer. Apply 1 mm to Top. The angled outside rim helps the shoulder slide into a matching opening.',
        'The shoulder has a 1 mm lead-in.',
      )
    case 'gears-start':
      return say(
        'Resize the driver from 16 to 20 teeth. Keep module at 1.5 mm.',
        'Open Gear settings, set Driver teeth to 20 and choose Update gears. Module sets tooth size. With 20 teeth and module 1.5, the pitch diameter is 30 mm.',
        'The 20-tooth driver has a 30 mm pitch diameter.',
      )
    case 'gears-driver':
      return say(
        'Give the driver a 5 mm bore for its shaft.',
        'Open Gear settings and set Driver bore to 5. Choose Update gears. The bore removes the center without changing the tooth spacing.',
        'The input bore is 5 mm across.',
      )
    case 'gears-pair':
      return say(
        'Mesh a 40-tooth gear with the 20-tooth driver.',
        'In Gear settings choose Gear pair, select 2∶1 and choose Update gears. The pitch radii are 15 and 30 mm, so the shaft centers must be 45 mm apart.',
        'Two driver turns give one output turn in the opposite direction.',
      )
    case 'gears-driven':
      return say(
        'Set the larger gear’s shaft hole to 8 mm.',
        'In Gear settings, set Driven bore to 8 and choose Update gears. Motion lets you preview how the teeth mesh.',
        'The gear pair has 5 mm and 8 mm bores.',
      )
  }
}
