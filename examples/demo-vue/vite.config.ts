import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ mode }) => {
  const isDemo = mode === 'demo'
  return {
    base: './',
    plugins: [vue(), ...(isDemo ? [viteSingleFile()] : [])],
    build: isDemo
      ? {
          outDir: 'dist-demo',
          cssCodeSplit: false,
          assetsInlineLimit: 100 * 1024 * 1024,
          sourcemap: false,
          rollupOptions: { output: { inlineDynamicImports: true } },
        }
      : { outDir: 'dist' },
  }
})
