import { describe, expect, it } from 'vitest'
import { waveformViewport } from '../src/renderer/src/timeline/waveform'

describe('timeline waveform viewport', () => {
  it('limits a long clip to the visible lane instead of a canvas wider than Chromium allows', () => {
    expect(waveformViewport(-6300, 28000, 940)).toEqual({ from: 6300, to: 7240, width: 940 })
  })

  it('keeps the clip-local source offset when only the tail is visible', () => {
    expect(waveformViewport(-27900, 28000, 940)).toEqual({ from: 27900, to: 28000, width: 100 })
  })

  it('uses the full width of a short visible clip', () => {
    expect(waveformViewport(100, 250, 940)).toEqual({ from: 0, to: 250, width: 250 })
  })
})
