/**
 * Shape check, run outside the browser.
 *
 *   npm run check:shapes
 *
 * A drawing and a highlight keep their own points next to their box. This
 * moves, resizes, duplicates and undoes them through the real store, then
 * looks at where the page and the saved PDF put the mark.
 */
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { build } from 'esbuild'
import { PDFArray, PDFDocument, decodePDFRawStream } from 'pdf-lib'

globalThis.localStorage = { getItem: () => null, setItem() {} }
globalThis.window = Object.assign(new EventTarget(), { setTimeout: () => 0 })
globalThis.document = Object.assign(new EventTarget(), {
  hidden: false,
  createElement: () => ({ getContext: () => null }), // the canvas that measures text, not needed here
})

const cache = join(process.cwd(), 'node_modules', '.cache')
mkdirSync(cache, { recursive: true })
const outfile = join(cache, 'pdfstudio-shapes.mjs')
await build({
  stdin: {
    contents: `
      export { useStore } from './src/lib/store'
      export { exportPdf } from './src/lib/export'
      export { movedBy } from './src/lib/geometry'
      export { hitTest } from './src/lib/hit'
      import { createElement } from 'react'
      import { renderToStaticMarkup } from 'react-dom/server'
      import { ObjectView } from './src/components/ObjectView'
      export const paint = obj => renderToStaticMarkup(createElement(ObjectView, { obj, zoom: 1 }))
    `,
    resolveDir: process.cwd(), loader: 'tsx',
  },
  bundle: true, format: 'esm', platform: 'node', outfile, logLevel: 'error', jsx: 'automatic',
  external: ['pdf-lib', 'react', 'react-dom'],
  define: { 'import.meta.env.DEV': 'false' },
  plugins: [{
    name: 'stand-in-pdf-reader',
    setup(b) {
      b.onResolve({ filter: /^\.\/pdf$/ }, () => ({ path: 'pdf', namespace: 'stand-in' }))
      b.onLoad({ filter: /.*/, namespace: 'stand-in' }, () => ({ contents: 'export const loadPdf = async () => { throw new Error() }' }))
    },
  }],
})
const { useStore, exportPdf, movedBy, hitTest, paint } = await import(pathToFileURL(outfile).href)

const ink = () => ({
  id: 'ink', kind: 'draw', page: 1, rect: { x: 10, y: 20, w: 40, h: 20 }, rotation: 0, opacity: 1,
  strokes: [[{ x: 10, y: 20 }, { x: 50, y: 40 }]], color: '#d63b2f', width: 2, mode: 'pen',
})
const markup = () => ({
  id: 'mark', kind: 'highlight', page: 1, rect: { x: 10, y: 60, w: 100, h: 30 }, rotation: 0, opacity: 1,
  color: '#ffe14d', style: 'underline',
  rects: [{ x: 10, y: 60, w: 100, h: 10 }, { x: 10, y: 80, w: 50, h: 10 }],
})
const box = () => ({ id: 'box', kind: 'whiteout', page: 1, rect: { x: 1, y: 2, w: 3, h: 4 }, rotation: 0, opacity: 1, color: '#ffffff' })

const store = () => useStore.getState()
const get = id => store().objects.find(o => o.id === id)
const start = () => useStore.setState({ objects: [ink(), markup(), box()], past: [], future: [], pending: null, selection: [] })

/** the lines the exporter wrote, in page space (y down) on a 200 x 200 page */
async function savedLines(objects) {
  const doc = await PDFDocument.create()
  doc.addPage([200, 200])
  const page = { index: 1, width: 200, height: 200, rotation: 0, userRotation: 0, transform: [1, 0, 0, -1, 0, 200] }
  const { bytes } = await exportPdf(await doc.save(), [page], objects)
  const saved = await PDFDocument.load(bytes)
  const contents = saved.getPage(0).node.Contents()
  const streams = contents instanceof PDFArray ? contents.asArray().map(ref => saved.context.lookup(ref)) : [contents]
  const text = streams.map(s => new TextDecoder('latin1').decode(decodePDFRawStream(s).decode())).join('\n')
  return [...text.matchAll(/(\S+) (\S+) m\s+(\S+) (\S+) l/g)]
    .map(([, x1, y1, x2, y2]) => [+x1, 200 - y1, +x2, 200 - y2].map(v => Math.round(v * 10) / 10))
}

test('a dragged drawing takes its strokes along, on the page and in the saved PDF', async () => {
  start()
  assert.deepEqual(await savedLines([get('ink')]), [[10, 20, 50, 40]])
  store().begin()
  store().update('ink', { rect: { x: 60, y: 70, w: 40, h: 20 } })
  store().update('ink', { rect: { x: 110, y: 120, w: 40, h: 20 } })
  store().commit()
  assert.deepEqual(get('ink').strokes, [[{ x: 110, y: 120 }, { x: 150, y: 140 }]])
  assert.match(paint(get('ink')), /left:110px;top:120px.*viewBox="110 120 40 20".*points="110,120 150,140"/)
  assert.deepEqual(await savedLines([get('ink')]), [[110, 120, 150, 140]])
  assert.equal(hitTest(store().objects, 1, { x: 130, y: 130 })?.id, 'ink')
  assert.equal(hitTest(store().objects, 1, { x: 30, y: 30 }), null)

  store().undo()
  assert.deepEqual(get('ink'), ink())
  store().redo()
  assert.deepEqual(get('ink').strokes, [[{ x: 110, y: 120 }, { x: 150, y: 140 }]])
})

test('a resized drawing and a resized highlight fill their new box', async () => {
  start()
  store().update('ink', { rect: { x: 10, y: 20, w: 80, h: 10 } })
  assert.deepEqual(get('ink').strokes, [[{ x: 10, y: 20 }, { x: 90, y: 30 }]])
  store().update('mark', { rect: { x: 20, y: 60, w: 50, h: 60 } })
  assert.deepEqual(get('mark').rects, [{ x: 20, y: 60, w: 50, h: 20 }, { x: 20, y: 100, w: 25, h: 20 }])
})

test('every line of a moved highlight moves', async () => {
  start()
  const before = await savedLines([get('mark')])
  assert.deepEqual(before, [[10, 69.4, 110, 69.4], [10, 89.4, 60, 89.4]])
  store().update('mark', { rect: { x: 30, y: 65, w: 100, h: 30 } })
  assert.deepEqual(get('mark').rects, [{ x: 30, y: 65, w: 100, h: 10 }, { x: 30, y: 85, w: 50, h: 10 }])
  assert.deepEqual(await savedLines([get('mark')]), before.map(([a, b, c, d]) => [a + 20, b + 5, c + 20, d + 5]))
})

test('a duplicate lands beside the original and shares nothing with it', () => {
  start()
  store().duplicate(['ink', 'mark', 'box'])
  const [i, m, b] = store().objects.slice(3)
  assert.deepEqual(i.strokes, [[{ x: 22, y: 32 }, { x: 62, y: 52 }]])
  assert.deepEqual(m.rects.map(r => [r.x, r.y]), [[22, 72], [22, 92]])
  assert.deepEqual(b.rect, { x: 13, y: 14, w: 3, h: 4 })
  assert.deepEqual(store().objects.slice(0, 3), [ink(), markup(), box()])
})

test('a nudge moves the points, and other changes leave them alone', () => {
  const nudged = movedBy(ink(), 1, -10)
  assert.deepEqual([nudged.rect, nudged.strokes], [{ x: 11, y: 10, w: 40, h: 20 }, [[{ x: 11, y: 10 }, { x: 51, y: 30 }]]])
  start()
  store().update('ink', { color: '#000000', rotation: 30 })
  assert.deepEqual(get('ink'), { ...ink(), color: '#000000', rotation: 30 })
})

test('a box with no width or height still moves', () => {
  const flat = { ...ink(), rect: { x: 10, y: 20, w: 40, h: 0 }, strokes: [[{ x: 10, y: 20 }, { x: 50, y: 20 }]] }
  assert.deepEqual(movedBy(flat, 5, 5).strokes, [[{ x: 15, y: 25 }, { x: 55, y: 25 }]])
})
