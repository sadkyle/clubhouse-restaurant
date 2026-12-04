// After the Vite build: copy T's Tables (../floorplans) into dist/floorplans/ and add the hub's login gate
// to the copy. The floorplans source itself is never changed.
import { cpSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { resolve, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'

const here = dirname(fileURLToPath(import.meta.url))
const src = resolve(here, '../../floorplans')
const out = resolve(here, '../dist/floorplans')
if (!existsSync(resolve(src, 'index.html'))) throw new Error(`Floor Plans source not found at ${src}`)
cpSync(src, out, { recursive: true })
const file = resolve(out, 'index.html')
const html = readFileSync(file, 'utf8')
const m = html.match(/<head[^>]*>/i)
if (!m) throw new Error('Floor Plans index.html has no <head>')
writeFileSync(file, html.replace(m[0], m[0] + '\n<script src="/floorplans-gate.js"></script>'))
console.log('Floor Plans copied to dist/floorplans with the hub gate')
