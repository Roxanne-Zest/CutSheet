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
      name: 'app-name',
      transformIndexHtml: (html) => html.replaceAll('%APP_NAME%', APP_NAME),
    },
  ],
})
