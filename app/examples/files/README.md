# Designs to explore

Open PlaneToPart, tap the design name at the top, choose **Open file**, and pick a .planetopart project. Use the layers button on a phone to see Items and Properties. Each project opens as a new design. You can undo edits or reopen the original file to start over.

To make a PDF, choose **Export → Drawing sheet**. Add dimensions and enter a revision before saving. To generate drawings for examples 01–05 in this folder, run `node examples/sheets.mjs` from `app` after installing dependencies. The script replaces any PDFs with those example filenames.

## 01 · Overlap

The first operation keeps the intersection of an 80 mm square and a 94 mm disk. The next operation subtracts a rounded slot.

- Open the operation list below the three bodies. Change **Intersect** to **Union** to see both outlines contribute to the plate. Undo to compare.
- Toggle the eye beside **Subtract**. That releases the original slot as a separate body. Turn the operation back on to restore the opening.
- Select **Center slot** and increase its width to 60 mm. The slot in the plate updates.

## 02 · Angle bracket

A foot, an upright and two braces form one part. The collar and the bores are features of the combined result.

- In Items, choose **Shaft opening** and then **Edit hole**. Change the 36 mm counterbore to 38 mm and set a 4 mm recess. Choose **Preview**, orbit to inspect the shoulder, then **Update hole**.
- Choose **Left countersink** and try a different included angle. The opposite hole keeps its own dimensions.
- Choose **Measure → Section** and slide the plane across the bracket. Close Section to see the whole part again.

## 03 · Enclosure

The shell has a 3 mm floor and walls, four standoffs, blind holes, a connector opening and two banks of vents.

- Choose **Open tray** in Items and set **Wall** to 4 mm. The standoffs follow the inside floor.
- Choose **Connector opening** and edit its width. Its fixed depth cuts only through the front.
- To add another opening, use **Select**, tap a flat wall and choose the circle icon. Draw the circle. Type **-6** for a 6 mm deep cut. Through all would reach the opposite wall as well.

## 04 and 05 · Seat a pin in an angled guide

Open **Angled guide** (04). Use the view cube to face **Top**, then fit the design. The gold pin is on the right.

1. Choose **Align faces** in the project menu or press **Q** in Select. Pick the top rim of the narrow gold shaft (Ø8), then the bore in the raised boss (Ø8.2). Check the diameters on the two reference buttons.
2. Keep **Centers** and **Face to face**. Enter **−36 mm** for Gap and **30°** for Twist. Switch between Original and Preview. Tap the Home icon to see the placement in 3D, then choose **Align**.
3. Run **Check interference** from the project menu. The collar should touch the boss without any overlap. Compare with **Seated pin** (05).

To practice checking clearance, start with the separate parts again. At −35.75 mm, the collar sits 0.25 mm above the boss and the smallest clearance is the 0.1 mm radial gap. At −36.5 mm the collar enters the guide by 0.5 mm, giving about 50.564 mm³ of overlap. Undo the alignment to restore the parts.

## 10 · V8 engine (Hard)

On Home, choose **V8 engine** or open `10-V8.planetopart`. This editable display model has 264 features. The pistons and crankshaft are fixed in place so you can inspect the assembly.

1. Choose **Measure → Section** and slide the plane through the two cylinder banks. Follow a piston down its connecting rod to the crankshaft. Close Section to restore the full view.
2. Open **Variables** in the project menu. Change **Bore** from 34 mm to 35 mm and choose **Apply changes**. All eight cylinder bores widen together. Each piston stays 0.6 mm smaller in diameter than its bore.
3. In **Variables**, change **FinHeight** from 2.5 mm to 4 mm and apply the change. Orbit the engine to see the five raised fins on each red cam cover. Use **Undo** to compare.

These examples demonstrate editing. They have no load rating, hardware specification or manufacturing tolerance. Check all dimensions and clearances before making a part.

## 11 · Mechanical wristwatch (Medium)

Choose **Mechanical wristwatch** on Home to see the finished dial, or select it in **Guided builds** for the 12-step lesson. Choose **Fit** to see the strap sections. The angle bracket is still available under **View all**.

1. Zoom in at six o’clock. The cut in the blue dial reveals a 20-tooth wheel, a 12-tooth pinion and a balance with a spiral spring.
2. In **Variables**, change **IndexWidth** from 1.05 mm to 1.25 mm. Each pale inlay stays 0.48 mm narrower than its gold marker. Look at twelve to see the paired indices.
3. Change **Window** from 10.6 mm to 10 mm. The opening and both trim rings follow it. Use **Undo** to compare.

The watch is a static design study with abbreviated strap sections and a partial movement. Its hands are set to 10:08:42. To regenerate the model from the app folder, run `node examples/watch.mjs`. Add a mesh directory and a STEP filename as arguments to export those formats too.
