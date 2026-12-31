# Local macOS editor

This host opens a self-contained editor page in WKWebView on macOS 13 or newer. It uses an example bundle identifier and a separate local sandbox. Export designs as .planetopart files to move them between installations.

## Build

With Xcode selected and Node.js 24 or newer installed, run these commands from the repository root.

    cd app
    npm ci
    npm run standalone
    cd ..
    bash macos/build.sh

The script reads app/standalone/index.html, the root THIRD-PARTY.txt and the three license texts in docs/. It creates a fresh build directory under macos/build/ and prints the path of PlaneToPart Local.app. It compiles for Apple silicon and Intel and applies an ad hoc signature for local sandbox testing. It uses no certificate or signing profile.

## Scope and checks

The host permits the bundled document and its inline CAD resources. It has no outgoing network entitlement. Project import, export and native menus use the editor's existing desktop bridge. It includes no agent server. Run the repository's local MCP service separately when needed.

The sample omits product icons, hosted account and support links, release archives and the former fixture-driven app check. Help → Third-Party Notices loads the bundled text. Before distributing a modified build, review its identifiers, sandbox settings, privacy declarations, component notices and matching library source.

For a manual check, start offline, draw and extrude a sketch, save a project through the file picker, then reopen it from Finder. Try both a project import and a model export. Relaunch to confirm the local library persists.
