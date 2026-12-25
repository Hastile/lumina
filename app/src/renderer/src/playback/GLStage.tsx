// The Program monitor's pixels: every visible layer composited on the GPU by
// GLCompositor in the export renderer's order (see GLCompositor.ts). The DOM
// layers of the Stage stay on top, transparent, for selection, dragging and
// the drawing tools.

import { latestTask } from '../util/latestTask'
import { gradeUniforms, isIdentity, LUMETRI_KEYS, type LumetriParams } from '../util/color'
import { useEffect, useLayoutEffect, useRef } from 'react'
import type { Clip, Effect, MediaItem, Sequence } from '../engine/document'
import { engine, mediaFileUrl, mediaUrl } from '../engine/client'
import { useStore } from '../state/store'
import { BLUR_SIGMA_PER_UNIT, effectParam, transformEffectAt, trs } from '../util/effects'
import { sourceTime, transformAt, type Resolved } from '../util/motion'
import { ticksPerFrame, ticksToSeconds } from '../util/time'
import { FrameSource, openMedia } from './FrameSource'
import { GLCompositor, IDENTITY, mul, type Affine, type Blend, type ClipBlendMode, type MaskParams, type Placed, type Target } from './GLCompositor'
import { mediaTime, timingClip, type Timing } from '../util/tracks'

export type GLLayer = {
  key: string
  clip: Clip | null
  media: MediaItem | null
  color?: string
  group?: string
  fade?: number
  preroll?: boolean
  /** a layer inside a nested sequence: its sequence and that sequence's time */
  ctx?: { seq: Sequence; at: number }
  /** a nested sequence clip: what it shows */
  nested?: { seq: Sequence; at: number; layers: GLLayer[] }
  /** the track's enabled effects: applied to the finished clip, in sequence pixels */
  trackFx?: Effect[]
}

type Props = {
  seq: Sequence
  layers: GLLayer[]
  at: number
  playing: boolean
  rate: number
  /** canvas pixels per sequence pixel */
  scale: number
  resolve: (l: GLLayer) => Resolved
  onFailed: () => void
}

let stats = { videos: 0, exact: 0, frames: [] as number[] }

/** Premiere's Dropped Frame Indicator: since playback started, the sequence frames shown and the ones
 * skipped (the playhead jumped over them) or shown late (a video layer was not on its frame yet). */
export const playbackStats = { shown: 0, dropped: 0, last: -1, playing: false }

type VideoSlot = { url: string; src: FrameSource | null; tex: WebGLTexture | null; shown: ImageBitmap | null; disposed: boolean }
type Still = { tex: WebGLTexture | null; w: number; h: number; pending: boolean }
type GraphicTex = { key: string; groups: { blend: Blend; x: number; y: number; w: number; h: number; tex: WebGLTexture }[] | null; pending: boolean }

const hex = (c: string): [number, number, number] => {
  const v = c.replace('#', '')
  const n = v.length === 3 ? v.split('').map((x) => x + x).join('') : v
  return [0, 2, 4].map((i) => parseInt(n.slice(i, i + 2), 16) / 255) as [number, number, number]
}

export function GLStage({ seq, layers, at, playing, rate, scale, resolve, onFailed }: Props) {
  const canvas = useRef<HTMLCanvasElement>(null)
  const comp = useRef<GLCompositor | null>(null)
  const videos = useRef(new Map<string, VideoSlot>())
  const stills = useRef(new Map<string, Still>())
  const graphics = useRef(new Map<string, GraphicTex>())
  const graphicJobs = useRef(new Map<string, ReturnType<typeof latestTask<{ clip: Clip; width: number; height: number; slot: GraphicTex }>>>())
  const props = useRef<Props>(null as unknown as Props)
  props.current = { seq, layers, at, playing, rate, scale, resolve, onFailed }
  const resolution = useStore((s) => s.playbackResolution)
  const raf = useRef(0)

  const requestDraw = () => {
    if (raf.current) return
    raf.current = requestAnimationFrame(() => {
      raf.current = 0
      draw()
    })
  }

  useLayoutEffect(() => {
    try {
      comp.current = new GLCompositor(canvas.current!)
    } catch (err) {
      console.warn('[lumina] WebGL2 compositor unavailable, using DOM compositing', err)
      onFailed()
    }
    const vids = videos.current
    return () => {
      for (const job of graphicJobs.current.values()) job.dispose()
      graphicJobs.current.clear()
      cancelAnimationFrame(raf.current)
      raf.current = 0
      const c = comp.current
      for (const v of vids.values()) {
        v.disposed = true
        v.src?.dispose()
        if (v.tex) c?.gl.deleteTexture(v.tex)
      }
      vids.clear()
      for (const s of stills.current.values()) if (s.tex) c?.gl.deleteTexture(s.tex)
      for (const g of graphics.current.values()) for (const gr of g.groups ?? []) c?.gl.deleteTexture(gr.tex)
      stills.current.clear()
      graphics.current.clear()
      c?.dispose()
      comp.current = null
    }
  }, [])

  // ---- sources

  const videoSlot = (key: string, m: MediaItem): VideoSlot => {
    const url = mediaFileUrl(m)
    let v = videos.current.get(key)
    const identity = `${url}\n${m.proxy_path ?? ''}`
    if (v && v.url !== identity) {
      v.disposed = true
      v.src?.dispose()
      v = undefined
    }
    if (!v) {
      const slot: VideoSlot = { url: identity, src: null, tex: null, shown: null, disposed: false }
      videos.current.set(key, slot)
      const fallback = m.proxy_path ? mediaUrl(m.proxy_path) : null
      void openMedia(url)
        .then((d) => (d || !fallback ? d : openMedia(fallback)))
        .then((d) => {
          if (!d || slot.disposed) return
          slot.src = new FrameSource(d)
          slot.src.playbackScale = useStore.getState().playbackResolution
          slot.src.onFrame = requestDraw
          requestDraw()
        })
      v = slot
    }
    return v
  }

  const still = (m: MediaItem): Still => {
    const url = m.proxy_path ? mediaUrl(m.proxy_path) : mediaFileUrl(m)
    let s = stills.current.get(url)
    if (!s) {
      const c = comp.current!
      const slot: Still = { tex: null, w: 0, h: 0, pending: true }
      stills.current.set(url, slot)
      void fetch(url)
        .then((r) => {
          if (!r.ok) throw new Error(`image request failed (${r.status})`)
          return r.blob()
        })
        .then((b) => createImageBitmap(b, { premultiplyAlpha: 'premultiply' }))
        .then((bmp) => {
          try {
            if (comp.current !== c) return
            slot.tex = c.texture()
            c.uploadStill(slot.tex, bmp)
            slot.w = bmp.width
            slot.h = bmp.height
          } finally { bmp.close() }
        })
        .catch((err) => console.warn('[lumina] image texture failed', url, err))
        .finally(() => {
          slot.pending = false
          if (comp.current === c) requestDraw()
        })
      s = slot
    }
    return s
  }

  const graphic = (clip: Clip, seqOf?: Sequence): GraphicTex => {
    const { width, height } = (seqOf ?? props.current.seq).settings
    const key = JSON.stringify([width, height, clip.graphic])
    let g = graphics.current.get(clip.id)
    if (!g || g.key !== key) {
      const slot: GraphicTex = { key, groups: g?.groups ?? null, pending: true }
      graphics.current.set(clip.id, slot)
      let job = graphicJobs.current.get(clip.id)
      if (!job) {
        job = latestTask(async ({ clip: requested, width, height, slot }) => {
          try {
            const r = await engine.call<{ groups: { blend: Blend; x: number; y: number; width: number; height: number; png: string }[] }>(
              'render.graphic', { graphic: requested.graphic, width, height })
            const c = comp.current
            if (!c || graphics.current.get(requested.id) !== slot) return
            const groups: NonNullable<GraphicTex['groups']> = []
            try {
              for (const gr of r.groups) {
                const bytes = Uint8Array.from(atob(gr.png), ch => ch.charCodeAt(0))
                const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }), { premultiplyAlpha: 'premultiply' })
                if (comp.current !== c || graphics.current.get(requested.id) !== slot) { bmp.close(); return }
                const tex = c.texture()
                c.uploadStill(tex, bmp)
                bmp.close()
                groups.push({ blend: gr.blend, x: gr.x, y: gr.y, w: gr.width, h: gr.height, tex })
              }
              for (const gr of slot.groups ?? []) c.gl.deleteTexture(gr.tex)
              slot.groups = groups
            } finally {
              if (slot.groups !== groups) for (const gr of groups) c.gl.deleteTexture(gr.tex)
            }
          } catch (err) { console.warn('[lumina] graphic render failed', err) }
          finally {
            slot.pending = false
            if (comp.current && graphics.current.get(requested.id) === slot) requestDraw()
          }
        })
        graphicJobs.current.set(clip.id, job)
      }
      job.push({ clip, width, height, slot })
      g = slot
    }
    return g
  }

  // ---- drawing

  const drawClip = (c: GLCompositor, target: Target, l: GLLayer, fade: number, blend: Blend) => {
    const clip = l.clip!
    const clipBlend = (clip.blend_mode ?? 'normal') as ClipBlendMode
    const { seq: sq, at: t } = l.ctx ?? props.current
    const [W, H] = [sq.settings.width, sq.settings.height]
    if (clipBlend !== 'normal' && blend === 'normal' && !clip.adjustment) {
      c.beginSub(W, H)
      drawClip(c, c.frameTarget, { ...l, clip: { ...clip, blend_mode: 'normal' } }, fade, 'normal')
      const placed = c.endSub()
      c.blendOver(target, placed, clipBlend)
      return
    }
    let sources: { placed: Placed; ps: number; blend: Blend }[] = []
    let w = W
    let h = H
    // track effects: the clip drawn on its own at sequence size, then through the track's effects
    let chain: [Effect, Timing][] = (clip.effects ?? []).map((fx) => [fx, clip])
    let identity = false
    let adjust: number | null = null
    if (clip.adjustment) {
      // Adjustment Layer: its effects run on everything below; Opacity mixes the result in
      const op = (l.ctx ? transformAt(clip, t, sq, null) : props.current.resolve(l)).opacity
      adjust = Math.max(0, Math.min(1, op / 100)) * fade
      const snap = c.snapshot()
      c.clearTarget(target)
      if (adjust < 1) c.draw(target, snap, c.seqToFrame, { tint: [1 - adjust, 1 - adjust, 1 - adjust, 1 - adjust] })
      sources = [{ placed: snap, ps: c.seqToFrame[0], blend: 'add' }]
      identity = true
    } else if (l.trackFx?.length) {
      c.beginSub(W, H)
      drawClip(c, c.frameTarget, { ...l, trackFx: undefined }, 1, 'normal')
      const placed = c.endSub()
      sources = [{ placed: { ...placed, w: W, h: H }, ps: c.seqToFrame[0], blend }]
      chain = l.trackFx.map((fx) => [fx, timingClip(fx, clip)])
      identity = true
    } else if (l.nested) {
      // the nested sequence composited on its own, transparent where empty, shown at this sequence's size
      const { seq: inner } = l.nested
      c.beginSub(inner.settings.width, inner.settings.height)
      drawLayers(c, l.nested.layers)
      const placed = c.endSub()
      const k = c.seqToFrame[0]
      sources = [{ placed: { ...placed, w: W, h: H }, ps: (inner.settings.width * k) / W, blend }]
    } else if (clip.graphic) {
      const groups = graphics.current.get(clip.id)?.groups ?? []
      sources = groups.map((gr) => ({ placed: { tex: gr.tex, x: gr.x, y: gr.y, w: gr.w, h: gr.h, flip: true }, ps: 1, blend: gr.blend === 'multiply' ? 'multiply' : blend }))
    } else if (l.media?.kind === 'image') {
      const s = still(l.media)
      w = l.media.video?.width ?? s.w
      h = l.media.video?.height ?? s.h
      if (s.tex) sources = [{ placed: { tex: s.tex, x: 0, y: 0, w, h, flip: true }, ps: s.w / Math.max(1, w), blend }]
    } else if (l.media?.video) {
      w = l.media.video.width
      h = l.media.video.height
      const v = videos.current.get(l.key)
      const f = v?.src?.frame(ticksToSeconds(mediaTime(clip, sourceTime(clip, t))))
      stats.videos++
      if (f?.exact) stats.exact++
      if (f) stats.frames.push(f.sample.timestamp)
      if (v && f) {
        if (!v.tex) v.tex = c.texture()
        if (v.shown !== f.sample.bitmap || v.tex === null) {
          c.upload(v.tex, f.sample.bitmap)
          v.shown = f.sample.bitmap
        }
        sources = [{ placed: { tex: v.tex, x: 0, y: 0, w, h, flip: true }, ps: f.sample.bitmap.width / w, blend }]
      }
    }
    if (!sources.length) return
    const r = identity ? null : l.ctx ? transformAt(clip, t, sq, l.media) : props.current.resolve(l)
    const motion = (r ? trs(r.position, r.anchor, r.scaleX / 100, r.scaleY / 100, r.rotation) : IDENTITY) as Affine
    const opacity = adjust ?? Math.max(0, Math.min(1, (r?.opacity ?? 100) / 100)) * fade
    const [cl, ct, cr, cb] = r?.crop ?? [0, 0, 0, 0]
    const crop: [number, number, number, number] | null = cl || ct || cr || cb ? [(cl / 100) * w, (ct / 100) * h, w - (cr / 100) * w, h - (cb / 100) * h] : null
    const mask: MaskParams | null =
      !identity && clip.mask
        ? {
            shape: clip.mask.shape,
            cx: clip.mask.x * w,
            cy: clip.mask.y * h,
            hx: clip.mask.width * 0.5 * w,
            hy: clip.mask.height * 0.5 * h,
            feather: clip.mask.feather * Math.min(w, h),
            inverted: clip.mask.inverted
          }
        : null
    for (const s of sources) {
      // standard effects in source space, in stack order (compositor.apply_effects)
      let placed = s.placed
      let pre: Affine = IDENTITY
      let preOp = 1
      for (const [fx, timing] of chain) {
        const clip = timing as Clip
        if (!fx.enabled) continue
        if (fx.type === 'transform') {
          const { m, opacity: op } = transformEffectAt(fx, clip, t, w, h)
          pre = mul(m as Affine, pre)
          preOp *= op
        } else if (fx.type === 'lumetri') {
          const vals = Object.fromEntries(LUMETRI_KEYS.map((k) => [k, effectParam(fx, k, clip, t) as number])) as LumetriParams
          if (!isIdentity(vals)) placed = c.grade(placed, Math.round(placed.w * s.ps), Math.round(placed.h * s.ps), gradeUniforms(vals))
        } else if (fx.type === 'gaussian_blur') {
          const sig = Math.max(0, effectParam(fx, 'blurriness', clip, t) as number) * BLUR_SIGMA_PER_UNIT
          const dims = Math.round(effectParam(fx, 'dimensions', clip, t) as number)
          const sx = (dims === 2 ? 0 : sig) * s.ps
          const sy = (dims === 1 ? 0 : sig) * s.ps
          if (sx < 0.05 && sy < 0.05) continue
          const repeat = !!effectParam(fx, 'repeat_edge', clip, t)
          const pad = repeat ? 0 : Math.ceil(3 * Math.max(sx, sy)) + 1
          // materialize the whole source frame with the pending affine and opacity, padded
          // so the blur can spread past its edges (compositor._materialize + padding)
          const m = c.materialize(placed, pre, preOp, w, h, s.ps, pad)
          placed = c.blur(m, Math.round(w * s.ps + 2 * pad), Math.round(h * s.ps + 2 * pad), sx, sy)
          pre = IDENTITY
          preOp = 1
        }
      }
      c.draw(target, placed, mul(c.seqToFrame, mul(motion, pre)), {
        tint: [opacity * preOp, opacity * preOp, opacity * preOp, opacity * preOp],
        blend: s.blend,
        toCrop: pre,
        crop,
        mask
      })
    }
  }

  /** Composite a sequence's layers, bottom to top, into the current frame target. */
  const drawLayers = (c: GLCompositor, layers: GLLayer[]) => {
    let group: string | undefined
    for (const l of layers) {
      if (l.preroll) continue
      if (l.group !== group) {
        if (group) c.endGroup()
        group = l.group
        if (group) c.beginGroup()
      }
      // read the targets per layer: a nested clip swaps them while it draws
      const target = group ? c.groupTarget : c.frameTarget
      const blend: Blend = group ? 'add' : 'normal'
      const fade = l.fade ?? 1
      if (!l.clip) {
        const [r, g, b] = hex(l.color ?? '#000')
        c.solid(target, [r, g, b, fade], blend)
      } else drawClip(c, target, l, fade, blend)
    }
    if (group) c.endGroup()
  }

  const draw = () => {
    const c = comp.current
    const p = props.current
    if (!c) return
    const t0 = performance.now()
    stats = { videos: 0, exact: 0, frames: [] }
    const { width: W, height: H } = p.seq.settings
    const playingNow = p.playing && p.rate !== 0
    // Prepare visible and upcoming textures before touching the displayed canvas.
    const live = new Set<string>()
    let waitingForStill = false
    const drive = (layers: GLLayer[], sq: Sequence, at: number, rate: number, visible = true) => {
      const tpf = ticksPerFrame(sq.settings)
      for (const l of layers) {
        if (!l.clip) continue
        const showing = visible && !l.preroll && l.fade !== 0
        if (l.nested) drive(l.nested.layers, l.nested.seq, l.nested.at, rate * l.clip.speed, showing)
        if (l.clip.graphic) {
          const g = graphic(l.clip, sq)
          if (showing && g.pending && !g.groups) waitingForStill = true
          continue
        }
        if (l.media?.kind === 'image') {
          if (still(l.media).pending && showing) waitingForStill = true
          continue
        }
        if (!l.media?.video) continue
        live.add(l.key)
        const v = videoSlot(l.key, l.media)
        const t = l.preroll ? (rate < 0 ? l.clip.end - tpf : l.clip.start) : at
        const held = l.clip.freeze != null // Frame Hold: one frame, never "playing"
        v.src?.update(ticksToSeconds(mediaTime(l.clip, sourceTime(l.clip, t))), playingNow && !held, playingNow && !held ? rate * l.clip.speed : 0)
      }
    }
    drive(p.layers, p.seq, p.at, p.rate)
    for (const [k, v] of videos.current) {
      if (live.has(k)) continue
      v.disposed = true
      v.src?.dispose()
      if (v.tex) c.gl.deleteTexture(v.tex)
      videos.current.delete(k)
    }
    // If a cold asset is still loading, keep the last complete frame. Publishing the
    // lower layers first makes the new caption or texture flash in one frame late.
    if (waitingForStill) return
    // Tests can force full resolution with window.__luminaGLScale = 1.
    c.resize(W, H, (window as unknown as { __luminaGLScale?: number }).__luminaGLScale ?? p.scale)
    c.begin()
    drawLayers(c, p.layers)
    c.end()
    if (playingNow) {
      const f = Math.floor(p.at / ticksPerFrame(p.seq.settings))
      if (!playbackStats.playing) Object.assign(playbackStats, { shown: 0, dropped: 0, last: f, playing: true })
      else if (f !== playbackStats.last) {
        playbackStats.shown++
        playbackStats.dropped += Math.max(0, Math.abs(f - playbackStats.last) - Math.max(1, Math.round(Math.abs(p.rate))))
        if (stats.exact < stats.videos) playbackStats.dropped++
        playbackStats.last = f
      }
    } else playbackStats.playing = false
    // for tests and diagnostics: were all visible video layers on their exact frame
    const el = canvas.current!
    el.dataset.exact = stats.exact === stats.videos ? '1' : '0'
    el.dataset.frames = stats.frames.map((x) => x.toFixed(4)).join(',')
    el.dataset.ms = (performance.now() - t0).toFixed(2)
  }

  useEffect(() => {
    for (const v of videos.current.values()) if (v.src) v.src.playbackScale = resolution
  }, [resolution])

  useLayoutEffect(() => {
    draw()
  })

  const { width: W, height: H } = seq.settings
  return <canvas ref={canvas} className="lm-glstage" data-gl="" style={{ position: 'absolute', left: 0, top: 0, width: W, height: H }} />
}
