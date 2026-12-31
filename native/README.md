# Local mobile editor

Generate iOS and Android projects from the editor's web build and the pinned Capacitor packages. Exports go through the system share sheet. Save a project copy outside the app before removing it or changing identifiers.

## Development build

Use Node.js 24 or newer. Start at the repository root.

    cd app
    npm ci
    npm run build
    cd ../native
    npm ci

Choose a unique app identifier and display name in capacitor.config.json before the first generation. The sample uses org.example.planetopart.local. Existing generated projects keep their own identifiers.

- For iOS, run npm run ios on a Mac with Xcode. Resolve the Swift packages, then run the App target on a simulator. For devices, configure your own development team in Xcode.
- For Android, run npm run android with Android Studio and its SDK installed. Sync Gradle and select a device or emulator.
- To update a project without launching the IDE, run npm run sync -- ios or npm run sync -- android. Rebuild app/dist and sync again after editor changes.

The generator uses the platform templates on first creation. It restricts Android's file provider to the export cache and adds the included development privacy manifest to the iOS target. Later syncs preserve custom native edits. Existing projects may need manual privacy manifest updates.

## Artwork and local files

The generated projects keep the default launcher and splash assets. To generate replacements from an image you can use, set PLANETOPART_ICON to the path of a square PNG before the first sync. On a later sync, also set PLANETOPART_REFRESH_ICONS=1 to overwrite those assets.

The repository omits generated platform trees, IDE state, Gradle launchers and binaries, store assets and signing data. The generated ios/ and android/ directories are ignored by Git. Back up native customizations separately before regenerating.

## Checks

From native/, run npm test. The bridge test imports app/src/nativeSave.ts. The generation test creates temporary projects and checks plugin wiring, privacy resources, generated artwork and repeat syncs. These tests use a fixture. They do not produce device builds.

On a real device, check launch without connectivity, file sharing, project reopening, orientation changes, touch interactions and local persistence. The generator bundles whatever is in app/dist. Use the local editor configuration and review generated permissions, plugin behavior and privacy declarations for your build. The default Android template may request internet permission.
