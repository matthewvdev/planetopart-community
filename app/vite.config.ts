import { agentPreview } from './scripts/agent-preview.mjs'
import { libraryId } from './scripts/library.mjs'
import { defineConfig, type Plugin } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'
// Share one OpenCascade WASM asset between the workbench and inline worker.
// In a standalone file this avoids a second embedded copy of the 23 MB kernel.
function kernelURL(worker: boolean, linkable: boolean): Plugin {
  return {
    name: 'planetopart-kernel-url',
    enforce: 'pre',
    transform(code, id) {
      if (!id.endsWith('/replicad-opencascadejs/dist/replicad_single.js')) return
      const lookup = '(new URL("replicad_single.wasm",import.meta.url)).href'
      if (linkable) {
        // Keep the LGPL components out of the application object. Leave a
        // call site in each runtime for the offline relinking tool instead.
        const factory = worker ? '__PTP_WORKER_FACTORY__' : '__PTP_MAIN_FACTORY__'
        const asset = worker ? 'globalThis.planeToPartOC' : 'cadWasm'
        return (
          (worker ? '' : "import cadWasm from 'replicad-opencascadejs/wasm?url'\n") +
          'export default options => ' +
          factory +
          '({...options, locateFile: () => ' +
          asset +
          '})'
        )
      }
      if (!code.includes(lookup))
        throw Error('Check OpenCascade WASM asset lookup after updating dependencies.')
      return (
        (worker ? '' : "import cadWasm from 'replicad-opencascadejs/wasm?url'\n") +
        code.replace(lookup, worker ? 'globalThis.planeToPartOC' : 'cadWasm')
      )
    },
  }
}

export default defineConfig(({ mode }) => ({
  base: './',
  define: { __PTP_LIBRARY_ID__: JSON.stringify(libraryId) },
  optimizeDeps: { exclude: ['replicad-opencascadejs', 'manifold-3d', 'harfbuzzjs'] },
  worker: {
    // Standalone file previews have an opaque origin. Classic blob workers
    // work there, while module workers can fail before evaluating any code.
    format: 'iife',
    plugins: () => [kernelURL(true, mode === 'link-object')],
    rolldownOptions: { output: { codeSplitting: false } },
  },
  plugins: [
    agentPreview,
    kernelURL(false, mode === 'link-object'),
    react(),
    ...(['standalone', 'link-object'].includes(mode) ? [viteSingleFile()] : []),
  ],
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 1800,
    outDir: mode === 'link-object' ? 'link-object' : mode === 'standalone' ? 'standalone' : 'dist',
  },
}))
