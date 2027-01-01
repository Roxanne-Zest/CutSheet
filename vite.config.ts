import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { APP_NAME } from './src/lib/app.ts'

// https://vite.dev/config/
export default defineConfig({
  // Keep shared helpers out of panel entry files. Otherwise a deferred
  // export can re-import a panel URL that previously failed to download.
  build: {
    rolldownOptions: {
      output: {
        // Keep the app shell (including React) above the lazy chunks. A retry
        // changes only their directory, so relative imports get fresh URLs
        // while ../../index-*.js continues to resolve to the running app.
        chunkFileNames: 'assets/tools/current/[name]-[hash].js',
        codeSplitting: {
          includeDependenciesRecursively: false,
          groups: [
            { name: 'sheetLayout', test: /[/\\]lib[/\\]sheetSizer\.ts$/ },
            { name: 'cutSettings', test: /[/\\]cutpath[/\\]types\.ts$/ },
            { name: 'journalLayout', test: /[/\\]src[/\\](types|lib[/\\](printItems|packer|packProject|raster))\.ts$/ },
          ],
        },
      },
    },
  },
  plugins: [
    react(),
    {
      name: 'tool-recovery',
      // Record the exact filenames for this build without preloading the tools.
      transformIndexHtml(_, { bundle }) {
        return Object.values(bundle ?? {}).flatMap(chunk => {
          if (chunk.type !== 'chunk' || !chunk.isDynamicEntry) return []
          const key = chunk.facadeModuleId?.includes('/pdfjs-dist/') ? 'pdfReader' : chunk.name
          const css = [...(chunk.viteMetadata?.importedCss ?? [])]
          return [{
            injectTo: 'head' as const,
            tag: 'meta',
            attrs: { name: 'module-' + key, content: [chunk.fileName, ...css].join(' ') },
          }]
        })
      },
      // Same internal rewrite as netlify.toml. No redirect to the failed URL.
      configurePreviewServer(server) {
        server.middlewares.use((req, _res, next) => {
          req.url = req.url?.replace(/^\/assets\/retry\/\d+\//, '/assets/tools/current/')
          next()
        })
      },
    },
    {
      name: 'app-name',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME.replaceAll('&', '&amp;')),
    },
  ],
})
