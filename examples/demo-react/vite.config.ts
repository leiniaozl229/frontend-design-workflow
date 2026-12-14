import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { viteSingleFile } from 'vite-plugin-singlefile'

export default defineConfig(({ mode }) => {
  const isDemo = mode === 'demo'
  return {
    base: './',
    plugins: [react(), ...(isDemo ? [viteSingleFile()] : [])],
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
