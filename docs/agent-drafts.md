# Work with an agent in PlaneToPart

Use the agent to get a first version. Use PlaneToPart to decide which dimensions should drive the design, how the parts fit and what you want to change by hand. You can keep the editable project after the chat ends. The local editor works on its own. You can try the sample below before setting up an agent.

## Try it in five minutes

1. Open **Start with AI → Try without an agent** on Home. On a phone, **Try a sample** opens the same dial directly. This works without connecting an agent. You can also start the **Fit a larger shaft** workshop in **Learn → Workshops**.
2. Choose **Explode**. Select the mounting plate, bearing ring, dial shaft and inlaid indicator in turn. Each part has its own operations. Choose **Assemble** to put the view back together.
3. Predict the bore size if the shaft grows from 30 to 36 mm. Change the **Shaft** formula to `36 mm` and choose **Rebuild preview**. With 0.25 mm on each side, both holes need a diameter of 36.5 mm.
4. Choose **Open editable copy**. Choose **Variables → Compare values** to try up to six alternatives and inspect the 3D results. Save a separate project copy or apply one value. Use **Undo** to compare. The indicator keeps its own dimensions.
5. Save a **PlaneToPart project**. Reopen the `.planetopart` file from **Open file**. Keep it for the feature history, named formulas and editable sculpt surfaces.

To keep an offline editor, run `npm run standalone` in `app` after installing the dependencies, then open `app/standalone/index.html` in a browser with WebGL 2. Your local server and the standalone editor use separate browser storage. Export a project file before switching between them or clearing browser data.

## Change a design after the chat ends

1. Choose **Open file** and select the [32 mm pocket camera](../app/examples/camera/Camera-32.planetopart). Keep the original. Select the faceplate and find **Faceplate opening**. What other openings need to change when the barrel gets wider?
2. Change **Barrel** to `36 mm` in **Variables**. One formula, `Barrel + 2 * Clearance`, drives the housing, faceplate and three rings. At 0.2 mm clearance on each side the openings should measure 36.4 mm.
3. Choose **Variables → Compare values** and try 28, 32 and 40 mm. Under **Check a fit**, choose **Main housing** and **Lens barrel**, set a 0.2 mm minimum gap and measure every option. Compare the results with the [clearance table](../app/examples/camera/Clearances.csv).
4. Save the edited project. For a team review, give a colleague the editable copy and the required clearance. Ask them to verify the fit after a second resize and explain which parts stayed the same.

The [camera exercise](../app/examples/camera/Readme.txt) includes two editable projects, two agent recipes and a pair of measurement tables. Open a `.draft.json` recipe to inspect the construction steps, or use the `.planetopart` project to edit the feature history directly.

## Check what your agent proposed

For the indexing dial, open **Variables → Compare values**. Try shafts of 24, 36 and 42 mm, one value per line. Select **Compare options → Check a fit**. Choose the mounting plate and dial shaft with a 0.25 mm minimum gap. Select **Measure every option**. The same gap remains at each size. Save the CSV if a teammate needs the numbers.

For a counterexample, compare fixed **Bore** values of 29.8, 30 and 30.5 with the original 30 mm shaft. Use the same fit check. Inspect the red overlap at 29.8 and the contact at 30. Leave the options unapplied to keep the formula linked. The calculation covers the selected pair of solids. It cannot establish real-world performance.

## Read a draft like a worked example

Select **How it’s built** in the preview. Use the arrows or jump to any operation. A part’s feature list opens its steps directly. **Before** and **After** use the real model. Blue faces show the surfaces created by a cut or join. The volume change is an estimate from the local mesh.

On the indexing dial, step 2 cuts four counterbores. Turn the model and compare the flat seats with the holes below them. At step 3, read the formula for **Bore**. Jump to **Bearing bore** at step 5. Both use the same formula, so changing the gap changes two holes. A new body can move separately. A cut or join belongs to an existing body.

**Draft** returns to the preview. **Edit in full copy** keeps the entire history and selects the feature you were studying. A workshop starts at the feature needed for its own assignment. The walkthrough needs no agent or connection once the draft is open.

## Connect a client

In a terminal, start the editor from the repository root with Node.js 24 or newer. Run `npm ci` on first setup or when the lockfile changes.

```sh
cd app
npm ci
npm run dev -- --host 127.0.0.1 --port 5173 --strictPort
```

Keep the editor running while you open review links. Choose one of the two local transports below.

### Streamable HTTP

The development server also serves MCP at `http://127.0.0.1:5173/mcp`. Open [agent setup](http://127.0.0.1:5173/?connect=1) or choose **Project menu → Connect agent**. Choose **Test server**. The test checks the five tools and requests a sample dial with a 36 mm shaft. It sends no part of your project. Choose **Review test dial** and look for a 36.5 mm bore. Change **Shaft** to 40, rebuild and check for 40.5 mm.

| Client | Setup on the same computer |
| --- | --- |
| Claude Code | `claude mcp add --transport http planetopart http://127.0.0.1:5173/mcp` |
| Codex | `codex mcp add planetopart --url http://127.0.0.1:5173/mcp` |
| Other local clients | Choose Streamable HTTP, name the server `planetopart` and paste `http://127.0.0.1:5173/mcp`. |

Reconnect the client to load the tools. A remote agent cannot reach this computer’s loopback address. If you choose to use the hosted service, configure `https://build.planetopart.com/mcp` instead. That service processes the arguments your client sends.

### Standard input and output

For a client that launches a local process, use the following command with `app` as the working directory.

```sh
npm run mcp --silent
```

The process waits for one JSON-RPC message per line and writes replies to standard output. It does not start a web server. The [stdio script](../app/scripts/agent-stdio.mjs) runs without network access or project files. Your agent may still contact its provider.

For clients using an `mcpServers` configuration, point Node directly at that script. Replace the sample path with the absolute path to your checkout.

```json
{
  "mcpServers": {
    "planetopart": {
      "command": "node",
      "args": ["/absolute/path/to/repository/app/scripts/agent-stdio.mjs"]
    }
  }
}
```

The script defaults to `http://127.0.0.1:5173/` for review links. To use a different editor, set `PTP_EDITOR_URL` to its loopback or HTTPS address with a trailing slash and no query or fragment. You can also choose **Paste a draft** in another installation and paste the entire link. The editor decodes the fragment locally.

## Ask for a model

> Use PlaneToPart to make the indexing dial. Keep the plate, bearing, dial and indicator as separate bodies. Drive both bores with Shaft + 2 * Gap. Set Shaft to 30 mm and Gap to 0.25 mm. Give me the complete review link and tell me which dimension I should change first.

> Use the pebble example as a starting point for a handheld speaker. Keep the case, grille and knob separate. Put the carve and smoothing strokes on separate layers called Grip and Finish. Keep the pockets as CAD cuts so I can adjust them by hand. Give me the review link and a model JSON file.

Clients that support [MCP Apps](https://modelcontextprotocol.io/extensions/apps/overview) can show a small parts list in the conversation. Expand a body to inspect operations. **Review in 3D** asks the host to open the link. **Show link** works when the host declines. A plain MCP client receives the same structured data and URL.

### Shape a speaker grip after the chat

Ask for the speaker sample. Select the hand-shaped shell in the review and open an editable copy. Choose **Sculpt → Layers**. The mirrored carve and smoothing are two editable layers. Lower the carve to 65% and toggle the eye to compare. Choose **Add layer**, name it **Thumb rest** and make a short stroke with **Raise**. Try **Check fit** to see both pocket cuts and inspect the grille and knob. Apply the sculpt and save a `.planetopart` file. Open **Edit sculpt** to revisit those layers later.

For a scene with all the finished objects and cuts, choose **Export → GLB scene**. To adjust a single surface using shape keys in Blender, choose **Layers → Save sculpt GLB**. The second option includes hidden layers and leaves out later CAD cuts and neighboring parts. Keep your native project for assembly changes.

A `form` accepts a `strokes` list. Use an optional `layer` name of up to 40 characters per stroke. Adjacent strokes with the same name share a layer. Use at most seven groups when naming layers. Longer unnamed sequences combine the last groups into **Finishing marks**. A stroke that does not move the surface creates no layer. Saved layers represent surface changes. Use the original draft JSON to change stroke directions or their order.

### Choose how the result enters a project

- **Open editable copy** starts a separate project after review. A link never changes a saved drawing on its own.
- **Insert into current** adds the parts at their current coordinates in a single undoable edit. Pick this for additional components. Names and identifiers are kept separate when they collide.
- **Compare variables** appears when a draft has different formulas for named variables already in the open design. Select only those you want. Inspect the rebuilt local assembly, including dependent dimensions on other parts. Choose **Before** and **After**, then **Apply selected formulas**. Undo restores the previous values. A note identifies formula inputs that the revision would drop. A matching name alone cannot tell you whether two dimensions mean the same thing.
- **Save project** keeps the reviewed drawing without opening it. **Save JSON** keeps the original editable recipe. Long chat links can be shortened by a messaging client. Ask for the model as a `.draft.json` file and open it from Home, or paste the complete JSON.

To use a draft with an existing project, open the project first and paste the draft from its **Connect agent** panel. Finish active tools and lessons first. Exit isolation for variable comparison. The comparison only applies selected formulas. It cannot replace the current feature history or import a new body. New variables need to exist locally if the formula uses them. Check dependent features and verify fit after making the change.

### Send the minimum useful context

Open **Connect agent → Copy from this design**. Choose bodies and inspect the text. Recipes include supported operations and required variables. **Measurements only** includes body names, world bounds and approximate volumes, useful for requesting a mating part. A section view still describes the whole selected body. Imported geometry, post-Combine histories and hand-sculpted meshes may offer measurements only. Keep the original project.

The connector cannot read or delete your saved designs. The HTTP server processes the tool arguments that the client sends. A link carries the recipe in its fragment, either as a versioned starter plus formula changes or a full model. Anyone who receives that link can read the design. The browser removes it from the address bar after opening. Chat transcripts, browser history, clipboard managers and network providers have their own retention rules. Treat model JSON, project files and review links as shareable copies. Check team policy before sending any of them. Local stdio keeps processing local to the connector and leaves the agent's data handling unchanged.

## Tool reference

| Tool | Expected input and result |
| --- | --- |
| `list_examples` | An empty object returns all five starters and their variables. |
| `create_example` | Supply `example` as `dial`, `flange`, `tray`, `lamp` or `pebble`. Optional `variables` replace formulas by name. |
| `create_model` | Supply `model` as an object. The response includes `reviewUrl`, parts, operations, evaluated variables and a linked-dimension count. |
| `inspect_model` | Supply `draft` as a string containing a complete review URL, fragment or recipe JSON. Returns the recipe and dimensions. No URL is fetched. |
| `revise_model` | Supply `draft`. Use `variables` to change formulas, `addVariables` to define inputs and `removeVariables` for unused names. Use `replace` for full feature definitions, `append` for new features and `remove` for IDs. Returns an independent link and `revision` with changed variables, features and affected body IDs. |

`create_model` accepts the following example. In the editor, either paste the entire JSON or paste just the model inside it.

```json
{
  "model": {
    "name": "Two-part spacing study",
    "units": "mm",
    "variables": [
      {"name":"Pin","formula":"8 mm"},
      {"name":"Gap","formula":"0.2 mm"},
      {"name":"Bore","formula":"Pin + 2 * Gap"}
    ],
    "features": [
      {"id":"plate","name":"Plate","shape":"box","width":52,"depth":30,"height":5,"corner":4,"color":"#9bb1cc"},
      {"id":"socket","name":"Guide bore","shape":"hole","body":"plate","diameter":"Bore"},
      {"id":"pin","name":"Sliding pin","shape":"cylinder","diameter":"Pin","height":17,"color":"#3363d1"}
    ]
  }
}
```

Give each feature a stable ID and plain name. Use `op: "new"` for an independent body. Set `body` to the earlier root ID when using `join`, `cut` or `intersect`. A hole cuts its target by default. Local X and Y locate the center. Z locates the base. `onTopOf` follows an earlier flat feature instead of a fixed Z. XY extrudes toward +Z, XZ toward −Y and YZ toward +X.

| Shape | Useful inputs |
| --- | --- |
| `box` | `width`, `depth`, `height`, optional `corner`. A shell uses `wall` and `open`. |
| `cylinder` | `diameter` and `height`. Boxes and cylinders accept supported chamfer and fillet settings under `edge`. |
| `hole` | `body` and `diameter`. Omit height for a through cut. Supply a depth with `height` for a blind cut. Optional `grid` or `boltCircle` and `recess` support mounting patterns. |
| `profile` | Three to 64 ordered `[x,y]` points in a simple closed outline, plus height. A supported new profile, box or cylinder can use `revolve` instead of height. |
| `loft` | Two to six numeric `sections` with increasing Z. Use diameter or width and depth in each. The first starts at the origin. Edit profiles with **Loft**. |
| `form` | Start from `sphere`, `pebble`, `cushion` or `egg`. Numeric dimensions and optional brush strokes produce an editable mesh. Each stroke uses a mode, a direction from the center and a radius. Grab also needs a displacement vector. |

Use the tool input schema for exact fields and [the starter recipes](../app/src/agent/templates.ts) for full examples. Keep one request within 96 KiB and one model within 32 KiB. The editor accepts up to 32 named variables, 64 features, 32 independent bodies, 144 expanded operations, five sculpted forms and three lofts per recipe. Preview checks run locally on a mesh and limit the number of exact mesh intersections. Review any missed cuts, disconnected material, overlaps or unchecked pairs. These checks do not certify engineering tolerances or suitability for manufacturing.

For solid exchange, export STEP where supported. For sculpted meshes, save the native project and export GLB, STL or 3MF. A report or exchange file cannot carry the complete PlaneToPart editing history.
