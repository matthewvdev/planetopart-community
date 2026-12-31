# Make a part from a drawing

## Flange and washer

1. Open the project menu beside the PlaneToPart logo. Choose **Open file** and pick **Drive flange.svg**.
2. Choose **Extrude fills**. Leave the drawing at 96 × 54 mm and set the thickness to **3 mm**.
3. Turn off the white swatch. You should see the grid through five holes in the blue flange and one in the orange washer.
4. Choose **Import solids**. In Items, change the washer thickness or edit the linked sketch. Export the project to keep these edits. Export STEP to use the solids in a different CAD tool.

The exact volume of the two solids together is 3 × (3240 + 53π) mm³. Curved edges in the screen preview are tessellated, so their measured volume can vary slightly.

## Engrave an arrow on the bearing

1. Choose **Example projects → Bearing mount**. Tap the flat ring around the center bore once.
2. In the project menu choose **Insert into design** and pick **Direction marker.svg**.
3. Choose **Engrave**. Set the X offset to 0 mm and the Y offset to 20 mm. The arrow should sit between the inside and outside circles. Set the cut depth to 0.8 mm.
4. Choose **Engrave artwork**. Orbit to inspect the small recess. Undo once to return to the original bearing.

The preview faces outward so the arrow reads the same way on a front, rear or underside face. You can also drag the arrow on the preview, rotate it by typing an angle, or choose **Raise** to add material.
