// Bundles the Vercel API entry into a single CommonJS file at api/index.cjs.
// Vercel transpiles each file under api/ on its own, which cannot resolve this
// codebase's extensionless relative imports under Node's ESM loader; bundling
// our source and leaving npm packages external lets Vercel trace them instead.
import { build } from 'esbuild'

await build({
  entryPoints: ['server/vercel-entry.ts'],
  outfile: 'api/index.cjs',
  bundle: true,
  platform: 'node',
  format: 'cjs',
  target: 'node22',
  packages: 'external',
  logLevel: 'info',
})

console.log('[vercel] api/index.cjs built')
