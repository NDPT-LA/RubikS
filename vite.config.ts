import fs from 'node:fs'
import path from 'node:path'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

const ROOT_DIR = import.meta.dirname
const ORT_DIST_DIR = path.resolve(ROOT_DIR, 'node_modules/onnxruntime-web/dist')
const ORT_REQUIRED_FILES = [
  'ort-wasm-simd-threaded.mjs',
  'ort-wasm-simd-threaded.wasm',
  'ort-wasm-simd-threaded.jsep.mjs',
  'ort-wasm-simd-threaded.jsep.wasm',
]

/**
 * Serves onnxruntime-web WASM/JSEP runtime binaries at /ort-wasm/ in dev & preview,
 * and copies them into dist/ort-wasm/ on production build (keeps git clean of 40MB+ wasm blobs).
 */
function ortWasmPlugin(): Plugin {
  const serveOrtAsset = (reqUrl: string | undefined, res: import('node:http').ServerResponse, next: () => void) => {
    if (!reqUrl || !reqUrl.startsWith('/ort-wasm/')) return next()
    const cleanName = path.basename(reqUrl.split('?')[0])
    const filePath = path.join(ORT_DIST_DIR, cleanName)
    if (!cleanName.startsWith('ort-wasm') || !fs.existsSync(filePath)) return next()
    if (cleanName.endsWith('.wasm')) {
      res.setHeader('Content-Type', 'application/wasm')
    } else if (cleanName.endsWith('.mjs') || cleanName.endsWith('.js')) {
      res.setHeader('Content-Type', 'text/javascript; charset=utf-8')
    }
    res.setHeader('Cache-Control', 'public, max-age=86400')
    fs.createReadStream(filePath).pipe(res)
  }

  return {
    name: 'ort-wasm-serve-and-copy',
    configureServer(server) {
      server.middlewares.use((req, res, next) => serveOrtAsset(req.url, res, next))
    },
    configurePreviewServer(server) {
      server.middlewares.use((req, res, next) => serveOrtAsset(req.url, res, next))
    },
    closeBundle() {
      const outDir = path.resolve(ROOT_DIR, 'dist/ort-wasm')
      if (!fs.existsSync(path.resolve(ROOT_DIR, 'dist'))) return
      fs.mkdirSync(outDir, { recursive: true })
      for (const file of ORT_REQUIRED_FILES) {
        const src = path.join(ORT_DIST_DIR, file)
        if (fs.existsSync(src)) {
          fs.copyFileSync(src, path.join(outDir, file))
        }
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), ortWasmPlugin()],
  optimizeDeps: {
    exclude: ['onnxruntime-web'],
  },
  server: {
    host: true,
    port: 5173,
  },
})
