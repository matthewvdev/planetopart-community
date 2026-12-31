POCKET CAMERA  /  PlaneToPart
A ten-minute exercise in linked dimensions

An agent can give you a first draft. Your project keeps the parts, the
operations that made them and the dimensions you can change after the
conversation ends. This exercise starts with a custom model made through
the PlaneToPart MCP connection. You can finish it without using AI.

1. In PlaneToPart, choose Open file and choose Camera-32.planetopart.
   Save a separate copy before editing. Select the faceplate and find
   Faceplate opening. Which other openings need to share that size?

2. A barrel with a 36 mm outside diameter will replace the 32 mm part.
   Keep 0.2 mm clearance on each side. Predict the opening diameter.

3. Open Variables. Edit Barrel to 36 mm and apply. Leave Opening linked.
   The five openings should now measure 36.4 mm. Compare the housing,
   faceplate, orange trim ring, focus ring and brushed front ring.
   The grip and the shutter button stay the same size.

4. Select Variables, then Compare values. Try 28, 32 and 40 mm, one per
   line. Choose Check a fit, select Main housing and Lens barrel, enter
   a 0.2 mm minimum gap and measure every option. A nominal clearance
   says nothing about manufacturing tolerances or retention.

5. Save a .planetopart file and reopen it without your agent. For a second
   change, resize the grip or recolor it without resizing the lens.

Files in this folder

Camera-32.planetopart and Camera-40.planetopart keep all 24 bodies,
their feature history and the linked dimensions. Open the matching
.draft.json recipes from Home to explore How it’s built.

Clearances.csv contains twenty measurements for five parts at four sizes.
Size-study.csv compares the housing and barrel across those variants.
Measurements are in millimeters. Volume estimates are in cubic millimeters.

Optional exports

Choose Export in PlaneToPart to generate STEP solids or a GLB scene
with separate named meshes. For an exploded view in Blender, open the
original 32 mm design, keep all 24 bodies visible and export the full GLB
as Camera-32.glb in this folder. With Blender on your path, run this
command from the same folder.

    blender --background --python studio.py -- 32 save

The script writes proof/Camera-32.blend. Compare frames 1 and 100.
To repeat with the 40 mm design, export Camera-40.glb and use 40 in
the command. The script expects the original body names and dimensions.

The two supplied models use 32 mm and 40 mm lens barrels. Both have the same
outer envelope. The chamber, windows and lens are simplified forms for
studying shape, spacing and exchange. This is a visual design exercise.
There are no optical prescriptions, electronics or production drawings.
