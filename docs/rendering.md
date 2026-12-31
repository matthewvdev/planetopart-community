### Rebuild the studio and watch illustrations

Use Node.js 24 or newer with the locked packages installed in app/ and native/. The script uses the editor's CAD kernel and the mobile project's Sharp dependency. No browser, external artwork, rendering service or GPU is required.

From the repository root, run these commands.

    cd native
    npm ci
    cd ../app
    npm ci
    node scripts/render-studio.mjs

The script writes six transparent 960 × 480 WebP files under src/studio/ and the 780 × 605 mechanical watch card at examples/cards/11-Watch.jpg. Pass a directory as the first argument to render a separate proof set without replacing the checked-in files.

The bearing mount comes from sample() in src/model.ts. The gear pair, key tag, parts tray and spacer use the final steps in src/guidedBuilds.ts. The practice bracket uses an inline feature list with a 24 mm bore. The watch uses the CAD geometry and material colors from examples/files/11-Watch.planetopart. If you change the framing of the bearing, gear pair or bracket, check the drafting overlays in src/StudioHome.tsx.
