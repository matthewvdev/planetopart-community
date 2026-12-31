# Rebuild with a different solid modeling library

PlaneToPart uses Open CASCADE Technology through the single-threaded JavaScript bindings in replicad-opencascadejs. The library, its JavaScript loader and the compiled PlaneToPart editor can be separated. This kit lets you run the editor with a compatible modified library offline.

## Prepare the kit from source

If you already have a complete kit, skip to the next section. For a source checkout, use Node.js 24 or newer and start in the repository root.

```sh
cd app
npm ci
npm run build:relink
npm run collect:sources
```

The last command verifies five upstream archives against `app/scripts/geometry-sources.json`. It downloads missing archives unless you set `PTP_SOURCE_CACHE` to a directory that contains the matching files. Use the resulting `app/relink-kit` folder for the next steps.

## Try it

1. Use Node.js 24 or later. If the kit is archived, extract it in full. Open a terminal in the directory containing `editor.object`.
2. Run `node relink.mjs`. This combines the application object with the included library. The command refuses to overwrite an existing file.
3. Open `PlaneToPart-relinked.html` in a current desktop browser with WebGL 2. Use **Export → STEP** on the bearing mount, then open the exported file.
4. To use a different build, put its matching `replicad_single.js` and `replicad_single.wasm` files in a new folder named `custom`. Run `node relink.mjs custom MyEditor.html`. Open the new copy in a separate browser profile and use an exported project to test it.

With the complete kit, these steps run locally without additional packages. Use trusted builds. The JavaScript and WebAssembly will run with the editor’s permissions when you open the resulting page. A different file or browser can have its own local library. Export important projects before switching.

## Library build

The upstream build applies patches from `src/patches` in the bindings source. It uses replicad-opencascadejs 1.2.1, opencascade.js 3.1.0, Open CASCADE Technology 8.0.1 and Emscripten 6.0.5. Keep the single-threaded ABI, all required exports and the self-contained ES module factory. The linking script supplies the WebAssembly URL and adapts the module factory for both the editor and the classic worker. The relinking tool leaves the input library files unchanged.

The `sources` directory contains the pinned archives and `sources.json` with their exact revisions and SHA-256 digests. Extract them in separate directories. Keep the upstream license files and patches. The sources include dependencies used by the upstream build tools as well as code used in the editor. In the replicad source tree the build configuration is in `packages/replicad-opencascadejs/build-config`. The upstream package script `buildSingle` runs the binding tool on `custom_build_single.yml`. If you modify the C++ kernel, rebuild the binding tool with your modified sources before running its link step. Running the original prebuilt tool alone selects its embedded kernel.

### Reproduce the single-threaded library

After verifying the archives, extract the replicad source in a new workspace. Run the following in its `packages/replicad-opencascadejs/build-config` folder with Docker for Linux amd64. The command mounts only that build folder. Pre-fetch the pinned image before working offline.

```sh
image=ghcr.io/taucad/opencascade.js@sha256:d7bf97ada840afb0f0e0f6bba04b1b55dd0d276e1679a3e40c1431a2cf44900b
docker pull --platform linux/amd64 "$image"
docker run --rm --network none --platform linux/amd64 -v "$PWD:/src" "$image" link custom_build_single.yml
```

The output includes `replicad_single.js`, `replicad_single.wasm`, TypeScript declarations and a provenance file. This command links the prebuilt kernel in the image using the binding list and the six C++ wrappers in the source archive. Check the stock pair before trying a modification.

| File | SHA-256 for the original single-threaded build |
| --- | --- |
| `replicad_single.js` | `465b68c209b416396857fad30a6e33e7f5407907373cfe240c194af6d80c4a1d` |
| `replicad_single.wasm` | `a9335919fa64bfeaee3e241d3139ad134022682429c6688e20d8ca12093d33d9` |

A changed library will have different digests. To rebuild the underlying kernel, follow the toolchain build instructions from the extracted bindings source with its `DEPS.json`, `Dockerfile` and `src/patches`. Use a fresh build of the toolchain that includes your changes for the link step above.

The accompanying `THIRD-PARTY.txt` contains the LGPL 2.1 text, the OCCT exception and other third-party notices. You may modify the LGPL library, relink the application for your own use and reverse engineer it to debug those modifications. Choose a new output path when repeating the command.
