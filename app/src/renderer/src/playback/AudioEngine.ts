// Program monitor audio: every clip scheduled sample-accurately on one Web Audio
// clock (decoded by mediabunny), and that clock drives playback. This is how an
// editor keeps cuts clean: a clip's sound starts exactly at its cut, with no
// element warming up and no playback-rate nudging to chase the picture (which
// time-stretches the sound and makes cuts lurch). The picture follows the audio
// output, so they stay in sync without either one correcting the other.

import { ALL_FORMATS, AudioBufferSink, Input, UrlSource } from 'mediabunny'
import { TICKS_PER_SECOND } from '../util/time'

const LEAD = 0.06 // s to queue the first samples once the initial decoders are ready
// Web Audio plays the queue even while the renderer is busy with a Program cut.
const AHEAD = 2.5 // seconds on the output clock, independent of shuttle speed
const STARTUP_TIMEOUT = 750 // ms; an unreadable clip must not block playback

type Decodable = { sink: AudioBufferSink }
const opened = new Map<string, Promise<Decodable | null>>()
const status = new Map<string, 'pending' | 'ok' | 'fail'>()

function openAudio(url: string): Promise<Decodable | null> {
  let p = opened.get(url)
  if (!p) {
    status.set(url, 'pending')
    p = (async () => {
      try {
        const input = new Input({ source: new UrlSource(url), formats: ALL_FORMATS })
        const track = await input.getPrimaryAudioTrack()
        if (!track || !(await track.canDecode())) return null
        return { sink: new AudioBufferSink(track) }
      } catch (err) {
        console.warn('[lumina] Web Audio path unavailable, using <audio>:', url, err)
        return null
      }
    })().then((d) => {
      status.set(url, d ? 'ok' : 'fail')
      return d
    })
    opened.set(url, p)
  }
  return p
}

/** What the Program monitor asks to hear: one clip, its sequence span (crossfade handles
 * included) and its gain now. Times are ticks. */
export type AudioVoice = {
  key: string
  url: string
  start: number // the clip's start (source_in maps here)
  sourceIn: number
  speed: number
  span: [number, number]
  pre: number // Audio Gain, linear (before the effects)
  fx: AudioFx[] // the clip's enabled audio effects, in stack order
  gain: number // Volume (crossfades included), linear
  track: string
}

export type AudioFx = { type: string; params: Record<string, number> }

const dbg = (db: number) => Math.pow(10, db / 20)
const makeupDb = (threshold: number, ratio: number) => -0.6 * threshold * (1 - 1 / ratio)

/** Web Audio nodes for a clip's audio effects, between ``input`` and ``output`` (the export runs the
 * same maths through ffmpeg: engine/lumina/audio_fx.py). Returns the nodes to disconnect later. */
export function buildFx(ctx: BaseAudioContext, fx: AudioFx[], input: AudioNode, output: AudioNode): AudioNode[] {
  const made: AudioNode[] = []
  let at = input
  const add = (n: AudioNode) => {
    at.connect(n)
    made.push(n)
    at = n
  }
  for (const e of fx) {
    const p = e.params
    if (e.type === 'parametric_eq') {
      for (const [type, f, g, q] of [['lowshelf', p.low_freq, p.low_gain, 1], ['peaking', p.mid_freq, p.mid_gain, p.mid_q], ['highshelf', p.high_freq, p.high_gain, 1]] as const) {
        if (Math.abs(g) < 1e-9) continue
        const b = ctx.createBiquadFilter()
        b.type = type
        b.frequency.value = Math.min(f, ctx.sampleRate / 2 * 0.999)
        b.gain.value = g
        b.Q.value = q
        add(b)
      }
    } else if (e.type === 'compressor' || e.type === 'hard_limiter') {
      const limiter = e.type === 'hard_limiter'
      if (limiter && p.input_boost) {
        const boost = ctx.createGain()
        boost.gain.value = dbg(p.input_boost)
        add(boost)
      }
      const c = ctx.createDynamicsCompressor()
      const threshold = limiter ? p.max_amplitude : p.threshold
      const ratio = limiter ? 20 : p.ratio
      c.threshold.value = threshold
      c.ratio.value = ratio
      c.knee.value = 0
      c.attack.value = limiter ? 0.001 : Math.max(0, p.attack) / 1000
      c.release.value = limiter ? 0.05 : Math.max(0.01, p.release) / 1000
      add(c)
      const out = ctx.createGain()
      out.gain.value = dbg((limiter ? 0 : p.output_gain) - makeupDb(threshold, ratio))
      add(out)
    }
  }
  at.connect(output)
  return made
}

/** The Audio Track Mixer: per-track effect inserts, fader and pan, and the Mix fader (linear gains, pan -1..1). */
export type AudioMix = { tracks: { id: string; gain: number; pan: number; fx?: AudioFx[] }[]; master: number }

type Bus = { input: GainNode; fxNodes: AudioNode[]; fxKey: string; gain: GainNode; pan: StereoPannerNode; meter: Meter }
type Meter = { l: AnalyserNode; r: AnalyserNode }

const SCRUB = 0.09 // s of sound per scrub step (Premiere plays about a frame plus its tail)

type Live = { v: AudioVoice; input: GainNode; fxNodes: AudioNode[]; fxKey: string; gain: GainNode; nodes: Set<AudioBufferSourceNode>; stopped: boolean }
type Session = { t0: number; c0: number; rate: number; ready: Promise<void>; begin: () => void; synced: boolean }

class AudioEngine {
  private ctx: AudioContext | null = null
  private session: Session | null = null
  private voices = new Map<string, Live>()
  private last = -Infinity
  private buses = new Map<string, Bus>()
  private master: { gain: GainNode; meter: Meter } | null = null
  private mixState: AudioMix = { tracks: [], master: 1 }
  private scrubbing: { at: number; nodes: AudioBufferSourceNode[] } | null = null
  /** Diagnostics for tests: buffers scheduled, and those that had to join late (an audible skip). */
  stats = { nodes: 0, late: 0, scrubs: 0 }

  /** Whether a clip's media plays through Web Audio ('fail': use an <audio> element). */
  status(url: string): 'pending' | 'ok' | 'fail' {
    if (!status.has(url)) void openAudio(url)
    return status.get(url)!
  }

  private context(): AudioContext {
    if (!this.ctx) this.ctx = new AudioContext({ latencyHint: 'interactive' })
    if (this.ctx.state === 'suspended') void this.ctx.resume()
    return this.ctx
  }

  private meter(ctx: AudioContext, from: AudioNode): Meter {
    const split = ctx.createChannelSplitter(2)
    from.connect(split)
    const mk = () => {
      const a = ctx.createAnalyser()
      a.fftSize = 2048
      return a
    }
    const m = { l: mk(), r: mk() }
    split.connect(m.l, 0)
    split.connect(m.r, 1)
    return m
  }

  /** Track bus: effect inserts -> fader -> pan -> Mix fader -> output, metered after pan (like the mixer's meters). */
  private bus(id: string): Bus {
    const ctx = this.context()
    if (!this.master) {
      const gain = ctx.createGain()
      gain.gain.value = this.mixState.master
      gain.connect(ctx.destination)
      this.master = { gain, meter: this.meter(ctx, gain) }
    }
    let b = this.buses.get(id)
    if (!b) {
      const input = ctx.createGain()
      const gain = ctx.createGain()
      const pan = ctx.createStereoPanner()
      const t = this.mixState.tracks.find((x) => x.id === id)
      gain.gain.value = t?.gain ?? 1
      pan.pan.value = t?.pan ?? 0
      const fx = t?.fx ?? []
      const fxNodes = buildFx(ctx, fx, input, gain)
      gain.connect(pan)
      pan.connect(this.master.gain)
      b = { input, fxNodes, fxKey: JSON.stringify(fx), gain, pan, meter: this.meter(ctx, pan) }
      this.buses.set(id, b)
    }
    return b
  }

  /** Mixer state (track faders, pans, Mix fader); applied smoothly to the live buses. */
  mix(m: AudioMix): void {
    this.mixState = m
    const ctx = this.ctx
    if (!ctx) return
    for (const t of m.tracks) {
      const b = this.buses.get(t.id)
      if (!b) continue
      b.gain.gain.setTargetAtTime(t.gain, ctx.currentTime, 0.01)
      b.pan.pan.setTargetAtTime(t.pan, ctx.currentTime, 0.01)
      const key = JSON.stringify(t.fx ?? [])
      if (key !== b.fxKey) {
        // track effects edited: rewire the inserts in place
        b.input.disconnect()
        for (const n of b.fxNodes) n.disconnect()
        b.fxNodes = buildFx(ctx, t.fx ?? [], b.input, b.gain)
        b.fxKey = key
      }
    }
    this.master?.gain.gain.setTargetAtTime(m.master, ctx.currentTime, 0.01)
  }

  /** Peak levels (linear, 0..) of the last ~40 ms: the Mix and every track that has played. */
  levels(): { master: [number, number]; tracks: Record<string, [number, number]> } {
    const buf = new Float32Array(2048)
    const peak = (a: AnalyserNode) => {
      a.getFloatTimeDomainData(buf)
      let p = 0
      for (let i = 0; i < buf.length; i++) p = Math.max(p, Math.abs(buf[i]))
      return p
    }
    const tracks: Record<string, [number, number]> = {}
    for (const [id, b] of this.buses) tracks[id] = [peak(b.meter.l), peak(b.meter.r)]
    return { master: this.master ? [peak(this.master.meter.l), peak(this.master.meter.r)] : [0, 0], tracks }
  }

  /** Paused playhead moved (scrubbing, arrow keys): play a short slice of the mix there. */
  scrub(at: number, want: AudioVoice[]): void {
    if (this.session) return
    const ctx = this.context()
    const prev = this.scrubbing
    if (prev) for (const n of prev.nodes) n.stop(ctx.currentTime + 0.005)
    const cur = { at, nodes: [] as AudioBufferSourceNode[] }
    this.scrubbing = cur
    this.stats.scrubs++
    const T = TICKS_PER_SECOND
    for (const v of want) {
      if (at < v.span[0] || at >= v.span[1] || v.speed <= 0) continue
      void openAudio(v.url).then(async (d) => {
        if (!d || this.scrubbing !== cur) return
        const src = v.sourceIn / T + ((at - v.start) / T) * v.speed
        const wb = await d.sink.getBuffer(src)
        if (!wb || this.scrubbing !== cur) return
        const n = ctx.createBufferSource()
        n.buffer = wb.buffer
        n.playbackRate.value = v.speed
        const env = ctx.createGain()
        const now = ctx.currentTime + 0.005
        env.gain.setValueAtTime(0, now)
        env.gain.linearRampToValueAtTime(v.gain * v.pre, now + 0.005)
        env.gain.setValueAtTime(v.gain * v.pre, now + SCRUB - 0.012)
        env.gain.linearRampToValueAtTime(0, now + SCRUB)
        n.connect(env)
        const fxNodes = buildFx(ctx, v.fx, env, this.bus(v.track).input)
        const offset = Math.max(0, src - wb.timestamp)
        // a buffer is only ~20-40 ms long: chain the next one for the rest of the slice
        n.start(now, offset)
        cur.nodes.push(n)
        let end = wb.timestamp + wb.duration
        let when = now + (wb.duration - offset) / v.speed
        while (when < now + SCRUB) {
          const nb = await d.sink.getBuffer(end + 1e-4)
          if (!nb || nb.timestamp + nb.duration <= end || this.scrubbing !== cur) break
          const m = ctx.createBufferSource()
          m.buffer = nb.buffer
          m.playbackRate.value = v.speed
          m.connect(env)
          m.start(when, Math.max(0, end - nb.timestamp))
          cur.nodes.push(m)
          when += (nb.timestamp + nb.duration - end) / v.speed
          end = nb.timestamp + nb.duration
        }
        for (const x of cur.nodes) x.stop(now + SCRUB)
        setTimeout(() => {
          env.disconnect()
          for (const x of fxNodes) x.disconnect()
        }, (SCRUB + 0.3) * 1000)
      })
    }
  }

  get running(): boolean {
    return !!this.session
  }

  /** Start the clock at sequence time ``t`` (ticks); voices are added by ``sync``. */
  start(t: number, rate: number): void {
    this.stop()
    // A scrub decode can finish after Play. Invalidate it before scheduling playback.
    const scrub = this.scrubbing
    this.scrubbing = null
    if (scrub) for (const n of scrub.nodes) n.stop()
    if (rate <= 0) return // reverse play is silent, like before
    const ctx = this.context()
    let release!: () => void
    const ready = new Promise<void>((resolve) => { release = resolve })
    const s: Session = {
      t0: t / TICKS_PER_SECOND, c0: Infinity, rate, ready, synced: false,
      begin: () => {
        if (s.c0 !== Infinity) return
        clearTimeout(timeout)
        s.c0 = ctx.currentTime + LEAD + (ctx.baseLatency || 0)
        release()
      }
    }
    const timeout = setTimeout(s.begin, STARTUP_TIMEOUT)
    this.session = s
    this.last = t
  }

  stop(): void {
    this.session?.begin() // release any decoders waiting on a cancelled start
    this.session = null
    for (const l of this.voices.values()) this.kill(l)
    this.voices.clear()
  }

  /** The sequence time (ticks) being heard at performance time ``now``: the playback clock. */
  clock(now: number): number | null {
    const s = this.session
    const ctx = this.ctx
    if (!s || !ctx) return null
    const ts = ctx.getOutputTimestamp()
    let heard: number
    if (ts.contextTime && ts.performanceTime) heard = ts.contextTime + (now - ts.performanceTime) / 1000
    else heard = ctx.currentTime - (ctx.outputLatency || 0)
    const t = (s.t0 + Math.max(0, heard - s.c0) * s.rate) * TICKS_PER_SECOND
    this.last = Math.max(this.last, t) // never step back on a timestamp update
    return this.last
  }

  /** Keep one scheduled voice per wanted clip; update gains. */
  sync(want: AudioVoice[]): void {
    const s = this.session
    if (!s) return
    const ctx = this.ctx!
    const keys = new Set(want.map((v) => v.key))
    // Only voices due at the initial playhead can hold the clock. Future clips
    // still open their decoders now and queue against the same start time.
    const initial = s.synced ? null : new Set<string>()
    if (initial) {
      s.synced = true
      const at = s.t0 * TICKS_PER_SECOND
      for (const v of want) if (v.span[0] <= at && at < v.span[1]) initial.add(v.key)
      if (!initial.size) s.begin()
    }
    for (const [k, l] of this.voices) {
      // a voice ends itself at its span end; one that left early (deleted, muted) stops now
      if (!keys.has(k)) {
        this.kill(l)
        this.voices.delete(k)
      }
    }
    for (const v of want) {
      let l = this.voices.get(v.key)
      if (l && (l.v.track !== v.track || l.v.url !== v.url || l.v.start !== v.start || l.v.sourceIn !== v.sourceIn || l.v.speed !== v.speed || l.v.span[1] !== v.span[1])) {
        this.kill(l) // edited while playing
        l = undefined
      }
      if (!l) {
        // buffers -> Audio Gain -> effects -> Volume -> track bus
        const input = ctx.createGain()
        input.gain.value = v.pre
        const gain = ctx.createGain()
        gain.gain.value = v.gain
        gain.connect(this.bus(v.track).input)
        const fxKey = JSON.stringify(v.fx)
        l = { v, input, fxNodes: buildFx(ctx, v.fx, input, gain), fxKey, gain, nodes: new Set(), stopped: false }
        this.voices.set(v.key, l)
        const primed = () => {
          if (initial?.delete(v.key) && !initial.size) s.begin()
        }
        void this.schedule(l, s, primed).finally(primed)
      } else {
        // the picture shows the sequence time heard now; ramp from there
        if (Math.abs(l.v.gain - v.gain) > 1e-4) l.gain.gain.setTargetAtTime(v.gain, ctx.currentTime, 0.004)
        if (Math.abs(l.v.pre - v.pre) > 1e-4) l.input.gain.setTargetAtTime(v.pre, ctx.currentTime, 0.004)
        const fxKey = JSON.stringify(v.fx)
        if (fxKey !== l.fxKey) {
          // effect edited while playing: rewire the chain in place
          l.input.disconnect()
          for (const n of l.fxNodes) n.disconnect()
          l.fxNodes = buildFx(ctx, v.fx, l.input, l.gain)
          l.fxKey = fxKey
        }
      }
      l.v = v
    }
  }

  private kill(l: Live): void {
    l.stopped = true
    for (const n of l.nodes) {
      try {
        n.stop()
      } catch {
        // not started
      }
    }
    l.nodes.clear()
    l.input.disconnect()
    for (const n of l.fxNodes) n.disconnect()
    l.gain.disconnect()
  }

  private async schedule(l: Live, s: Session, primed: () => void): Promise<void> {
    const d = await openAudio(l.v.url)
    const ctx = this.ctx!
    if (!d || l.stopped || this.session !== s) return
    if (l.v.speed < 0) return this.scheduleReverse(l, s, d, primed)
    const v = l.v
    const T = TICKS_PER_SECOND
    const toCtx = (seqSec: number) => s.c0 + (seqSec - s.t0) / s.rate
    const fromCtx = (c: number) => s.t0 + (c - s.c0) * s.rate
    const start = v.start / T
    const end = v.span[1] / T
    // the first sound: the span start, or what is about to be heard if we are already inside
    const from = Math.max(v.span[0] / T, s.t0, fromCtx(ctx.currentTime + 0.01))
    if (from >= end) return
    const src = (seqSec: number) => v.sourceIn / T + (seqSec - start) * v.speed
    const toSeq = (srcSec: number) => start + (srcSec - v.sourceIn / T) / v.speed
    try {
      for await (const wb of d.sink.buffers(src(from), src(end))) {
        if (l.stopped || this.session !== s) break
        const b0 = toSeq(wb.timestamp)
        const b1 = toSeq(wb.timestamp + wb.duration)
        if (b1 <= from) continue
        if (s.c0 === Infinity) {
          primed()
          await s.ready
          if (l.stopped || this.session !== s) break
        }
        const seqAt = Math.max(b0, from)
        let when = toCtx(seqAt)
        let offset = (seqAt - b0) * v.speed
        const now = ctx.currentTime + 0.005
        if (when < now) {
          // decoding fell behind: join in at what is due now
          offset += (now - when) * s.rate * v.speed
          when = now
          this.stats.late++
          if (offset >= wb.duration) continue
        }
        const n = ctx.createBufferSource()
        n.buffer = wb.buffer
        n.playbackRate.value = v.speed * s.rate
        n.connect(l.input)
        n.start(when, offset)
        if (b1 > end) n.stop(toCtx(end))
        l.nodes.add(n)
        this.stats.nodes++
        n.onended = () => l.nodes.delete(n)
        // backpressure: keep about AHEAD seconds queued
        while (!l.stopped && this.session === s && when - ctx.currentTime > AHEAD) await new Promise((r) => setTimeout(r, 100))
      }
    } catch (err) {
      if (!l.stopped) console.warn('[lumina] audio decode failed', v.url, err)
    }
  }

  /** Reverse Speed: the source played back to front, in half-second chunks whose samples are
   * reversed into a buffer (the decoder only reads forward). */
  private async scheduleReverse(l: Live, s: Session, d: Decodable, primed: () => void): Promise<void> {
    const ctx = this.ctx!
    const v = l.v
    const T = TICKS_PER_SECOND
    const sp = -v.speed
    const toCtx = (seqSec: number) => s.c0 + (seqSec - s.t0) / s.rate
    const fromCtx = (c: number) => s.t0 + (c - s.c0) * s.rate
    const start = v.start / T
    const end = v.span[1] / T
    const src = (seqSec: number) => v.sourceIn / T + (seqSec - start) * v.speed
    let a = Math.max(v.span[0] / T, s.t0, fromCtx(ctx.currentTime + 0.01))
    const CHUNK = 0.5
    try {
      while (a < end && !l.stopped && this.session === s) {
        const b = Math.min(end, a + CHUNK)
        const lo = Math.max(0, src(b))
        const hi = src(a)
        if (hi <= lo) break
        const parts: AudioBuffer[] = []
        let rate = 48000
        for await (const wb of d.sink.buffers(lo, hi)) {
          if (l.stopped || this.session !== s) return
          rate = wb.buffer.sampleRate
          const s0 = Math.max(0, Math.round((lo - wb.timestamp) * rate))
          const s1 = Math.min(wb.buffer.length, Math.round((hi - wb.timestamp) * rate))
          if (s1 <= s0) continue
          const cut = ctx.createBuffer(wb.buffer.numberOfChannels, s1 - s0, rate)
          for (let ch = 0; ch < cut.numberOfChannels; ch++) cut.copyToChannel(wb.buffer.getChannelData(ch).subarray(s0, s1), ch)
          parts.push(cut)
        }
        const total = parts.reduce((n, x) => n + x.length, 0)
        if (total > 0) {
          if (s.c0 === Infinity) {
            primed()
            await s.ready
            if (l.stopped || this.session !== s) return
          }
          const chans = Math.max(...parts.map((x) => x.numberOfChannels))
          const out = ctx.createBuffer(chans, total, rate)
          for (let ch = 0; ch < chans; ch++) {
            const dst = out.getChannelData(ch)
            let at = total
            for (const x of parts) {
              const data = x.getChannelData(Math.min(ch, x.numberOfChannels - 1))
              for (let i = 0; i < data.length; i++) dst[at - 1 - i] = data[i]
              at -= data.length
            }
          }
          let when = toCtx(a)
          let offset = 0
          const now = ctx.currentTime + 0.005
          if (when < now) {
            offset = (now - when) * s.rate * sp
            when = now
            this.stats.late++
          }
          if (offset < out.duration) {
            const n = ctx.createBufferSource()
            n.buffer = out
            n.playbackRate.value = sp * s.rate
            n.connect(l.input)
            n.start(when, offset)
            n.stop(toCtx(b))
            l.nodes.add(n)
            this.stats.nodes++
            n.onended = () => l.nodes.delete(n)
          }
          while (!l.stopped && this.session === s && when - ctx.currentTime > AHEAD) await new Promise((r) => setTimeout(r, 100))
        }
        a = b
      }
    } catch (err) {
      if (!l.stopped) console.warn('[lumina] reverse audio decode failed', v.url, err)
    }
  }
}

export const audioEngine = new AudioEngine()
