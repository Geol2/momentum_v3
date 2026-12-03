import { defineConfig } from 'vite'
import { resolve } from 'node:path'
// 스토어 스크린샷용 임시 빌드(앱 번들과 별개)
export default defineConfig({
  root: resolve(import.meta.dirname),
  base: './',
  build: { outDir: '/tmp/momentum-shots', emptyOutDir: true, target: 'es2022' },
  logLevel: 'error',
})
