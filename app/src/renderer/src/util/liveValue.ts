/** Show intermediate values in the control. Only the release edits the project. */
export function liveValue(initial: number | null, preview: (value: number) => void, commit: (value: number) => void) {
  let finished = false
  return {
    update: preview,
    finish(value: number) {
      if (finished) return
      finished = true
      if (value !== initial) commit(value)
    }
  }
}
