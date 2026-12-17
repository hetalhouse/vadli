// Every file the package manifest points at must exist after a build (main, module, types, exports, files). Run by CI after
// `npm run build`; it caught `import '@hetalhouse/vadli/style'` pointing at a dist/vadli.css the build never wrote.
// Usage: node scripts/check-package.mjs [packageDir]   (default: the repo root)
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const dir = resolve(process.argv[2] ?? '.')
const pkg = JSON.parse(readFileSync(join(dir, 'package.json'), 'utf8'))
const paths = new Set()
const walk = (v) => {
  if (typeof v === 'string') paths.add(v)
  else if (v && typeof v === 'object') Object.values(v).forEach(walk)
}
for (const k of ['main', 'module', 'types', 'typings']) if (pkg[k]) paths.add(pkg[k])
walk(pkg.exports)
for (const f of pkg.files ?? []) paths.add(f)

const missing = [...paths].filter((p) => !p.includes('*') && !existsSync(join(dir, p)))
if (missing.length) {
  console.error(`${pkg.name}: the manifest points at files that do not exist:\n  ${missing.join('\n  ')}`)
  process.exit(1)
}
console.log(`${pkg.name}: all ${paths.size} manifest paths exist`)
