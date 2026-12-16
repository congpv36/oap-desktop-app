import { resolve } from 'path'

import react from '@vitejs/plugin-react'
import { defineConfig, externalizeDepsPlugin } from 'electron-vite'

export default defineConfig({
  main: {
    plugins: [externalizeDepsPlugin()],
    resolve: {
      alias: {
        '@/utils': resolve('src/main/utils'),
        '@/browserWindows': resolve('src/main/browserWindows'),
        '@/worker': resolve('src/main/worker'),
        '@config': resolve('src/config'),
        '@db': resolve('src/db'),
        '@shared': resolve('src/shared')
      }
    }
  },
  preload: {
    plugins: [externalizeDepsPlugin()]
  },
  renderer: {
    assetsInclude: 'src/renderer/assets/**',
    resolve: {
      alias: {
        '@renderer': resolve('src/renderer/src'),
        '@shared': resolve('src/shared'),
        '@/hooks': resolve('src/renderer/src/hooks'),
        '@/assets': resolve('src/renderer/src/assets'),
        '@/store': resolve('src/renderer/src/store'),
        '@/components': resolve('src/renderer/src/components'),
        '@/lib': resolve('src/renderer/src/lib')
      }
    },
    plugins: [react()],
    server: {
      port: 5174,
      host: true
    },
    optimizeDeps: {
      exclude: [
        'node_modules/.cache',
        'chunk-MTDYGCFE.js',
        'chunk-KFEKTWHE.js',
        'chunk-T62427UU.js',
        'chunk-EB56G645.js',
        'chunk-CXVDXNMW.js',
        'chunk-NE2IJQC7.js',
        'chunk-3OL7OPAJ.js'
      ]
    }
  }
})
