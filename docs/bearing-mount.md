# Bearing mount through holes

Earlier sample projects placed the bottom of each 40 mm cutter at −2 mm. With the stock 18 mm collar, the center reached the end of the cut when the plate was 20 mm thick. A plate taller than 43 mm also separated the five-millimeter counterbores from the four mounting holes.

The center and the four mounting holes use **Through all**. The wider counterbores remain attached to the top of the base with a depth of 5 mm. Existing bearing demos with the original feature settings are repaired on load. Explicit blind depths, formula-driven projects and unrelated models retain their original parameters.

If you customized a cutter, select **Center bore** or **Mounting holes** in Items and check **Through all** in Properties. Leave it off for **Counterbores** to preserve the shallow seats.

## Pulling from either side

Select the flat plate and drag its arrow. When you pull the top, the collar and screw recesses move with that face. When you pull the underside, the collar and recesses stay in place. For example, pulling the underside of a 324 mm plate down by 109 mm gives a 433 mm plate with its top at the same level.

If the browser interrupts a drag or a second finger starts navigation, a message shows the original size. Drag again with one finger or enter the size next to the arrow. An edit that would cut away the entire body leaves the previous geometry and undo history intact.

## Regression check

At a plate height of 62 mm with a 23 mm collar, the same saved model before and after the upgrade looks like this.

| Earlier release | Through holes |
| --- | --- |
| ![Center and mounting holes covered](images/bearing-before.png) | ![Five holes through the bearing](images/bearing-after.png) |

From the app folder, run `node --test tests/bearing-heights.test.ts`. It checks for blocking surfaces through each opening, measures the recesses and verifies STEP volume after changing both heights. Run `npm run standalone` and `node tests/bearing-ui.mjs` for an editing session. After a web build, run `node tests/update.mjs` with the previous distribution folder to exercise a cached upgrade.

Run `node tests/face-release.mjs` after building the standalone editor to check cancellation, Escape, a late release over the arrow, undo, redo and the saved STL. Run `node tests/pull-errors.mjs` for a cut that would empty the body and a successful retry.
