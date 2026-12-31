# Fit a mounting plate

The starting plate is about 75 × 30 × 4 mm. Its two holes are 50 mm apart. Move them 5 mm farther apart and give each one a diameter of 6.35 mm.

| Start with | What to do |
| --- | --- |
| No file | Open **Learn → Skill practice → Fit a mounting plate**. |
| [Editable project](../app/examples/artwork/Mounting%20plate.planetopart) | Choose **Open file**, select the plate and open **Hole spacing**. |
| [STL](../app/examples/artwork/Mounting%20plate.stl) | Open it and choose **Edit STL plate**. Review the copy before changing the spacing. |
| [Picture](../app/examples/artwork/Mounting%20plate.png) | Use **Open file** and the picture instructions below. |
| [Completed project](../app/examples/artwork/Mounting%20plate%2055%20mm.planetopart) | Open the result for comparison or continue editing it. |

## Move two holes

1. Open **Hole spacing** in Properties or Find tools. If there are more than two holes, use the selectors for A and B or choose another circle in the preview.
2. Enter `50 + 5` in Center spacing. Enter `1/4 in` in Both diameters. Leave that box blank when you want to keep the existing diameters.
3. Keep **Midpoint** selected to move each center 2.5 mm. Use **Hole A** or **Hole B** to leave one center in place instead.
4. Choose **Apply spacing**. In the lesson, a check mark unlocks **Finish**. Undo returns the sketch and solid to their previous dimensions in one step.

![The guided spacing adjustment](images/plate-guide.png)

This tool works on individual circular through holes on the same workplane. For repeated instances use **Pattern & mirror**. Clearance checks cover the outline and supported coplanar openings. Check the actual solid when it has additional machining, recesses or features on other faces. A locked sketch or a dimension driven by a variable may need to be changed at its source.

## Start with an STL

Choose **Open file** under the project name, select the imported plate and use **Edit STL plate**. Confirm the thickness and blue circles. Choose **Create editable copy**. Only the selected body is copied. The imported model remains in My designs. Back up important files outside browser storage.

![The plate copy preview](images/plate-recover.png)

The tool checks the mesh for a closed, constant-thickness extrusion with two planar ends, straight walls, and at least one round through hole. It rejects additional levels such as pockets and chamfers, tapered sides, disconnected material and modified imports. The input limit is 20,000 triangles, 100 openings and 512 recovered sketch segments. A round opening needs at least 24 well-distributed vertices fitting the same circle. Some valid plates with extra vertices partway up the walls will be rejected. Flat edges can remain faceted. Compare any critical dimension with the original.

## Trace a picture

Use **Open file** to create a new project. For a picture in the current design, choose **Trace picture**. Select a flat face first to raise or engrave a mark. PNG, JPEG, WebP and GIF are supported. A high-contrast, straight-on view works best.

1. Choose **Set scale**, tap the two hole centers with Snap enabled and enter `50` for Known distance. Choose **Apply scale**. A ruler across one edge cannot correct a tilted camera.
2. Compare the trace to the original with **Overlay**. Check the estimated size. The traced width should be close to 75 mm and height close to 30 mm. Browser image decoding can shift the result slightly.
3. Choose **Extrude fills**, remove the background and select just the blue material. Choose Fine detail, set thickness to 4 mm and choose **Import solids**. For a 2D path, choose **Sketch** instead.
4. Check the hole spacing and diameters. The outline is an estimate. Enter the dimensions that matter for your part before printing.

![Scale using the two hole centers](images/plate-scale.png)
![Extrude only the blue material](images/plate-extrude.png)

Tracing runs on the device. The saved design stores editable sketch geometry. Keep the original picture if you plan to trace it again. Export a PlaneToPart project to keep your edits, STL or 3MF for a slicer and STEP for exchange with another CAD system.
