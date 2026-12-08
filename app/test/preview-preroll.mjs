// Regression: the Program monitor must never show a half-loaded caption/texture frame.
// Run after npm run build with node test/preview-preroll.mjs.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'
import { PNG } from 'pngjs'

const work = mkdtempSync(join(tmpdir(), 'lumina-preview-preroll-'))
function writeStill(name, color) {
  const png = new PNG({ width: 320, height: 180 })
  for (let i = 0; i < png.data.length; i += 4) png.data.set([...color, 255], i)
  const path = join(work, name)
  writeFileSync(path, PNG.sync.write(png))
  return path
}
const red = writeStill('red.png', [200, 15, 15])
const blue = writeStill('delayed-blue.png', [15, 15, 200])
const app = await electron.launch({
  args: ['.'], timeout: 15000,
  env: { ...process.env, LUMINA_HOME: work, LUMINA_CACHE: join(work, 'cache'), LUMINA_RECENT: join(work, 'recent.json') }
})

let page
try {
  page = await app.firstWindow({ timeout: 15000 })
  page.on('pageerror', (err) => console.error(err))
  await page.waitForFunction(() => window.__lumina?.get().connected, null, { timeout: 15000 })
  await page.evaluate(async ({ red, blue }) => {
    const { engine } = window.__lumina
    window.__luminaGLScale = 1
    window.previewTest = { imageRequested: false, captionRequested: false, images: [], graphics: [] }
    const imageGate = new Promise((resolve) => { window.previewTest.releaseImage = resolve })
    const captionGate = new Promise((resolve) => { window.previewTest.releaseCaption = resolve })
    const fetch = window.fetch.bind(window)
    window.fetch = async (url, ...args) => {
      window.previewTest.images.push(String(url))
      if (String(url).includes('delayed-blue.png')) {
        window.previewTest.imageRequested = true
        await imageGate
      }
      return fetch(url, ...args)
    }
    const call = engine.call.bind(engine)
    engine.call = async (method, params) => {
      if (method === 'render.graphic') window.previewTest.graphics.push(params.graphic.layers.map((l) => l.text))
      if (method === 'render.graphic' && params.graphic.layers.some((l) => l.text === 'COLD CAPTION')) {
        window.previewTest.captionRequested = true
        await captionGate
      }
      return call(method, params)
    }
    const { media_ids: [base, incoming] } = await engine.exec('media.import', { paths: [red, blue] })
    const seq = await engine.exec('sequence.create', { name: 'Preroll', settings: { width: 320, height: 180, fps_num: 30, fps_den: 1 } })
    await engine.exec('clip.place', { media_id: base, at: '0s', source_out: '5s', video_track_id: seq.video_tracks[0] })
    await engine.exec('clip.place', { media_id: incoming, at: '1s', source_out: '3s', video_track_id: seq.video_tracks[1] })
    const caption = await engine.exec('caption.add_track', {
      name: 'Captions', style: { font_family: 'Arial', font_size: 28, color: '#ffffff', opacity: 100,
        position: [160, 70], box: null, align: 'center', scale: 100, rotation: 0, tracking: 0 }
    })
    await engine.exec('caption.add', { track_id: caption.track_id, at: '1s', duration: '3s', text: 'COLD CAPTION' })
    await engine.exec('sequence.set_playhead', { time: '0s' })
    window.previewTest.readFrame = () => {
      const canvas = document.querySelector('canvas[data-gl]')
      if (!canvas || canvas.width !== 320 || canvas.height !== 180) return null
      const gl = canvas.getContext('webgl2')
      const pixels = new Uint8Array(canvas.width * canvas.height * 4)
      gl.readPixels(0, 0, canvas.width, canvas.height, gl.RGBA, gl.UNSIGNED_BYTE, pixels)
      let caption = false
      for (let i = 0; i < pixels.length; i += 4) {
        if (pixels[i] > 120 && pixels[i + 1] > 120 && pixels[i + 2] > 120) { caption = true; break }
      }
      return { color: pixels[0] > 150 ? 'red' : pixels[2] > 150 ? 'blue' : 'other', caption }
    }
  }, { red, blue })

  const options = { timeout: 8000 }
  await page.waitForFunction(() => window.previewTest.readFrame()?.color === 'red', null, options)
  await page.waitForFunction(() => window.previewTest.imageRequested && window.previewTest.captionRequested, null, options)
  await page.evaluate(() => {
    const test = window.previewTest
    test.frames = []
    const sample = () => {
      if (window.__lumina.get().playing !== 'program') return
      test.frames.push(test.readFrame())
      requestAnimationFrame(sample)
    }
    window.__lumina.play('program')
    requestAnimationFrame(sample)
  })
  await page.waitForFunction(() => window.__lumina.get().programTime >= 1.15 * 254016000000, null, options)
  await page.evaluate(() => window.previewTest.releaseImage())
  await page.waitForFunction(() => window.__lumina.get().programTime >= 1.45 * 254016000000, null, options)
  assert.deepEqual(await page.evaluate(() => window.previewTest.readFrame()), { color: 'red', caption: false })
  await page.evaluate(() => window.previewTest.releaseCaption())
  await page.waitForFunction(() => {
    const f = window.previewTest.readFrame()
    return f?.color === 'blue' && f.caption
  }, null, options)
  await page.waitForFunction(() => {
    const f = window.previewTest.readFrame()
    return window.__lumina.get().programTime > 4.1 * 254016000000 && f?.color === 'red' && !f.caption
  }, null, options)
  const frames = await page.evaluate(() => {
    window.__lumina.stop()
    return window.previewTest.frames
  })
  assert.ok(frames.some((f) => f?.color === 'blue' && f.caption))
  assert.ok(frames.every((f) => f?.color === 'red' && !f.caption || f?.color === 'blue' && f.caption))
  console.log(`PASS: ${frames.length} live frames showed only complete composites, including the cold cut.`)
} catch (err) {
  console.error(await page?.evaluate(() => ({
    imageRequested: window.previewTest?.imageRequested, captionRequested: window.previewTest?.captionRequested,
    images: window.previewTest?.images, graphics: window.previewTest?.graphics,
    time: window.__lumina?.get().programTime, frame: window.previewTest?.readFrame?.(),
    state: window.__lumina?.get().playing, gl: !!document.querySelector('canvas[data-gl]'),
    frames: Object.fromEntries(Object.entries(Object.groupBy(window.previewTest?.frames ?? [], (frame) => JSON.stringify(frame))).map(([k, v]) => [k, v.length])),
  })).catch(() => null))
  throw err
} finally {
  await page?.evaluate(() => window.__lumina?.engine.call('project.close_all', { discard: true })).catch(() => {})
  await app.close()
}
