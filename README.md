# PlaneToPart

PlaneToPart is a CAD editor for learning, designing and preparing parts for 3D printing. Start with a sketch, open an example, or review a draft made by an agent. Keep the editable project so you can change a dimension or a single body later, even offline.

[Open the web editor](https://build.planetopart.com/) · [Try the V8 lesson](https://build.planetopart.com/?demo=v8) · [Read the guide](docs/guide.md) · [Connect an agent](docs/agent-drafts.md)

![A bearing mount in PlaneToPart](docs/images/workspace.png)

## A first project

Open **Start with AI → Try without an agent** and choose the indexing dial. Explode it to find the shaft, then change the shaft diameter to 36 mm. The plate and ring bores follow the formula to 36.5 mm. You can inspect the clearance, keep the indicator as it is and save your version as a `.planetopart` file.

- **Learn by doing.** The controller, V8 and watch demos use the editor tools. Pause a demonstration to try a change. Follow the [camera exercise](app/examples/camera/Readme.txt) to practice editing a linked assembly.
- **Design for print.** Sketch a profile, extrude a solid and add holes or patterns. [Build a gear or fastener](docs/mechanical-parts.md), check for interference and export STL or 3MF. Check the result in your slicer before printing.
- **Work across tools.** Exchange solids through STEP and scenes through GLB. Sculpt a copy of a body, then save the editable model with its layers. Exchange formats preserve different subsets of the project.

## Run locally

Use Node.js 24 or newer, npm and a browser with WebGL 2. Start in the repository root.

```sh
cd app
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Open [the local editor](http://127.0.0.1:5173/). This build stores your library in the browser. Save a project file before clearing browser storage or changing origins. No account, hosted feedback service or AI subscription is required.

From `app/`, run `npm run standalone` for a single offline file at `standalone/index.html`, or `npm run build` for the web editor, workshop guides and local agent server in `dist/`. Use `npm run preview` to preview the built editor. A static file server alone does not implement the MCP endpoint.

## Connect an agent

With the development editor running, point a Streamable HTTP client at `http://127.0.0.1:5173/mcp`. For a client that starts a local process, run `node` with the absolute path to `app/scripts/agent-stdio.mjs` as its argument. If using another local port, set `PTP_EDITOR_URL` to the editor's base URL, including its trailing slash.

Try asking for a mounting plate with named width and thickness variables and four holes. Open the review link, inspect the operations and check dimensions before saving an editable copy. Your agent sees what you send it. Treat a link containing your design as a copy of that design. See [agent setup and examples](docs/agent-drafts.md).

## Test and contribute

From `app/`, run `npm test` for modeling and file exchange tests and `npm run test:mcp` for protocol tests. To try the demo checks with Chrome installed, keep the dev server running and use `node tests/example-demo.mjs http://127.0.0.1:5173/`. Helpful issues include the shortest steps to reproduce the problem, your browser and a small example you can share publicly. Leave out private models, account data and credentials.

The code in this repository covers the local editor, tutorials, example projects, MCP tools and development hosts for [macOS](macos/README.md), [Windows](windows/README.md), [Android and iOS](native/README.md). Hosted accounts, operational infrastructure and signed store builds are separate. See [how to regenerate the studio artwork](docs/rendering.md).

## License

PlaneToPart’s original code, documentation, example designs and illustrations are available under the [MIT License](LICENSE). Third-party software, fonts and artwork retain their own terms. Read [third-party credits](docs/third-party.md), the [full notices](THIRD-PARTY.txt) and [Open CASCADE relinking instructions](docs/relink.md) before distributing a build.
