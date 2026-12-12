import { build } from 'esbuild'
import { copyFile, mkdir, writeFile } from 'node:fs/promises'
import { resolve } from 'node:path'

const root = resolve(import.meta.dirname, '..')
const output = resolve(root, 'src/public/studio')
await mkdir(output, { recursive: true })
await Promise.all([
  copyFile(resolve(root, 'studio/index.html'), resolve(output, 'index.html')),
  build({
    absWorkingDir: root, entryPoints: ['studio/studio.jsx'], outdir: output,
    write: false, bundle: true, minify: true, jsx: 'automatic', target: 'es2022', charset: 'utf8',
    define: { 'process.env.NODE_ENV': '"production"' }
  }).then(result => Promise.all(result.outputFiles.map(file =>
    writeFile(file.path, file.text.replace(/\r?\n/g, '\r\n')))))
])
