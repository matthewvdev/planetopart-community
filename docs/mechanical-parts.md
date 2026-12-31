# Build a gear pair and fit hardware

Open **Builder** on the toolbar or **Part builder** in the project menu. Use **Find tools** to go straight to **Spur gears** or **Metric hardware**. Tap the question mark beside a search result for a visual explanation.

## Try the gears

![A blue 20-tooth driver and gold 40-tooth driven gear in Part builder](images/gear-builder.png)

1. Choose **Gears** and **Gear pair**. The blue gear has 20 teeth, the gold one has 40 and their centers are 45 mm apart.
2. Choose **Motion**. Drag the slider or press play. Two turns of the blue gear give the gold gear one turn in the opposite direction. The dashed circles show where the gears would roll together.
3. Back in **3D**, try 24 driver teeth and the **2:1** preset. With module 1.5 the center distance becomes 54 mm. The preset sets the driven tooth count. Enter dimensions in millimeters or try `1/4 in` for the bore.
4. Choose **New design** and **Create design** to keep your current project. Reopen the builder with either gear selected to change both together. Use **Undo** to restore their previous dimensions.

The module sets the tooth size. Shaft spacing is the module times half the sum of both tooth counts. A zero bore gives a solid center. The face width sets the thickness. Backlash adds clearance along the pitch circle. The profile uses straight segments to approximate an involute and the relief near each tooth root. Motion shows the tooth ratio and direction. It does not simulate loads, friction or manufacturing tolerances.

### Check the gear positions

Open **Measure** on the new design and check the distance between the bore centers. For the original 20-tooth and 40-tooth pair, expect 45 mm. For the 24-tooth and 48-tooth pair, expect 54 mm. If you change either gear, recheck the shaft spacing and both bores before exporting.

For a three-body example with pins, the [gear stand generator](../app/scripts/gear-example.mjs) defines a base and two gears. Each pin is 0.5 mm narrower than its bore, giving 0.25 mm radial clearance. The optional local example commands below create editable copies.

## Fit screws to the bearing mount

![Socket cap screws inserted into all four holes of the bearing mount](images/hardware-builder.png)

1. In the original **Bearing mount**, open **Builder** and choose **Hardware**. Pick **Socket cap screw** and **M8** with a 16 mm shank.
2. Choose **All 4 holes** or one location. **Assembly** shows the parts in place. **3D** isolates one fastener.
3. Choose **Insert hardware**. Each screw is a separate solid. Select one and reopen **Hardware settings** to change the set. **Check interference** can identify overlapping bodies.
4. Check how far the heads project from the plate. An 8 mm head in a 5 mm recess extends 3 mm above it. To export the mount alone, hide the screws in **Items** and choose the visible bodies in **Export**.

For a new hole choose **Simple** or **Counterbore** in the hole tool. Select a metric size and **Close**, **Normal** or **Loose** clearance. Type a dimension to switch to custom dimensions. For a supported finished hole select **Fit hardware**. You can also select a flat face or a complete circular rim, or use coordinates. The hole detector skips countersinks and missing material. Automatic placement uses the current seat position. Moving the host later leaves the inserted bodies in place.

The nine sizes run from M2 through M12. Socket screws, hex bolts, hex nuts and washers are simplified fit models. Threads, tolerance classes and small edge finishes are omitted. Verify the dimensions of the hardware you intend to use.

## Keep settings editable

Save the **.planetopart** project to retain the builder settings. STEP transfers the solids and STL or 3MF transfers mesh geometry. If you make a manual geometry edit or attach dependent features, the builder protects that work by offering a copy instead of regenerating over it. Renaming a body or changing its color preserves its builder settings.

## Generate the two optional examples

With Node.js 24 or newer and the dependencies installed, run these commands from `app`. They create new files in that directory and stop if the destination file already exists.

```sh
node --input-type=module -e "import { writeFileSync } from 'node:fs'; import { gearExample } from './scripts/gear-example.mjs'; writeFileSync('Gear-stand.planetopart', JSON.stringify(gearExample()), { flag: 'wx' })"
node --input-type=module -e "import { writeFileSync } from 'node:fs'; import { fastenerExample } from './scripts/fastener-example.mjs'; writeFileSync('Bolted-mount.planetopart', JSON.stringify(fastenerExample()), { flag: 'wx' })"
```

Choose **Open file** to inspect the generated gear stand or the [bearing mount with screws](../app/scripts/fastener-example.mjs). The pins stay in their original positions if you resize the gears. Use **Check interference** after changing the spacing.
