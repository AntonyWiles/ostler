// Serves the phone app's real screens (App.tsx and src/) in a browser through react-native-web,
// for the Google Play screenshots. Native modules and the Google/sync code are swapped for the
// stand-ins in stubs/; the database is sql.js running the desktop's own migrations.
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

const here = path.dirname(fileURLToPath(import.meta.url))
const mobile = path.resolve(here, '..')
const repo = path.resolve(mobile, '..')
const stub = (name) => path.join(here, 'stubs', name)

// App modules replaced by file, matched on their path under mobile/.
const replaced = {
  'src/google/account.ts': stub('app-modules.ts'),
  'src/google/drive.ts': stub('app-modules.ts'),
  'src/sync/phone-sync.ts': stub('app-modules.ts'),
  'src/sync/phone-pairing.ts': stub('app-modules.ts'),
  'src/sync/phone-sync-runtime.ts': stub('app-modules.ts')
}

const extensions = ['.web.tsx', '.web.ts', '.web.js', '.tsx', '.ts', '.mjs', '.js', '.jsx', '.json']

export default defineConfig({
  root: here,
  logLevel: 'warn',
  plugins: [
    {
      name: 'phone-stubs',
      enforce: 'pre',
      async resolveId(source, importer, options) {
        if (!importer || !source.startsWith('.')) return null
        const resolved = await this.resolve(source, importer, { ...options, skipSelf: true })
        if (!resolved) return null
        const relative = path.relative(mobile, resolved.id).replace(/\\/g, '/')
        return replaced[relative] ?? null
      }
    },
    react()
  ],
  define: {
    __DEV__: 'false',
    global: 'globalThis',
    'process.env.EXPO_OS': '"android"'
  },
  resolve: {
    extensions,
    dedupe: ['react', 'react-dom', 'react-native-web'],
    alias: [
      { find: /^react-native$/, replacement: stub('react-native.ts') },
      { find: /^@shared\/(.*)$/, replacement: path.join(repo, 'src', 'shared') + '/$1' },
      { find: /^@op-engineering\/op-sqlite$/, replacement: stub('op-sqlite.ts') },
      { find: /^expo-secure-store$/, replacement: stub('native.ts') },
      { find: /^expo-status-bar$/, replacement: stub('native.ts') },
      { find: /^@react-native\/assets-registry\/registry$/, replacement: stub('native.ts') },
      { find: /^react-native-quick-crypto$/, replacement: stub('native.ts') },
      { find: /^uuid$/, replacement: path.join(mobile, 'shims', 'uuid.ts') },
      { find: /^node:.*$/, replacement: stub('empty.ts') },
      { find: /^electron$/, replacement: stub('empty.ts') }
    ]
  },
  optimizeDeps: {
    include: ['react-native-web', 'react-native-svg', 'sql.js'],
    esbuildOptions: { resolveExtensions: extensions, loader: { '.js': 'jsx' } }
  },
  server: { fs: { allow: [repo] } }
})
