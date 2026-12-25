import { expect, it, vi } from 'vitest'
import { liveValue } from '../src/renderer/src/util/liveValue'

it('previews the drag and records only its final value once', () => {
  const preview = vi.fn()
  const commit = vi.fn()
  const drag = liveValue(100, preview, commit)
  drag.update(110)
  drag.update(120)
  expect(preview.mock.calls).toEqual([[110], [120]])
  expect(commit).not.toHaveBeenCalled()
  drag.finish(135)
  drag.finish(135)
  expect(commit).toHaveBeenCalledExactlyOnceWith(135)
})

it('does not record a drag back to the original value', () => {
  const commit = vi.fn()
  const drag = liveValue(100, vi.fn(), commit)
  drag.update(130)
  drag.finish(100)
  expect(commit).not.toHaveBeenCalled()
})
