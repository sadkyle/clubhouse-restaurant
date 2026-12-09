// After the Vite build: copy the tools that are their own pages into dist/.
//   T's Tables (../floorplans) gets the hub's login gate added to the copy; its source is never changed.
//   Inventory (../inventory) and Wine Menu (../winemenu) sign in through the hub on their own.
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const copy = name => {
  const src = resolve(here, '../..', name), out = resolve(here, '../dist', name)
  if (!existsSync(resolve(src, 'index.html'))) throw new Error(`${name} source not found at ${src}`)
  cpSync(src, out, { recursive: true, filter: p => !/[\\/](supabase|sql)([\\/]|$)/.test(p.slice(src.length)) })
  return out
}

const fp = copy('floorplans')
const file = resolve(fp, 'index.html')
const html = readFileSync(file, 'utf8')
const m = html.match(/<head[^>]*>/i)
if (!m) throw new Error('Floor Plans index.html has no <head>')
writeFileSync(file, html.replace(m[0], m[0] + '\n<script src="/floorplans-gate.js"></script>'))
copy('inventory')
copy('winemenu')
console.log('Floor Plans, Inventory and Wine Menu copied into dist')
