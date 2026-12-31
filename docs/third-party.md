# Third-party software and artwork

The [MIT license](../LICENSE) covers the PlaneToPart contributors’ original code, documentation, example designs and illustrations. Third-party software, fonts and artwork retain their own terms. The editor displays notices under **Help → Software and font licenses**. The same texts are in [THIRD-PARTY.txt](../THIRD-PARTY.txt).

## Solid modeling and STEP

PlaneToPart uses a modified build of **Open CASCADE Technology 8.0.1** for precision solids and STEP exchange. OCCT is provided under LGPL 2.1 with the [OCCT exception](OCCT_LGPL_EXCEPTION.txt) and [OCCT copyright notices](OCCT-COPYRIGHT.txt). The exception concerns object code incorporating header material. The separate [replicad-opencascadejs 1.2.1 package](https://www.npmjs.com/package/replicad-opencascadejs/v/1.2.1) declares LGPL-2.1-only. The higher-level replicad package has its own MIT license.

The package’s [single-threaded build script](https://github.com/sgenoud/replicad/blob/5e4ad9bb5a35bb9ae0571e91c25fa1897ba0570c/packages/replicad-opencascadejs/package.json) selects opencascade.js 3.1.0. Its [dependency manifest](https://github.com/taucad/opencascade.js/blob/341fa789f49ce73db76a0209d89ae518cc64a52d/DEPS.json) identifies the OCCT revision, RapidJSON, FreeType and Emscripten 6.0.5. The stock single-threaded WASM has SHA-256 `a9335919fa64bfeaee3e241d3139ad134022682429c6688e20d8ca12093d33d9`. The editor shares that asset with its worker. The build adapts the loader's asset URL. Upstream applies [patches to OCCT and its build tools](https://github.com/taucad/opencascade.js/tree/341fa789f49ce73db76a0209d89ae518cc64a52d/src/patches). Keep that directory with the matching source and build scripts.

From `app`, run `npm ci`, `npm run build:relink` and `npm run collect:sources`. The last step downloads pinned upstream source archives and verifies their digests. Inspect the [source manifest](../app/scripts/geometry-sources.json). The [relinking instructions](relink.md) explain how to use the separate, compiled application object with a modified, ABI-compatible library. The standard and modified library must each have their own matching loader and WASM.

Before distributing a build, check [LGPL 2.1, particularly sections 4 and 6](LICENSE_LGPL_21.txt). Supply the appropriate notices, matching library source, configuration and build scripts. Make the complete matching kit accessible with the specific release. Keep the ability to modify and relink the library for personal use and reverse engineer to debug such changes. Test replacement on each platform and review store signing restrictions separately. The source references alone do not establish compliance for a particular binary.

## Other software

- The [editor](../app/package-lock.json) and [mobile host](../native/package-lock.json) pin JavaScript dependencies. Production modules include React, Three.js, Lucide, Manifold, HarfBuzz, opentype.js, fflate and Capacitor.
- The Android host uses AndroidX. Keep any generated build tools with their own notices. Check the final Android and Apple dependency graphs and bundled notices again before signing.
- The [nine sketch fonts](../app/src/fonts/LICENSES.txt) use the SIL Open Font License 1.1 or Apache 2.0. Playfair Display carries a reserved name. Keep its font tables intact and follow the [OFL web font guidance](https://openfontlicense.org/webfonts-and-reserved-font-names/) when repacking. The interface uses Inter. Custom user fonts and private designs are outside this repository.
- The example designs and drawing exercises belong to the project. The DXF interoperability fixture was generated from test geometry with [ezdxf](https://github.com/mozman/ezdxf). The tutorial is a silent screen recording of the editor with captions.
- Recheck notices, library source revisions, font names and generated artwork whenever replacing a dependency or asset.
