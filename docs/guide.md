# PlaneToPart

The editor links in this guide open your local server. With Node.js 24 or newer, run these commands from the repository root.

```sh
cd app
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Keep the terminal open and use a browser with WebGL 2. For an offline copy, run `npm run standalone` from `app` and open `app/standalone/index.html`. In that copy, use the menus described below.

[Open the editor](http://127.0.0.1:5173/) · [Start a blank sketch](http://127.0.0.1:5173/?new=1) · [Connect an agent](agent-drafts.md)

## Choose a starting point

- **Make a model** opens a blank sketch.
- **Guided builds** offers seven projects. Try the key tag for rounding, drilling and beveling. Make a parts tray to practice pockets, a flanged spacer to join cylinders and drill a bore, or a spur gear pair to fit two moving parts together. Build the desktop controller in 22 steps, the mechanical wristwatch in 27 or the V8 in 18.
- **Skill practice** opens 15 individual exercises. Each uses a separate editable model.
- **Start with AI** opens [agent setup](agent-drafts.md). Choose **Try without an agent** to work without an agent or **Paste a draft** to review an existing link.
- **Sculpt by hand** opens the surface editor. You can practice with a starting form before making your first part.

Select the PlaneToPart logo or **Home** in the project menu to see recent work and progress. **My designs** opens your library. In **Learn**, turn on **Unfinished only** to see what remains.

Follow the gold arrow to a tool, a point on the model or a field in Properties. Open **Step hint** for measurements or an explanation. You can hide the arrows there and keep the written directions.

For example, open the [key tag](http://127.0.0.1:5173/?tutorial=tag). Select **Extrude** and enter **4 mm**. To round the corners, select the tag, open **Items and properties** on a phone and set **Corner radius** to **9 mm** in Properties. This rounds the entire outline. Later, use **Chamfer** in the toolkit to bevel only the top rim.

After each check passes, choose **Next** or **Finish**. You earn a check mark for a build once you have completed all its steps. A skipped step stays open even if you finish the final step. Choose the first missing step to fill in a gap. Starting over or deleting a design keeps your check marks.

Check marks stay in the current browser profile or app. Clearing site data removes them. A storage warning means your latest checkpoint may last only in this tab. Export the project and your progress CSV before closing a shared browser. Project exports contain the design only. Earlier versions saved your place but did not track completed steps.

## Learn with a class or a teammate

Use **Learn** to search for a tool, step or technique. Start a chapter, resume a saved build or retry a step in a fresh copy. Before making an edit, predict what should change. **Step hint** includes the goal, a question and an explanation for that specific operation. **Progress CSV** lists the status of the 83 build steps and 15 exercises on this device. Learners choose when to share the file.

Choose **Learn → Workshops** for one of five changes. Resize a dial and its matching bores, rework a bolt pattern, resize a tray and cups, edit a lamp loft or sculpt a grip around existing controls. Check your result in the model. A green result means the workshop goal was reached. Undo and redo to see the check follow the geometry. Choose **Review** to explain your decision. The design stays editable after ending a workshop. The workshop check lasts for the current session.

To generate the printable guides and workshop files, run `npm run build` in `app`. The workbook starts at `app/dist/guides/index.html`. For working links to the editor, run `npm run preview` from `app` and open the address printed in the terminal, then choose **Learn → Print guides**.

Extract `app/dist/guides/PlaneToPart-workshops.zip` and open **Start here.html**. It includes five starting projects, three demo models, model recipes, exchange files and a sample peer review. Try the native project files first to keep their feature histories. In **Scenes → Exercises.html**, recover a plate from a mesh, change the sculpt layers of a speaker and compare shaft clearances.

For a class assignment, have each learner export a **Progress CSV**. Ask them to explain an edit or repeat it in a fresh copy to check their understanding. Use separate browser profiles on a shared workstation and remove exported files when finished.

## Review a design

Open **Project menu → Design review**. Choose an angle for the illustration and check which bodies are visible. Hiding or isolating bodies changes the reported set. A section shows a slice on the canvas, while the parts list measures whole bodies. The table uses world coordinates and approximate mesh measurements.

Compare with the opened draft, the state before the last edit or an **Earlier file**. The first two depend on the current session. Keep dated project files to compare across sessions. Bodies match by internal ID. Renaming, replacing, hiding or combining a body can affect comparisons. A change in surface detail may leave all measured values the same.

Write down one change and one question. Choose **Save review ZIP**. A reviewer can open `review.html` without the app and use `parts.csv` in a spreadsheet. Include formulas or the project file only when appropriate. The full project can contain hidden bodies, imported geometry, sketches and notes. Inspect the contents before sharing.

## Read the construction steps

Open a sample or agent draft and choose **How it’s built**. Step through the actual geometry and compare **Before** and **After**. New faces on a cut or join appear in blue. Select a related feature to see where the same formula is used. **Edit in full copy** selects that feature in an independent project with every later step intact.

## Compare values without changing the original

1. Open a design with variables, such as **Start with AI → Try without an agent → Open editable copy**. Choose **Variables → Compare values**. Apply or cancel any pending formula edits first. Exit isolation so that the whole visible assembly is represented.
2. Choose **Shaft**. Before you run the comparison, predict the bore diameters for 24, 36 and 42 mm. Put one value or expression on each line, up to six, and choose **Compare options**.
3. Use **Track** to compare Bore, another dependent variable, volume or overall size. Each alternative rebuilds independently with the current feature history. Invalid options show a reason. The bar lengths refer to the tracked values.
4. Choose an option to rotate or explode the assembly. Toggle **Original** and the option at the same scale. Expand a body name to read which dimensions changed. With the dial's 0.25 mm gap the three bore diameters are 24.5, 36.5 and 42.5 mm.
5. **Save CSV** records the original and successfully rebuilt alternatives, including the input variable, related values, volume, size and body counts. **Save project copy** saves a separate editable project with all the original data, including hidden items. **Apply option** replaces the selected variable's formula in one undoable edit.

The study works locally. When applying an option would remove a formula input, a note identifies the affected variables. A formula can be replaced with a number, which removes its dependence on other variables. Check links and interference when assessing fit. Valid alternatives may still contain overlaps or miss a design requirement.

### Check a fit across sizes

For a 30 mm shaft and a 30.5 mm bore, the two diameters differ by 0.5 mm. A centered shaft has half that amount on either side. See what happens when the two parts actually meet.

1. In a copy of the indexing dial, open **Variables → Compare values**. Select **Bore**. Try 29.8, 30, 30.2, 30.5 and 31 on separate lines. Select **Compare options**.
2. Open **Check a fit**. Choose **Mounting plate** and **Dial shaft**. Set the minimum gap to 0.25 mm for this exercise. **Measure every option** checks the two finished solids on the original and each rebuilt alternative. You can cancel without changing your project.
3. Choose a row to isolate the pair. A 29.8 mm bore intersects the shaft. The red volume shows where both parts would occupy the same space. A 30 mm hole just touches. A 30.2 mm hole has a 0.1 mm gap, below target. With a 30.5 mm hole, the gap reaches 0.25 mm. **Show assembly** brings back the other parts. Measurements always use the assembled positions.
4. **Save CSV** includes both body names, your target, each result, the closest gap in mm or common volume in mm³. Change either part or the target to clear the old measurements. Changing the variable or its input values resets the entire comparison.
5. Leave the options unapplied. Choose **Shaft** and compare 24, 36 and 42. Measure again. The bore updates each time, keeping 0.25 mm on each side. Applying a fixed value to **Bore** would replace its formula. Adjusting the shaft or gap keeps the relationship.

This optional check appears for projects with two or more supported visible solids. It measures the smallest distance anywhere on the pair. A flange touching a shoulder can give a zero gap even if a shaft clears a bore. Contact is reported separately. A trace overlap is a very thin intersection. **Not resolved** means the pair needs further inspection. Use **Check interference** for the rest of the assembly. Mesh sculpts have a separate preview. Manufacturing tolerances, materials and operating loads need their own assessment.

## Shape a surface

1. Choose **Sculpt by hand** for a new project. When editing, select a body and choose **Sculpt** to edit an existing sculpt or make a copy of a CAD solid. A copy sits alongside the source, preserving its original features.
2. Drag on the shape to brush. Drag the background to rotate. Use **Orbit** if the model fills the view. A pressure-sensitive pen changes brush strength. Shift temporarily smooths and Ctrl or Command temporarily carves.
3. **Raise** builds a ridge, **Carve** makes a recess and **Smooth** softens the transition. Use **Grab** to pull the silhouette, **Flatten** for a landing and **Pinch** for a tighter crease. Start with a broad radius and low strength.
4. Mirror a stroke across one axis. Paint a violet mask to protect a region, or choose **Protect base** to preserve the lowest 8% during brush strokes. **Erase mask**, **Invert** and **Clear mask** change the protected area. Masks last until you leave Sculpt. Resizing affects the whole body.
5. On a sculpt or a copy with round or rectangular cuts, open **Protect areas**. Pick a cut or use all supported cuts. Set a margin in millimeters and choose **Protect openings**. The mask follows the original pockets and hole patterns, including the wider heads of recessed holes. Inspect the violet area and erase or undo to adjust it. The first ring of neighboring vertices is included, so the effective margin depends on the mesh. After resizing, clear and reapply the mask against the original cut locations.
6. **Show other bodies** displays nearby parts as translucent references when editing a sculpt in an assembly. Fine details may need **Refine surface**. Refinement starts a new brush history, so save important versions first.
7. Open **Layers**. Brush changes go on the selected layer. The first hand stroke on an agent’s form starts a fresh layer. Try **Add layer**, name it **Thumb rest**, then shape the grip. Lower **Layer** to 60% and toggle the eye. A hidden or zero-strength layer stops brush edits. You can keep eight layers per body. **Bake visible** makes the current shape the base and clears the stack, including hidden layers. Undo it before leaving Sculpt or refining the surface.
8. While editing an existing sculpt, choose **Check fit**. Inspect the full assembly with its cuts. Compare **Before sculpt** and **With edits**. Choose a pocket to highlight its faces in blue. A red region shows a possible overlap with another visible part. This screen checks the edited body against visible neighbors using mesh geometry. A surface may touch another with no overlap. Verify clearances separately. Choose **Back to sculpt** to keep working.
9. Apply the change, inspect the pockets and check nearby parts. Save a `.planetopart` file to keep sculpting. Use 3MF for separate colored mesh objects or STL for triangles. Sculpted meshes do not have analytic STEP surfaces.

## Exchange a scene with a 3D artist

Keep a `.planetopart` copy. It preserves formulas, sketches, body relationships, cuts and sculpt layers. Choose a second file for the person who will edit it.

| Goal | What to send | What the recipient can change |
| --- | --- | --- |
| Arrange, light or present the assembly | **Export → GLB scene** | Move each named object independently. This includes visible results with cuts and one base color per object. Use the export selector to send just one part. |
| Adjust a grip or compare two surface treatments | **Sculpt → Layers → Save sculpt GLB** | Adjust each layer as a shape key on a single mesh. This file includes **hidden layers** and the surface **before CAD cuts**. Check what you are sharing. |
| Change a tolerance or move a pocket later | **PlaneToPart project** | Edit features and dimensions in the complete design, including hidden parts. |

### Bring an edited part back

1. Choose **Open file** for an independent project or **Project menu → Insert into design** to add objects to the current project. Select one `.glb` file.
2. Choose **Explode** to identify the objects. Select just the bodies you need. Check the longest side in millimeters. **Center on grid** places the bottom of the selection on the grid while keeping the parts together. The exploded view is only a preview.
3. Keep supported layers for further sculpting, or turn them off to keep the visible surface. Choose **Open editable copy** or insert the selected bodies. In a mixed project, check that you have not left two copies of the same part in the same place.
4. Select the object and choose **Sculpt** to change the surface. To reconstruct a flat, straight-sided plate with round through holes, open that object alone. In **Properties**, choose **Edit GLB plate**, check the detected dimensions and create a separate editable copy. Mesh measurements are approximate. Check each hole and the outer profile against the intended design before exporting STEP.

PlaneToPart uses [binary glTF 2.0](https://registry.khronos.org/glTF/specs/2.0/glTF-2.0.html) in meters, with Y up. The editor converts the measurements to millimeters. In [Blender’s glTF importer and exporter](https://docs.blender.org/manual/en/5.1/addons/import_export/scene_gltf2.html), choose GLB and keep compression off. Select the shell and open **Object Data Properties → Shape Keys**. Change **Carve** from 1 to 0.35 and export again with shape keys enabled. Preserve the original vertex order and topology for the layers. If using [Nomad Sculpt’s glTF exchange](https://nomadsculpt.com/manual/files), start with the assembly file, check the scale and verify one object before moving a whole project. Layer behavior can vary between apps.

Use a self-contained GLB with closed, uncompressed triangle meshes. Keep each file within 16 MB, 150,000 triangles and 500 objects. Sculpting supports bodies up to 60,000 triangles. Editable layers require matching vertices and at most eight compatible shape keys with weights from zero to one. Incompatible keys may be baked into the visible shape. Textures, vertex paint, rigs, animation tracks and procedural features do not transfer into the editor. Export a static copy of posed or rigged objects. Always keep the source files.

## Example projects

Home has three models. Choose **Demo** below a model to use the actual controls on a copy. The controller uses **Extrude** to raise the volume dial from 10 to 12 mm. The watch uses **Variables** to change IndexWidth to 1.35 mm, updating 13 markers and their 13 inserts. The engine uses **Measure → Section view** with the XZ plane at Y = −69 mm to look through a piston. Choose **Done** to keep editing or **Tutorial** to start the guided build in a separate design. **Resume** returns to your saved checkpoint. Your edited example stays in **My designs**.

The [mechanical wristwatch](../app/examples/files/11-Watch.planetopart) opens with the dial in view from Home. Choose **Fit** to see the strap sections. From the project menu open **Variables** and try setting **IndexWidth** to 1.25 mm. Changing **Window** from 10.6 to 10 mm will narrow the opening at six o’clock. The gold trim resizes with the opening.

For the [hands-on watch tutorial](http://127.0.0.1:5173/?tutorial=watch), choose **Tutorial** below the watch on Home. Choose **Circle** in the toolkit. Draw from the center to the second dot for a 42 mm circle. Select **Extrude** and enter 6 mm. Choose **Chamfer**, keep **Top** selected and enter 0.8 mm. Follow the gold arrow to the next tool or field. On a phone, use **Items and properties** to reach the color swatches, patterns and position fields. Draw a second circle and cut a 2 mm seat. Sketch the recessed dial, cut a window and build a perforated wheel. Repeat one marker around the dial and rotate two hands around their shaft. Mirror the lugs and strap, then pattern the sizing holes. After a web build, the illustrated guide in `app/dist/guides/watch/` shows the result at the end of each chapter.

Open the [V8 engine tutorial](http://127.0.0.1:5173/?tutorial=v8). Start with the 9 mm circle, choose **Extrude** and enter **18 mm**. Choose **Chamfer**, set **Finish edges** to **Both** and enter **0.4 mm**. Each chapter gives you an unfinished feature in the assembly. Use Properties and the toolkit to finish the part. For linked dimensions, open **Variables**, enter the requested value and choose **Apply changes**. The guide checks the result before awarding credit. **Step hint** explains the dimensions. Opening a finished example leaves progress unchanged.

The [V8 project](../app/examples/files/10-V8.planetopart) is an editable display model. Open **Measure → Section** for a view inside. Try changing the **Bore** variable from 34 to 35 mm. All eight piston diameters and cylinder bores follow that one edit. See the [example notes](../app/examples/files/README.md) for more details.

Try the [bearing mount with a 20 mm collar](http://127.0.0.1:5173/?example=bearing&height=20). Select the raised collar and change its height in **Properties**. The editor clears the example URL when the copy opens so a refresh keeps your edits. Select a recent design on **Home** to resume it.

Web projects are stored on the device under the address you use. Other browsers, downloaded copies, desktop apps and mobile installs each have separate libraries. To move a project, choose **Export → PlaneToPart project** and **Open file** on the other device. Keep a copy outside the browser before clearing site data.

Use `.planetopart` for editable projects. To open an older PlaneToPart project, drag its JSON file onto the canvas. If your file picker hides it, make a copy, change the copy’s extension to `.planetopart` and choose **Open file**. Renaming an unrelated CAD file cannot convert its contents.

**Start with an example.** Tap the project name beside the logo, choose **Example projects**, then **Overlap study**. In Items, switch Intersect to Union beneath the three bodies. Toggle Subtract to see how the slot works. Open **Angle bracket** to explore countersinks. Try **Angled guide** to align a pin with a tilted bore. Compare with **Seated pin**. Each example opens as an independent copy.

The [example projects](../app/examples/files) include five introductory designs, a finished desktop controller, a mechanical wristwatch and a V8 engine. Use **Export → Drawing sheet** to make a PDF of a design. Two more exercises use [SVG artwork](../app/examples/artwork). Choose **Open file** from the project menu to open a separate copy.

**Bearing mount update.** Raise the base or the collar to any height within the editor’s range. The center bore and four mounting holes use **Through all**. The four larger recesses stay 5 mm deep. The editor recognizes and repairs the original finite cuts in saved demos that retain the standard settings. Custom holes keep their depth. To make one pass through the whole part, select its item and check **Through all** in Properties.

**Try an SVG project.** [Flange and washer](http://127.0.0.1:5173/?example=flange) opens two colored solids. [Indexed bearing](http://127.0.0.1:5173/?example=indexed) shows an arrow engraved in the collar. Both projects are also in **Example projects**.

## Build a desktop controller

[Watch the triangle lesson](../app/src/triangle.mp4) · [Start the guided build](http://127.0.0.1:5173/?tutorial=controller) · [Jump to the triangle](http://127.0.0.1:5173/?tutorial=triangle) · [Inspect the finished model](http://127.0.0.1:5173/?tutorial=finished)

Use **Learn** in the toolbar or open the project menu and choose **Learn PlaneToPart**. The guided build has 22 steps. Draw the case, make the triangular play button and volume dial, hollow the case, place mirrored mounting holes, pattern the dial grips, make a slider and three lights, then sweep the cable around a bend. Finish with a measurement, a section, a drawing and an editable export.

When a step turns green, choose **Next**. The lightbulb shows the exact settings. The counter opens the list of steps. Starting a step from that list creates a fresh design with the earlier parts in place. **Pause tutorial** keeps your work in My designs. Open **Learn** and choose **Guided builds** or **Skill practice** to resume your most recent design on that tab. Taking a break to try a technique keeps your controller’s place. You can also reopen an earlier lesson from **My designs**. The small arrow folds the instructions when you need more canvas.

The **Resume** button shows the saved design name. After you finish an exercise, **Resume earlier copy** opens a different, unfinished project. **Keep editing** returns to the one you just finished.

### Turn a triangle into a solid

Open **Learn → Guided builds → Controller chapters, video and finished model → Watch the triangle lesson** for a 70-second demonstration. Tap a time to jump to the gesture you want. At **0:15** the outline closes, **0:22** repairs an open chain, **0:28** starts a pull, **0:42** cuts a pocket and **0:52** makes a separate play key. The written steps work even if the video is unavailable.

1. Open the [triangle exercise](http://127.0.0.1:5173/?tutorial=triangle). It starts with a 28 mm housing and a 2 mm chamfer. In **Select**, tap the flat top once and choose **Path on face**.
2. In **Line**, tap corners **1 → 2 → 3 → 1**. You can also tap **Close** after the third point. Three taps draw only two lines. **End** leaves the chain open. If you already chose it, tap **Close loop** to connect the remaining ends.
3. Look for the blue fill. Tap **inside** the triangle, away from its edges. You can also choose **Pull profile** or tap **Done** and pick the shaded area in **Select**. A dashed construction line cannot close a profile.
4. With **Union**, pull the blue arrow outward or tap the number and enter **6**. The triangle and the case are now one solid. Choose **Undo** once to get the shaded sketch back.
5. Tap inside again. Push inward or enter **−3** for a pocket. On a phone, choose **Subtract** and enter **3**. Undo the pocket, pick the profile again, choose **New body** and enter **6**. Now the play button is a separate part.

To repair an earlier outline, open its path in **Items**. Check the number of open ends in the sketch panel. Connect gaps with **Line**, and keep all three sides in one path on the same face. Use **Areas** if several outlines overlap. To practice with overlapping solids, open [Combine overlapping solids](http://127.0.0.1:5173/?tutorial=combine) and compare **Union**, **Intersect** and **Subtract**.

Choose **Skill practice** in [Learn](http://127.0.0.1:5173/?tutorial=learn) for 15 exercises covering edge drags, dimensions, tilted planes, offsets, booleans, loft, revolve, alignment, fit, SVG engraving, splitting, linked variables, editable text, ring-shaped pockets and mounting plate fit.

Use [Fit a mounting plate](picture-to-part.md) to change the distance between two holes, trace the sample picture to scale or make an editable copy of a simple STL.

In **Engrave editable text**, select the top face and choose **Path on face → Text**. Place the label at the dot and replace Text with P8. Choose **Extrude or engrave this text**. Choose **Subtract**, enter **1 mm** for the height and choose **Extrude**. If you left the sketch before replacing the default label, use **Edit label** to return to those letters.

## Use a phone or desktop

The toolbar shows a next or previous arrow whenever more tools are available. Swipe along the strip or tap an arrow to page through it. On small screens, open the project menu from the title to get to **My designs**.

On a desktop, drag a supported file onto the canvas to open a new design. Hold **Option** on Mac or **Alt** on Windows when dropping parts to insert them in your current design. Complete an active edit first. The original file stays untouched.

The [Mac development build](../macos/README.md) supports Apple silicon and Intel. Use **File → Open** (⌘O), **Insert into Design** (⇧⌘O), **Save Project As** (⇧⌘S) or **Export** (⌘S). Development builds use ad hoc signing. Export a separate project before switching devices or installations.

For Android and iOS, see the [mobile instructions](../native/README.md). The repository includes development projects. Signed builds need separate setup. Save an editable project before uninstalling.

## Find tools and parts

Use the magnifying glass in the top bar or choose **Find tools and items** from the project menu. On a keyboard press **/**, **Ctrl+K** or **⌘K**. Search by name, or try **bevel**, **round**, **cut**, **hollow**, **bore** or **hexagon**. Arrow keys move through the results. Press **Enter** to run a tool or **Esc** to leave the selection alone. Unavailable tools explain what to select first.

Search also finds named parts, sketch paths and saved construction planes. A search on a selected edge keeps that edge available. While an edge or face preview is in progress, the list focuses on finishing or canceling it.

Search also understands **screw hole**, **line up**, **make a copy** and **3D print**. For repeated features it shows the parent name. Try **right front tire** to find a part labeled **R · Front tire**.

In the development preview, choose **Tool help**, hold a toolbar tool or select the question mark in search. See [Tool examples and Part builder](tool-guide-and-builder.md) to try a chamfer, create a tray with different slot widths or divide a round caddy into sectors.

## Drag an edge to round or chamfer it

1. In **Select**, move the pointer over a sharp edge to see it in orange. Click or tap once to highlight the entire edge in blue. Try a straight corner on a box or the rim of a hole.
2. **Drag up to round** the edge with a fillet. **Drag down to chamfer** it. You can start on the edge or the blue handle. A horizontal drag also works, with right for round and left for chamfer. Move back through zero to switch. The handle shows millimeters. Hold Shift while dragging the handle for fine control.
3. Release to apply the validated shape. Drag the handle again to adjust it. For a precise result, select **Round** or **Chamfer** and type a distance such as `2 + 1/2` or `1/8 in`, then press Enter. The field takes a radius for rounds or an equal distance on both sides for chamfers.
4. Press the check mark when done. **Esc** during a drag cancels it. While the finish is still selected, entering **0** or pressing **Backspace** restores the original. **Undo** steps back through committed edits. If the requested shape fails the geometry check, the last valid solid stays in place.

**Change a finish later.** Pick a face or tap the finished body and choose **Adjust round** or **Adjust chamfer**. The handle opens at the saved size. Drag through zero to switch the finish or enter zero to remove it. For multi-size profiles, use the edge panel to edit the individual values. This works on saved operations with the original edges available. An imported shape may have no editable history.

**Several edges at once.** Before dragging, use **Shift-click** or tap **+**. Tap additional edges on the same solid, or use a shortcut. On a box try **Top loop**, **Front loop** or **Parallel**. On a hole try **Same plane & Ø** for matching rims at that level or **Same diameter** to include the reverse side. Shortcuts replace the current selection and may include edges behind the part. Small circular rims show a leader pointing back to the selected edge. For example, **4 × Ø9.5 mm** means four rims of that diameter. Check the blue lines before dragging. On desktop, the sidebar also offers **Repeat** with the most recent finish.

**Give each side a different size.** Pick an edge and choose **Advanced finish** in the sidebar or the sliders button **More finish options** beside the size on a phone. Under Chamfer choose **Two distances** or **Distance & angle** and try **Swap faces**. Under Fillet choose **Variable radius** for a straight edge, enter the two end radii and try **Reverse ends**. Check the preview before applying. Use **Edit edges** in Properties to change these settings later.

**Keep modeling.** The finish creates a new editable solid and hides its inputs in **Items**. Its embedded STEP source allows later edits through **Edit edges**. The original bodies stay independent. After accepting, click a flat face and use **Offset**, **Hole**, **Circle** or a sketch tool. A second edge edit on another corner can use a different radius.

Use one connected solid from PlaneToPart or a STEP import. A triangle-only STL can be measured but lacks the exact edges for this operation. The first preview may take a moment to start. If you see a progress message, **Cancel** discards the pending edit and keeps the last accepted part, even after you release the handle. Local HTML files in some WebKit browsers use a foreground calculation if background file access is unavailable.

## Pick a face or an entire part

Try this on the bearing mount in **Select**.

1. Hover over the raised ring with a mouse to preview the surface. Click or tap the flat top of the ring once. Only that face turns bright blue. Pick the curved wall of the ring or the inside of the bore to change faces.
2. Click or tap the **same face again** to select the whole mount, including its holes. There’s no need to hurry. A double-click or double-tap also works. You can also choose **Select body** (the box icon). Press **Esc** or tap empty space to clear the selection.
3. Press **Space** or use the four-corners icon to fit the selected face or body. A flat face turns toward you. Use Home to return to the angled view.
4. With the body selected, use **Move**, **Duplicate**, or **Export body** in the selection toolbar. The copy remains selected. In **Items**, the whole-body panel lists overall X, Y and Z dimensions, surface area and volume. On a phone, tap the layers button to open it. **Delete body** removes the finished result with its combined features after confirmation. **Undo** restores it.

When two solids overlap, a click selects the visible surface. If you used **Combine**, the second click selects the finished union, subtraction or intersection. To edit just one source feature, select its name in **Items**. To select an adjacent flat area cut off by a channel, click that area directly.

Flat faces on supported features offer sketch tools. Dragging an editable wall after selecting it still resizes the part. A drag on a selected whole body orbits the camera until you choose **Move**. The selection uses connected triangles in the display mesh. Areas and curved boundaries are approximate, particularly on imported parts. A highlighted curved or inclined face does not create a custom sketch plane.

## Drag a diameter, press a face or hollow a part

- **Diameter** · Try the wall of the raised ring in the sample. Tap its curved outside face. Drag away from the axis to enlarge it or type the full diameter. Tap the inside of the bore to change the hole. On a PlaneToPart counterbore the small shaft and large head have separate diameters. A linked hole pattern changes together. On a hollow cylinder, setting the inside diameter changes wall thickness. This handle needs a supported straight cylindrical feature.
- **Press / Pull** · In Select, pick a flat face on one solid and choose **Press / Pull**. Drag along the double arrow or enter a signed distance. Positive adds material, negative cuts into the part. The operation extrudes the chosen face with its openings. On a flange, this keeps the bore open. Two separate pads at the same level can be adjusted independently.
- **Shell** · In the same control, switch to **Shell**. The selected face becomes the opening. Set the wall thickness, orbit to check the preview, then tap **Apply**. Try a box with one rounded outer edge. A shell can fail if it would cross another face. Reduce the thickness or choose a different opening.
- The check mark accepts the preview. **Escape** or **×** cancels. These two face operations use exact PlaneToPart or STEP geometry. They create an editable copy and hide the previous body. Select the new item in **Items** and use **Edit face operation** to change the value after saving and reopening. Each copy keeps a snapshot of its input. Editing a hidden original does not change an existing snapshot.

## Select several bodies and subtract them together

1. Make three independent bodies. Try a rectangular plate and two cylinders that pass through it.
2. Tap the plate twice to select the whole body. Tap **+**, then both cylinders. On a computer, Shift-click works on the canvas or in **Items**. Tap a picked body to remove it from the set.
3. Blue indicates the target. Orange indicates the other bodies. Choose **Subtract** to preview both holes. Use **Change target** or pick a name in the selection list to switch targets. **Union** joins the set. **Intersect** retains material common to all selected bodies.
4. Apply adds ordered, editable operations to the project. One Undo reverses the group. You can also **Move or copy**, **Isolate**, or **Export** the selection. **Exit isolation** restores the previous view. Isolation is temporary.
5. STEP, STL, 3MF and GLB can export the selected group. A drawing sheet can show one part or the full design. A PlaneToPart project backup always contains the design, including hidden items.

## A first part

1. Use **New design**, or the plus button on a phone. Drag on the grid or tap two corners. Turn on **Square** to lock the sides together. Use the link beside Depth to release or restore that constraint. Enable **Stay in 2D** (2D on a phone) to keep sketching before extrusion. Dimension fields accept millimeters, arithmetic, and unit expressions such as 3/8 in, 2 cm or 25 + 5.
2. Drag along the blue arrow or type a height and press Enter. The arrow follows the sketch plane’s outward direction, including on the front and right planes. You can also type directly after choosing Chamfer or Fillet. For a cube, tap **Cube** (the box icon on phones) on a new rectangular sketch. This sets all three dimensions to the current width and links Width and Depth. Height stays independently editable. Tap **Chamfer** or **Fillet**, set the distance or radius, then choose the top, bottom, or both rims. A rectangle’s corner radius rounds its vertical edges.
3. For a hole, select the top of the part, choose **Circle**, and drag from the center. Pull the blue arrow **down** into the part, or type a negative depth such as **-6**. Pull up for a raised pad. Choose **Through all** in the extrusion menu for a hole that follows future changes in thickness. Dragging through the far side of a simple plate also sets Through all. **Set depth** restores a fixed depth. A typed depth stays fixed even when it reaches past the bottom. The plane menu lets you switch to a different face or a principal plane.
4. To combine independent shapes, explicitly select **XY · Top**, **XZ · Front** or **YZ · Right** for your next profile. Open **Combine**, pick the target and tool, and preview **Subtract**, **Union**, or **Intersect**. The two arrows reverse the order. **Apply** keeps the source features in Items. Combining two flat sketches starts at 10 mm and links their heights until you edit the tool height separately. Use the eye beside the operation to suppress it. The pencil opens its original step. Swap the order, change the operation, or replace a body, then choose **Update**. The preview shows the model at that step. PlaneToPart checks for empty results and conflicts with later operations before applying changes.
5. To draw a custom shape, use **Polyline** and tap the first point to close. Use **Revolve** to sweep a profile around a vertical axis along its left edge. Adjust sweep and offset in Properties. Use the grid icon beside Duplicate for arrays and mirrors.
6. The shape menu in any sketch offers a regular polygon, slot and freehand input. Close a freehand outline near its starting point to recognize the shape. The grid menu toggles grid and geometry snapping independently.
7. Use **Move** for axis handles and rotation. **Align** can center parts or bring two bounds together. Use **Shell** in Properties to hollow a simple rectangular or round body. Adjust Wall and Opening in Properties.

## Extrude in both directions or taper a solid

- In **Extrude**, change **One side** to **Symmetric**. Enter the full height. A height of 20 mm puts 10 mm of material on each side of the sketch plane. Dragging the top or bottom now moves both faces. Change the center level under **Position → Midplane**. Switch back to **One side** to use the sketch as the base. This works for independent bodies, including linked Path profiles.
- To taper a plain rectangular or round extrusion, change **Draft angle** in Properties. A positive angle narrows the top. A negative angle widens it. The top size is shown below the angle. Try 5° on a 40 mm cube. Change it to zero to restore parallel walls.
- Draft needs a separate body with sharp, unfinished edges and no linked Path. Draw on either flat end or use **Pick edges** for an individual finish. Sloped walls cannot act as drawing planes. Use **Combine** to join or cut with a drafted or symmetric body.

## Drive several dimensions together

Type expressions such as `1 in + 1/2 in` or `3/8 in + 0.2 mm` in dimension fields. Tap a unit beside a numeric field to access the text keyboard on a phone. Existing linked formulas that relied on the former fractional-unit behavior may show extra parentheses to keep their saved dimensions.

1. Select a part and tap **ƒx** in Properties, choose **Variables** from the design menu, or press **U**. Add a variable named `pitch` with the expression `1/2 in`. Then create `span` with `pitch * 4`.
2. Choose **Link dimension**, select a part’s Width and enter `span`. Add a link from its Height to `pitch`. Choose **Apply changes**. This makes the part 50.8 mm wide and 12.7 mm tall. Change `pitch` to `15 mm` to make both dimensions update together.
3. Supported Properties fields also accept formulas by name. Tap a field marked **ƒx** to see its formula. Replace it with a number or drag the corresponding handle to release that link. Unlinking in Variables keeps the most recent size.
4. The list includes compatible driving dimensions in Path, hole centers on the sketch plane, wall thickness, draft and other feature sizes. To position a drilled hole on a bolt circle, define `r` and `bearing` and link its horizontal and vertical center to `r*cos(bearing)` and `r*sin(bearing)`. Moving or copying a part can release absolute coordinate links. Check the new centers in Properties.

**Find a dimension.** On a large model, type part of the item name, size label or formula in **Filter linked dimensions**. Find an available dimension by name, or use the arrow keys and Enter. Press Esc to close the list. Pages show 12 links at a time. Choose **Show all** for a longer list.

Names start with a letter and can include digits and underscores. Case is ignored. Set up to 100 names and 1,000 links per project. Numbers are in millimeters for lengths and degrees for angles. Use parentheses, `pi`, `sqrt`, `abs`, `ceil`, `floor`, `round`, `sin`, `cos`, `tan`, `asin`, `acos` or `atan` in variable formulas. If an update conflicts with a constraint or leaves an empty result, revise the formula or cancel.

## Move or copy a finished part

Choose **Move**. Switch between **Body** for the entire result and **Feature** for just one of its source operations. The body setting carries holes, cutouts, linked sketches and the inputs to Combine. Selecting a child in Items switches back to Feature. Drag a colored handle to move on one axis. **Align** uses the actual bounds in Body mode.

Choose **By value** to move or copy bodies together. Enter X, Y and Z distances in world coordinates. Use **Turn around** to choose X, Y or Z, then enter an angle. The first selected body supplies the pivot. Features on its side faces travel with it. Some constrained sketches may need a horizontal or vertical rule released before turning. Copies keep their feature dimensions. When two parts share a linked sketch, moving one gives it a private copy.

## Sketch on a wall or move one side

In **Select**, tap a flat face. Its blue highlight and the short toolbar identify the drawing surface. Tap the rectangle, circle, Path, Hole or Offset icon to work there. Pull a sketch outward to add material, push it inward to cut, or type a negative depth. The same controls work on the underside and back faces.

- To resize an existing box, tap a wall, then drag that wall or its arrow. You can type a new overall dimension directly. The opposite wall stays put for a one-sided extrusion. Pulling a side can release Square. On the inside of a shell, the same gesture adjusts wall thickness.
- Sketches attached to a face follow changes in its level. Removing the supporting face can leave a sketch in its previous position. Offsets use the original feature outline or wall boundary, even if another feature trims part of it.
- Flat faces work at any angle, including a tapered wall, a straight polygon side, a chamfer or a flat patch of an imported part. For STEP, STL, lofts and finished copies, the editor reconstructs outlines and hole centers from the preview triangles. Curved outlines can be approximate. Curved faces can be selected and measured. Use a construction plane to sketch beside one.

## Construction planes

Choose **Plane** on the tool strip or press **N**. Starting with a selected flat face uses that face as the reference. You can also open **+ Construction plane** from the plane selector while drawing.

1. Use **Offset** and drag the blue dot or enter a distance. Positive distances go outward from a picked face. **Flip normal** reverses the drawing direction while leaving the plane in place.
2. Use **Angle** to tilt around either local axis. For a hinge, select **Pick edge** under Rotation axis, then tap a straight edge on the starting face. Drag the blue dot vertically, use the slider or enter an angle.
3. **Midplane** locates the plane halfway between parallel faces or saved planes. **3 points** takes three positions on the model or the grid. It snaps near corners. Three points on one line cannot define a plane.
4. Give the plane a name. **Save & sketch** turns toward the plane, ready for a rectangle. You can change sketch tools. **Save plane** only adds the reference to Items. Tap its name later to draw on it.

A saved plane is fixed in model space. Moving the source geometry leaves the plane in place. Removing a reference from Items leaves the geometry drawn on it unchanged. A project can hold 100 saved planes. Section views, splits and mirror choices still use the main directions.

## Drill or countersink a hole

1. Select a face and choose **Hole** or press **O**. Tap one or more centers, or use **At face center**. Drag a center to reposition it. The numbered buttons select individual centers for coordinate entry in the sketch plane.
2. Pick **Simple**, **Counterbore** for a flat shoulder, or **Countersink** for a cone. Set the diameter, the head diameter if applicable, and the recess depth or full included angle. **Through** reaches through the entire target, including both sides of a hollow part. Use **Blind** to stop at a depth measured from the entry face.
3. Choose **Preview** and orbit to check the cut. **Place** returns to the flat view. Cut up to 64 holes in one undo step. Select an individual hole in Items and use **Edit hole** to change it later. STEP retains analytic cylinders and cones. DXF profiles include both diameters.

### Four holes from one center

For a 72 × 60 mm plate choose **At face center**. Select **Face center** as the coordinate reference and set offsets X to 24 mm and Y to 21 mm. Choose **Mirror to four corners**. The four points are spaced 48 × 42 mm, even when the plate is away from the origin or tilted. If one offset is zero, **Mirror across center** makes a pair instead. Each center can be adjusted separately. **Plane origin** shows the absolute sketch coordinates without moving any hole.

## Make a linked bolt circle

1. Try a disk 60 mm across and 6 mm thick. Select its flat top. Choose **Hole → Bolt circle**. Set **Pitch diameter** to 44 mm and **Hole count** to 4. Set **Start angle** to 0°. The first center is measured from the positive horizontal sketch axis.
2. Choose **Counterbore**, a 5.5 mm hole, a 9.5 mm head, and 2.5 mm recess depth. The dashed pitch circle connects the hole centers. Drag its central handle to move the set. Drag a hole to adjust the diameter and angle. Use **At face center** to recenter.
3. Preview and choose **Cut 4 holes**. The set appears as one item. Use **Edit bolt circle** to change all the holes later. The pitch, count and start angle can also use **Variables**. The pattern accepts 2 to 64 positions and checks each for overlap and missed material.
4. A through hole can lose the entire narrow shaft when a recess is too deep. PlaneToPart checks the remaining material and warns on affected holes. Correct the values or choose **Allow breakthrough** if the wider through-cut is deliberate. A warning in Items marks a recess that goes all the way through.

## Add features after Combine

A cut made after Union can pass through both original bodies. New features remember the operation they follow. A later Union can put material back in the cut. Suppressing a step also pauses the features attached to its result. Restore the operation to see them again. Deleting a step keeps its children with the previous target where possible. Undo restores the original dependency.

The displayed arrow and the highlighted face show the direction and surface of the original feature. Check **Preview** when replacing a target or reversing a subtraction, as these changes can move a supporting surface.

## Draw a path and control its dimensions

1. Choose **Path** or press **A**. Pick a plane and offset, or tap a supported face in Select before opening Path. Use **Copy outline** to bring an existing profile on a parallel plane into the sketch. It makes a copy.
2. In **Line**, tap points in sequence or drag the first line. Tap the first point again to close, or choose **End** to leave an open chain. Switch to **Tangent** at an endpoint and tap where the bend should end. For a **3-point arc**, pick the start, an intermediate point on the arc and the end.
3. For precise input, expand **Enter a point**. Enter X and Y on the sketch plane, or use **Length & angle** after picking a start. Grid snapping and snapping to geometry can be set separately. Toggle **Construction** for dashed guides excluded from solids. **Trim** cuts out the piece you tap between intersections. With **Extend**, tap near the end that should reach the next curve.
4. Choose **Select**. Drag an endpoint or enter its coordinates. Pick a line or arc and type a length or radius to lock that dimension. Select a corner of two lines to **Round corner**. Use **Select multiple** to choose two elements, then pick a compatible rule such as Equal, Parallel or Tangent. Turn off **Auto constraints** before drawing to skip inferred rules. Use the unlink icon next to a constraint to release it.
5. **Done** returns to modeling. Each completed edit is saved, including open paths. Tap the path in Items to resume. The panel supports up to 512 curves per path. Split complex work across several paths for faster edits.

**Type as you draw.** With a keyboard, start a line, aim it and type the length, then press Enter. Aim near a horizontal or vertical axis to snap to it. For a rectangle enter `60x40` or type 60, press Tab and type 40. For a circle enter the diameter. For a tangent bend enter the radius. Escape cancels the entry. Auto constraints can keep these dimensions after the sketch is complete.

**Make a plate with a hole.** Draw a rectangle and a circle inside it in the same Path. Choose **Areas**, tap the material between the two outlines, set the height and choose **Extrude**. To resize the hole later, choose **Edit linked path** on the plate, select the circle, edit its dimension and choose **Done**. The plate follows the same boundaries, including through openings. Opening a loop or changing the boundary arrangement may break the match. The part keeps its last valid shape and displays a warning. Undo the change or choose the areas again for a new part.

Height, color and rim finishes can be edited while linked. Moving a single feature or directly changing its profile or openings can detach it. To move an entire linked part, use **Move → Body**. Use **Unlink profile** for an independent copy of the profile in the same part. Matching path profiles can retain circular arcs in STEP and DXF even though the display and STL approximate curves with segments. Editing the polygon points directly or stretching the profile replaces its arcs with those segments.

## Sketch a smooth curve or an ellipse

1. Choose **Path → Spline** or press **S** inside the sketch. Tap three or more points. The curve passes through your points. Tap the last point again to end it or the first one to close it. Undo removes one point at a time while drawing.
2. Close an open spline with **Line** and pull the resulting area, or use **Sweep** along an open curve to form a rod or pipe. In **Select**, pick the curve and drag its points to reshape it. **Add point** inserts another point.
3. For an oval, choose **Ellipse** or press **E** in the sketch. Tap the center, the end of one axis and then the width. On a keyboard, try placing the center, moving the pointer to set the direction and typing `60x40`. Press Enter. Pick the oval to adjust either dimension.

STEP retains the original spline and ellipse geometry for supported solids. The sketch display, area calculations and ordinary sketch DXF export use closely fitted arcs. Extend and corner rounding do not yet apply to splines and ellipses. Earlier PlaneToPart versions may be unable to open designs containing these curves.

## Import an SVG as a sketch or a solid

Choose **Open file** from the project menu to start a separate design, or **Insert into design** to keep your current work. Select one SVG file up to 16 MB. The preview shows the bounds of the drawing itself in millimeters. A file without physical units needs a size check. Enter either width or height to keep the proportions. Mixed units such as `3/8 in` work here too.

- **Sketch** keeps the outlines as editable curves. Strokes come in as centerlines. To make a solid from a thick stroke, expand it to an outline in the source program first.
- **Extrude fills** makes one body per connected filled area. Uncheck a color to leave that area open. For the supplied **Drive flange.svg** choose 3 mm and turn off the white swatch. You get two solids with six through-holes.
- Text, pictures, clipping masks, embedded content and links to external resources cannot be reproduced as solid profiles. Convert lettering to paths and expand effects before importing. Look at the preview and warnings before accepting. The reader builds paths from numeric geometry and skips active content. A sketch can hold up to 2,000 curves. Separate islands may be grouped into additional sketches.

## Add editable lettering

1. Open the [lettering exercise](http://127.0.0.1:5173/?tutorial=text) and select the flat top face. Choose **Path on face → Text** or press **W** while editing the path. Tap to place the label.
2. Replace the placeholder with **P8**. Finish typing with the checkmark on a phone. Select a typeface and set the capital height in millimeters. Try the angle, alignment, spacing and mirror controls. Drag the anchor in Select to reposition it.
3. Choose **Extrude or engrave this text**, set **Subtract**, enter **1** and press **Extrude**. Check that the three centers of P8 stay level with the face. For raised letters use **Union**. With the path closed, tapping the blue ink of either letter picks the whole label for a pull.
4. Choose the label in Items and select **Edit text** to update it. While editing a path, tapping the ink selects the text for editing. **Done** accepts the changes to the linked feature.

The ten built-in choices also work offline after the first complete load. **Open a font file** reads TTF, OTF, TTC or WOFF locally. WOFF2 is unsupported. Your project stores the outlines, so the lettering travels with it. To change the words on another device, install the same custom file there. If a label is too complex for a single feature, split it into shorter labels. The Help panel includes font and software licenses.

## Cut a pocket with a solid center

The [ring exercise](http://127.0.0.1:5173/?tutorial=ring) starts with a solid case. Select the flat top face and choose **Path on face → Circle**. Tap dots 1 and 2 for the outer radius of 20 mm. In the same path tap 1 and the new 2 for the inner radius of 10 mm. Switch to **Select** in Path. Tap the band between the circles, choose **Subtract** and enter **4**. The post in the middle stays at its original height.

Undo and tap the inner disk to cut only the center. Choose **Union** on the band to make a raised rim. Edit the linked path later to resize the circles.

## Put an engraving or a raised mark on a face

1. Click a flat face once. From the project menu choose **Insert into design** and select an SVG. If the selected surface supports a sketch, the preview shows the actual face and any existing holes. Choose **XY plane** to import at the origin instead.
2. Drag the drawing in the preview or enter **X offset**, **Y offset** and **Angle**. The origin is the center of the visible face’s bounding box. Positive X goes right and positive Y goes up when looking at that face from outside. **Center** returns both offsets to zero. **Fit** resizes and centers the drawing. Check openings before applying.
3. **Sketch** places a linked path on the face. **Raise** joins material and **Engrave** cuts it away. The islands and holes of each color form one feature where possible. The sketch and the tools remain in Items. One Undo restores the previous design.
4. To try the included arrow, open the **Bearing mount** example, click the annular top face and insert **Direction marker.svg**. Set Y to 20 mm. Choose **Engrave**, set the cut depth to 0.8 mm and choose **Engrave artwork**.

Raised and recessed tools are positioned when you apply the operation. If you later resize the parent part, check the position before exporting. A stamp that partially crosses a boundary may overhang an edge or cut only part of the material. A filled island that misses the selected surface is rejected. For a reference that follows later changes to the face, start with **Sketch**.

## Copy a flat face or export it at full size

1. In **Select**, tap a flat face on a solid or a STEP part. On the bearing mount, try the top of the collar.
2. Choose **Trace face** in the selection tools or find it in **Export** or **Find tools**. Review the preview, overall size, area and total boundary length. Include openings for a matching template or choose **Outer only** for the perimeter.
3. **Create sketch** makes an independently editable path on that face's plane. Moving the source part later leaves the sketch in place. For a file, choose **Save DXF** or **Save SVG**. The files use millimeters at 1:1 scale. The DXF origin can be shifted to the lower-left corner.

Face outlines preserve lines, circular arcs, circles and ellipses. A warning appears for other curves which use short line segments. Check the imported size and contour in your cutting software. The file contains geometry only, with no tool compensation or cutting instructions. Use the original solid or a STEP import because STL lacks exact face boundaries.

## Trace a part onto another plane

1. In **Path**, pick a sketch plane and open **Project solid**. Choose the finished body. **Silhouette** copies its outline and through openings as seen from that plane. **At plane** cuts across the solid at the sketch offset and traces the cross section. Move the offset inside the solid for a section.
2. **Fit arcs** recognizes circular rims and rounded corners from the display mesh. Switch it off to keep the straight segments of a faceted shape. **Guides only** creates dashed construction geometry for snapping or trimming.
3. Choose **Project onto path**. This makes an editable snapshot. The curves stay independent of subsequent source edits. Check critical dimensions after tracing. A useful exercise is to project the bearing mount on XY, then undo and try **At plane** at 11 mm. The four mounting holes now show their wider counterbores.

## Mirror or repeat a sketch

1. Draw a circle away from the origin. In **Path → Select**, tap its circumference and choose **Mirror or pattern**. Select multiple curves first to repeat a group. With no selection, the tool uses all drawing curves. It skips construction guides.
2. Choose **Circular**, pick the center on the grid or type its coordinates, and set **Instances** to 6 and **Total angle** to 360°. Counts include the original. Partial turns use both endpoints. **Grid** makes rows and columns at signed X and Y spacing. **Mirror** reflects across a horizontal or vertical axis, or a line you tap.
3. Check the dashed preview, then choose **Add copies**. Each curve can be edited independently. Meeting endpoints join. Undo removes the entire set of copies in one step. Choose **Areas** to turn a plate and its hole pattern into a solid.

## Sweep a rod, pipe or rectangular section

In **Path**, draw one connected route, then choose **Sweep**. For an elbow, start with a line, switch to **Tangent** to add the bend, then switch back to **Line**. Choose **Round** or **Rectangle**. Enter a wall thickness of zero for a solid or a positive thickness for a tube. Check the 3D preview and choose **Create sweep**.

A sweep accepts one open or closed planar chain of up to 128 curves. Avoid branches, tiny changes of direction and turns tighter than the section allows. If a hollow sweep fails, reduce the section or round the bend. Use **Edit sweep** in Properties to change the section later. Each sweep stores its own route. To reroute it, reopen the hidden path in Items and create another sweep.

## Preview and edit individual edges in the panel

1. Select a solid. For a quick chamfer or fillet around a whole profile, use the toolbar and choose the rim. For specific edges, choose **Pick edges** in Properties or press **J**. You can also switch to **Pick edges** from the rim tool to replace its finish.
2. Tap one or more sharp edges, including circular hole edges. Drag to orbit and expose the back. Tap an edge again to deselect it. The panel totals the selected length. OpenCascade can extend a finish around a tangent chain.
3. Choose **Chamfer** or **Fillet**, enter a distance or radius and check **Preview**. If a finish would intersect itself, reduce the size or select fewer edges. Edges between tangent faces and cylinder seams may be unsuitable.
4. **Apply finish** creates a separate finished body. Its original solid is embedded as STEP. The source bodies remain hidden in Items. Use **Edit edges** to change size, mode or selection after saving or moving the result. Edits to the hidden originals do not propagate. For a second group at a different size, choose **Pick edges** again on the result.

This works on one connected solid, including a combined result, a loft or a STEP import. A plain STL lacks the original CAD edges. One finish accepts up to 128 edges.

## Loft between profiles

1. Select a visible sketch and choose **Loft** or press **T**. An extruded profile starts the loft on its top. Pick the top shape, position and height. You can select a different visible parallel sketch under **Profile**. Heights are measured from the base.
2. The plus button inserts a section below the selected section. Set the width, depth, corner radius, rotation or offsets independently on each level. With three or more sections, choose **Straight** for ruled surfaces or **Smooth** for a flowing transition.
3. Orbit or fit the preview, then choose **Create loft**. The source sketches stay in Items. **Edit loft** reopens the saved sections. Loft uses copies of the profiles, so later edits to the original sketches do not change it.

Loft supports two to eight parallel sections and a total of 512 polygon vertices. Large twists and abrupt changes can cause a self-intersection. Increase the spacing or reduce the twist if the preview cannot build. STEP export reconstructs the loft surfaces.

## Align two faces or circular rims

1. In **Select**, tap a flat face or the complete circular edge of a hole or shaft. Choose **Align faces** from the project menu or press **Q**. You can also start with no selection.
2. Pick the reference on the part to move, then a reference on the fixed part. A blue mark shows what moves and an orange mark shows the target. Tap either reference button to replace its pick. Use the arrows between them to switch roles.
3. **Centers** matches the centers of the face bounds or the circles. **Planes only** moves the starting center perpendicularly onto the target plane. **Picked points** matches the points you tapped. **Face to face** opposes the normals. Tap it to use **Same direction**.
4. Drag the blue arrow or enter a **Gap**. Hold Shift while dragging for fine adjustment. A negative gap inserts a shaft into a bore. **Slide X** and **Slide Y** follow the target plane. **Twist** turns the moving body about the target normal.
5. Toggle **Original** and **Preview**. Enable **Copy** to preserve the original body. **Align** places the part once. If you move one of the parts later, its neighbor stays in place. Use Undo to reverse the operation.

**Try it.** In **Angled guide**, choose Top and fit the view. Select the Ø8 rim at the tip of the gold pin, then the Ø8.2 bore on the raised boss. Keep the center and orientation defaults. Enter **−36 mm** for the gap and **30°** for twist. Use Home to inspect the placement, then choose **Align**. With **−35.75 mm** the pin has a small gap above its seat. At **−36.5 mm** the collar overlaps the guide.

## Check interference and clearance

- Choose **Check interference** in the project menu. It checks all visible solids. For a smaller study select a group using **+** or Shift-click, then start the check. Mesh-only STL bodies need a solid source for this analysis.
- A **minimum clearance** of zero looks for overlaps and contacts. Enter a larger number and choose **Check fit** to flag narrower gaps. With one pair you also see the closest distance when clear.
- Tap a result to see the two bodies, zoom to the closest points, inspect the overlapping material when available, or return to the whole assembly. **Select pair for editing** exits with those two bodies selected.
- A **trace overlap** is a positive volume with a very small thickness. Check the source dimensions and placement, particularly near a tolerance boundary. An unresolved pair needs manual inspection. The tool uses the original solid surfaces. Align references from display meshes may carry small rounding errors.
- **CSV** includes individual findings, a list of checked bodies and a summary, even when all pairs are clear. Distant parts can be ruled out by their bounds alone. The preview limits the total number of triangles used for highlighting. Numerical results are kept even if a highlight would exceed that budget.

## Measure a part

Open **Measure** or press **D** and select a mode. Orbit between picks to see another side. The reset arrow starts a new measurement.

- **Distance** snaps near endpoints and shows the distance and signed X, Y and Z changes.
- **Angle** takes three points. The second is the vertex.
- **Faces** highlights a connected patch and reports its area and perimeter, including opening edges. Pick a second patch to see the smaller angle between planes, or their perpendicular spacing when parallel. On a curved surface this measures a single planar facet.
- **Edges** shows the length of a straight edge or estimates the diameter and radius of a complete circular rim. Pick another edge for the nearest distance and smaller angle between straight segments, the distance between circle centers, or the distance from a center to an edge. Circular fits use mesh vertices, so a finely divided regular polygon can look circular.

Tap the volume figure for bounds, surface area, volume and center of mass assuming uniform density. Measurements, display, STL and 3MF use tessellated geometry. STEP rebuilds the analytic solid model.

## Inspect a cross section

Choose **Measure → Section** or press **X**. Switch between XY, XZ and YZ. Slide the plane or enter a position. The hatched area is the cut surface. Use **Flip side** or **Face plane** to see it from the other side or straight on. Cut area and visible volume use the display mesh and sum independent bodies separately. Closing the view preserves the design.

**DXF** saves just the section contours at full scale in millimeters. **Trace sketches** adds the contours as editable profiles on that plane and opens Regions. A single undo removes the new sketches. Curved sections use straight segments. Small or complex sections that cannot be traced as editable profiles can still be saved to DXF.

## Split or trim a solid

1. Select a body, then press **K**, use **Split body** in Item actions, or open **Measure → Section → Split body**. Choose the result to cut, including a completed Combine operation.
2. Pick XY, XZ or YZ. Slide the cutting plane or type a position. Check the hatched region and volumes. Use **Keep shown side** to trim. **Flip side** reverses what will be kept.
3. With **Keep both**, zero separation keeps the pieces touching. The preview can spread them apart without changing the design. A positive **Separation** physically moves them apart by half that distance on each side.
4. Choose **Create 2 bodies** or **Trim body**. The results are independent copies, with the sources hidden in Items. Use Undo to return to the original. Splits of STEP-compatible models retain surfaces for STEP export. A split of mesh-only stock stays a mesh. Export each piece separately for printing if the parts touch.

## Make a constant-width border or pocket

Choose an outline or a simple solid, open the three dots beside **Properties** and choose **Offset profile**. Set inward or outward, enter the distance and check the preview. The dashed line represents the original. **Create offset** adds a separate sketch. For a pocket with 3 mm walls, choose an inward offset of 3 mm on the top face and pull down. On flat sketches, use Regions to select the strip between the two outlines.

## Pick just part of a sketch

1. Start a new design and turn on **Stay in 2D**. Draw a rectangle and a circle that crosses one side. **Regions** appears in the tool strip whenever a visible sketch is available.
2. Choose **Regions** or press **G**. Tap the overlap alone, the area outside it, or any combination. Tap an area again to deselect it. Set the height and choose **Extrude**. Adjacent selected areas merge and separated areas become individual bodies.
3. For a plate with holes, draw one outline and several circles inside it. Select only the surrounding area. The openings become editable through cuts. Standard round and rectangular profiles retain their exact shapes. Complex outlines and partial arcs appear as short straight segments in the viewport.
4. The original contributing sketches stay in Items with visibility off. These ordinary sketches produce an independent result. To keep a link, draw the outlines together in **Path** and choose **Areas** there. Undo to change the selection, or show the source sketches again to reuse them. Tap a different visible sketch in Items to switch planes. On a common supporting face, simple regions can also add material or cut pockets.

## Refine a polygon

- Select a polygon, polyline or custom region and choose **Edit points** in Properties or press **I**. Drag a point or type its coordinates. The plus sign inserts a midpoint on the highlighted edge. The arrows cycle through points.
- Tap an edge for length and angle. **H** and **V** constrain an edge along the original sketch axes. Choose **Corner** to bevel or round one vertex. **All** rounds every corner at the entered radius. Corner rounding creates a sequence of editable short segments.
- Use the link button in the point toolbar to open **Sketch constraints**. Pin a point, lock an edge length, or tap a second edge in the diagram and choose Equal, Parallel or Perpendicular. Typing a driving length sets a persistent dimension. A pinned point stays in place while editing the sketch. Moving or rotating the whole part still moves the sketch.
- Use the list of constraints to release a rule before changing the vertices it controls. Constrained profiles show their overall dimensions as readouts. Edit their edge dimensions in the point editor. Each adjustment can be undone.

## Make a dimensioned PDF or SVG

1. Choose **Export → Drawing sheet** or press **Y**. Choose one finished body or all visible bodies. The sheet shows aligned top, front and right views in third-angle projection. The isometric view may use a smaller scale marked NTS.
2. Pick A4, A3 or US Letter in landscape orientation. Set a scale or use Auto. Choose millimeters or inches, turn on the needed hidden lines, center marks and overall dimensions, then enter the part title, drawing number, revision and note.
3. Open **Dimensions**. For a horizontal, vertical or aligned measurement, tap two endpoints or circle centers in one flat view and tap again to position the label. For **Diameter**, tap a circular rim. Pinch or scroll to zoom and drag to pan for close picks. Remove a label with the trash icon.
4. Choose **PDF** or **SVG** to save a vector drawing. Print the PDF at actual size. Use SVG for text outside the PDF font’s Western character set. Choose **Done** to save the layout and dimensions in this project. The X closes without saving edits.

**Hidden lines** controls which edges can receive a label. With the option off, both ends of a diameter must land on visible parts of the rim. Tap across the unobstructed side of a partially covered circle, or zoom in and choose a different view. Turning off hidden lines hides any labels that depend on them. They stay in the project and return when you turn hidden lines on. Hidden and stale labels are omitted from both file types.

The views come from the display mesh. Verify critical measurements against the solid. Overall dimensions follow the model. Placed labels remember fixed points. A label with a missing endpoint is marked stale and omitted from exports. Remove it and place a new one. Check placement again after changing the model or paper size. A sheet can hold 100 placed dimensions. Select a smaller body if a complex model reaches the drawing limits.

## Navigation and saving

- Drag to orbit, right-drag to pan, and scroll to zoom. On touchscreens, use two fingers to pan and pinch. Swipe along the mobile tool strip for more tools. Use the cube for flat views, Home for 3D and **F** to fit. The layers button opens Items and Properties on a phone.
- In **Grid and snapping → Touch input**, Auto switches to one-finger orbit after the first pen contact. The pen draws and extra touch contacts are ignored during pen strokes. Choose Draw for finger sketching or Orbit to reserve single-finger gestures for navigation.
- **Export → PlaneToPart project** saves the editable design as a file. Back up important work this way before moving the HTML file, switching browsers or clearing storage. Local projects do not sync between devices. Undo history is per session.
- Open a project, STEP, STL, SVG or ASCII DXF from the project menu. **Insert into design** adds a file to your active project. **Recover previous version** opens the last saved nonempty geometry as a separate copy when the browser supports IndexedDB.
- Backups store repeated mesh geometry and STEP data once. Copies keep their own placements and feature settings. Use this version or newer to open a file with shared geometry. The maximum backup size is 80 MB. The reader also attempts to recover oversized older backups whose compact JSON fits this limit.
- STEP exchange and high-detail print jobs use a background worker where available. Cancel a job to return to the open design. If the browser blocks workers, the app displays a notice before it runs the job in the editor. A large STEP file may use a lighter preview, shown in Properties. The original surfaces remain available for STEP and higher-detail printing.
- Choose **3D import settings** in the project menu to choose how parts arrive. **File coordinates** keeps their positions. Open or insert multiple STEP and STL files in one selection to bring in an assembly. **Center on grid** shifts the whole set together and puts its lowest point at Z = 0. **Individual bodies** separates the solids in a STEP file so you can select, move, edit and export each one. **Group as one** keeps each file as one item. These settings are saved on the device.
- STEP and STL inputs must contain closed solids. Each file is limited to 16 MB and 150,000 display triangles. An assembly can contain up to 500 items within the project size limit. Positions come from each file. Component names, assembly constraints and part relationships from other CAD tools are not imported. STL parts stay as meshes.
- Text DXF import reads closed profiles in model space and groups open paths by layer. It expands nested blocks and repeated arrays with their rotations, scales, insert points and layer inheritance. Supported spline and ellipse entities become editable curves. Unweighted splines up to degree three keep their shape. Higher-degree and weighted curves can require an approximation. A review appears when supported shapes arrive alongside unsupported geometry or approximated curves. Inspect missing items before choosing **Import geometry**. External references are skipped. DXF export writes source outlines, cutters and visible paths in their local 2D coordinates. It omits construction guides. Supported arc bulges survive in closed profiles of up to 512 lines and circular arcs.
- Use **STEP** for CAD exchange, **STL** for a triangle mesh or **3MF** for a print package with separate named objects, body colors and millimeter units. Color handling varies by slicer. 3MF is export only, up to 500,000 triangles at a time.
- For **STL & 3MF** choose **Quick** to save the preview mesh. **Standard**, **Fine** and **Extra fine** rebuild surfaces with target tolerances of 0.02, 0.01 and 0.005 mm. **Custom tolerance** accepts 0.001 through 0.1 mm. A smaller number usually increases triangle count and build time. The requested meshing tolerance is not a guaranteed manufacturing accuracy. The limit is 500,000 triangles for these rebuilt meshes. An export selection containing a plain STL uses Quick. You can select an individual analytic body to use the other levels.
- For a file too large to reopen in PlaneToPart, the export dialog offers **Save project first** alongside the full-resolution STL or large STEP file. **Change export settings** lets you try a different mesh tolerance or select a single body.
- For DXF with multiple sketch orientations, choose one direction in **DXF profiles** or keep all. Each uses its own 2D coordinate system, so unrelated profiles may overlap. For a single planar cut across the actual material use **Measure → Section → DXF**.
- Smooth loft previews request 0.01 mm through 30 mm, then the largest extent divided by 3,000, capped at 0.1 mm. Sheets and Quick STL or 3MF use this preview. STEP reconstructs the loft from its sections.
- STL and 3MF writers check exact shared print coordinates, remove collapsed triangles and require consistently oriented, closed surfaces within each part. Inspect the sliced result before fabrication.
- The selector in Export lets you save all visible bodies, a picked group or one finished result as STEP, STL, 3MF or GLB. This also lets you save an analytic part as STEP when another part in the design is STL. Overlapping independent bodies remain independent until combined. Project backup always includes the whole design. Review dimensions and inspect the slicer preview before fabrication.
