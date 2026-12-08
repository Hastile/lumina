// Run after npm run build. Pass an unpacked Lumina.exe to test the packaged build.
import assert from 'node:assert/strict'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { _electron as electron } from 'playwright'

const home = mkdtempSync(join(tmpdir(), 'lumina-graphic-layers-'))
const executablePath = process.argv[2] && resolve(process.argv[2])
const app = await electron.launch({
  ...(executablePath ? { executablePath } : { args: ['.'] }),
  env: { ...process.env, LUMINA_HOME: home, LUMINA_RECENT: join(home, 'recent.json') }
})
const page = await app.firstWindow()
page.setDefaultTimeout(10000)

try {
  await page.waitForFunction(() => window.__lumina?.get().connected, null, { timeout: 10000 })
  const { source, destination, shape } = await page.evaluate(async () => {
    const { engine } = window.__lumina
    await engine.exec('sequence.create')
    const source = await engine.exec('graphic.create_text', { text: 'source', at: '0s' })
    const destination = await engine.exec('graphic.create_text', { text: 'destination', at: '6s' })
    const shape = await engine.exec('graphic.add_shape', {
      clip_id: source.clip_id, shape: 'ellipse', fill: '#654321', rect: [400, 290, 600, 410]
    })
    return { source, destination, shape }
  })
  const layers = async (clipId, count) => {
    const handle = await page.waitForFunction(({ clipId, count }) => {
      const { doc } = window.__lumina.get()
      const sequence = doc.sequences[doc.active_sequence_id]
      const clip = Object.values(sequence.tracks).find((track) => track.clips[clipId])?.clips[clipId]
      return clip?.graphic.layers.length === count && clip.graphic.layers
    }, { clipId, count }, { timeout: 5000 })
    return handle.jsonValue()
  }
  const original = (await layers(source.clip_id, 2))[1]
  await page.locator(`.lm-stage [data-layer="${shape.layer_id}"] path`).click()
  await page.locator('.lm-stage .graphic-element').waitFor({ state: 'visible' })
  await page.keyboard.press('Control+x')
  assert.equal((await layers(source.clip_id, 1))[0].id, source.layer_id)
  await page.keyboard.press('Control+x')
  assert.equal((await layers(source.clip_id, 1))[0].id, source.layer_id)

  await page.evaluate((id) => window.__lumina.set({ selectedClips: [id], focusedPanel: 'timeline' }), destination.clip_id)
  await page.keyboard.press('Control+v')
  const pasted = (await layers(destination.clip_id, 2))[1]
  assert.notEqual(pasted.id, original.id)
  assert.deepEqual(pasted, { ...original, id: pasted.id })

  await page.locator('[data-tab-panel-id="effectControls"]').click()
  await page.locator(`.lm-glayers [data-glayer="${destination.layer_id}"] .name`).click()
  await page.keyboard.press('Control+x')
  assert.equal((await layers(destination.clip_id, 1))[0].id, pasted.id)
  await page.keyboard.press('Control+z')
  assert.equal((await layers(destination.clip_id, 2))[0].id, destination.layer_id)

  await page.locator('[data-tab-panel-id="properties"]').click()
  await page.locator(`.lm-props [data-glayer="${pasted.id}"]`).click()
  await page.keyboard.press('Delete')
  assert.equal((await layers(destination.clip_id, 1))[0].id, destination.layer_id)
  console.log('Layer edits passed in Program Monitor, Effect Controls, and Properties.')
} finally {
  await page.evaluate((path) => window.__lumina.engine.call('project.save', { path }), join(home, 'test.lumina')).catch(() => {})
  await app.close()
}
