// Run after npm run build with node test/preview-audio.mjs.
import assert from 'node:assert/strict'
import { mkdtempSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { _electron as electron } from 'playwright'

const work = mkdtempSync(join(tmpdir(), 'lumina-preview-audio-'))
const path = join(work, 'tone.wav')
const rate = 48000
const samples = 6 * rate
const wav = Buffer.alloc(44 + samples * 2)
wav.write('RIFF', 0)
wav.writeUInt32LE(wav.length - 8, 4)
wav.write('WAVEfmt ', 8)
wav.writeUInt32LE(16, 16)
wav.writeUInt16LE(1, 20)
wav.writeUInt16LE(1, 22)
wav.writeUInt32LE(rate, 24)
wav.writeUInt32LE(rate * 2, 28)
wav.writeUInt16LE(2, 32)
wav.writeUInt16LE(16, 34)
wav.write('data', 36)
wav.writeUInt32LE(samples * 2, 40)
for (let i = 0; i < samples; i++) wav.writeInt16LE(Math.round(8000 * Math.sin(2 * Math.PI * 440 * i / rate)), 44 + i * 2)
writeFileSync(path, wav)

const app = await electron.launch({
  args: ['.', '--mute-audio'], timeout: 15000,
  env: { ...process.env, LUMINA_HOME: work, LUMINA_CACHE: join(work, 'cache'), LUMINA_RECENT: join(work, 'recent.json') }
})
let page
try {
  page = await app.firstWindow({ timeout: 15000 })
  page.on('pageerror', (err) => console.error(err))
  const options = { timeout: 15000 }
  await page.waitForFunction(() => window.__lumina?.get().connected, null, options)
  await page.evaluate(async (path) => {
    const { engine } = window.__lumina
    const fetch = window.fetch.bind(window)
    const coldMedia = new Promise((resolve) => { window.releaseAudio = resolve })
    window.fetch = async (url, ...args) => {
      if (String(url).includes('tone.wav')) await coldMedia
      return fetch(url, ...args)
    }
    const { media_ids: [media_id] } = await engine.exec('media.import', { paths: [path] })
    const seq = await engine.exec('sequence.create', { name: 'Audio preroll' })
    await engine.exec('clip.place', { media_id, at: '0s', audio_track_id: seq.audio_tracks[0] })
    window.__lumina.play('program')
  }, path)
  const early = await page.evaluate(async () => {
    await new Promise((resolve) => setTimeout(resolve, 200))
    const at = window.__lumina.get().programTime
    window.releaseAudio()
    return at
  })
  assert.equal(early, 0, 'The playback clock must wait for the initial audio')
  await page.waitForFunction(() => window.__lumina.get().programTime > 0.6 * 254016000000, null, options)
  const result = await page.evaluate(() => {
    const { audio } = window.__lumina
    const before = audio.stats.late
    if (audio.levels().master[0] < 0.1) throw new Error('The test tone did not reach the master')
    // Simulate a long renderer task during sustained audio, such as a busy cut.
    const deadline = performance.now() + 1250
    while (performance.now() < deadline) { /* Web Audio must keep playing */ }
    return { before, level: audio.levels().master[0] }
  })
  await page.waitForFunction(() => window.__lumina.get().programTime > 2.5 * 254016000000, null, options)
  const late = await page.evaluate(() => window.__lumina.audio.stats.late)
  assert.ok(result.level > 0.1, `Audio went silent during the renderer stall (level ${result.level})`)
  assert.equal(result.before, 0, 'Initial audio must start without skipping samples')
  assert.equal(late, result.before, 'Audio must not skip samples when the renderer resumes')
  console.log('Preview audio survives delayed startup and a 1.25s renderer stall')
} finally {
  await page?.evaluate(() => window.__lumina?.engine.call('project.close_all', { discard: true })).catch(() => {})
  await app.close()
}
