# Tool examples and Part builder

Try a tool on a sample part or make an editable organizer. The [local editor](guide.md) saves designs in your browser’s library. Export a PlaneToPart project before switching browsers or devices.

## What does this do?

Open **Tool help** beside the toolbar. Type a name such as **Chamfer**, **Fillet**, **Shell** or **Subtract**. The two views show the same starting geometry and what changes when you apply the tool. The example leaves the open design and its undo history alone.

![A cube before and after a chamfer, with a slider for the bevel size](images/tool-guide-chamfer.png)

- **Mouse** — Hover over a supported tool and choose **See before & after**.
- **Touch** — Press and hold a tool for about half a second. Swiping the toolbar still scrolls.
- **Keyboard** — Focus a tool and press **F1**. Press **Escape** to close the guide.
- **Search** — Open **Find tools and items** and select the question mark beside a command. When a command needs a selection, the guide explains how to start.

Compare **Chamfer** and **Fillet** on the reference cube. Drag the size slider. A chamfer creates a flat bevel. A fillet follows a smooth arc.

For a raised triangle, look up **Path**. Select a face, place three corners and tap the first point again. When the region fills, select the inside and pull it up. The [controller exercise](guide.md#turn-a-triangle-into-a-solid) walks through the same steps on a part.

## Make a tray with different slot widths

Finish the current edit and open **Builder** on the toolbar or **Part builder** in the project menu. Choose **Parts tray**. The starting tray measures 160 × 96 × 32 mm.

![Storage tray with three front compartments and two back compartments](images/part-builder-tray.png)

1. Switch to **Top**. Pick a row with three slots.
2. Enter **60** for the first opening and leave the other two widths blank. With two 2 mm walls and two 2 mm dividers, there are 152 mm for the openings. Each remaining slot gets 46 mm.
3. Drag a blue divider to adjust the two neighboring compartments. The outside dimensions stay fixed. Choose a different row to give it a different number of slots.
4. Switch to **3D** and check the shape. Choose **Create design** to keep the previous project and start a new one.
5. Open **Part builder** again. **Update bin** changes the current layout in one undo step. **Create copy** keeps both versions.

The width, depth and height are outside measurements. Slots use inside measurements. The floor and divider thicknesses are independent. You can type a value such as **3/4 in** in a length field. Clearing a slot size shares the available space among blank fields. Changing the number of rows redistributes their depths. A rectangular tray supports up to eight rows and eight slots per row.

## Try a round caddy

Choose **Round caddy**. Set the diameter, height, wall, floor and divider thickness. Switch to **Top** to drag a divider or type an angle. With four sectors, a first angle of 120° leaves 80° apiece for the other three if their fields are blank.

![Round organizer with adjustable radial dividers](images/part-builder-caddy.png)

If the dimensions do not fit, the panel explains what needs to change. You can correct them or use the offered adjustment when one is available. Close the panel with **Cancel** to discard the preview.

## Keep the design editable

Save a **PlaneToPart project** to retain the builder settings. The organizer uses ordinary solid features, so you can also edit the geometry directly. After a manual geometry edit, the builder can start another design from the original settings while preserving the edited one. A renamed or recolored feature keeps those changes when you update the layout.

Use **STL** or **3MF** for a slicer and **STEP** for exchange with other CAD software. Check sizes and wall thickness in your slicer for your own printer and material.

## Check this build locally

From `app` with Node.js 24 or newer, install the dependencies and run the builder checks.

```sh
npm ci
node --test tests/binPart.test.ts
npm run standalone
```

To test the examples in an installed Chrome browser, run `node tests/visual-tools.mjs chrome` after the standalone build. You can also run `node tests/visual-tools.mjs firefox` or `node tests/visual-tools.mjs webkit` with the corresponding Playwright browser installed.

The solid examples use a separate model cache and release the temporary solids after rendering. The builder validates the layout before committing a project. Its unit tests cover saved projects, changing slot sizes, radial angles, invalid dimensions, manual edits, and export round trips.
