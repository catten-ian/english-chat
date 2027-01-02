import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { lexicon, notice } from '../../packages/learning/lexicon.mjs'

export default defineConfig({
  define: { 'process.env.NODE_ENV': JSON.stringify('production'), __VOCAB_FORMS__: JSON.stringify(lexicon) },
  plugins: [vue(), {
    name: 'vocabulary-license',
    generateBundle(_, files) {
      const chunk = files['vocabulary.js']
      chunk.code = notice + '\n' + chunk.code
    }
  }],
  build: {
    outDir: '../../js/cards',
    emptyOutDir: true,
    // The app serves JavaScript modules through its static .js allowlist.
    rollupOptions: { output: { chunkFileNames: '[name]-[hash].js' } },
    lib: { entry: { browser:'src/features/fsrs/index.ts', vocabulary:'src/features/vocabulary/index.ts', translation:'src/features/translation/index.ts', reading:'src/features/reading/index.ts' },
      formats: ['es'], fileName: (_, name) => name + '.js' }
  }
})
