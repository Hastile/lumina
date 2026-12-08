/** One in-flight request; intermediate revisions are replaced by the newest input. */
export function latestTask<T>(run: (value: T) => Promise<void>) {
  let running = false, disposed = false
  let pending: { value: T } | null = null
  const drain = async () => {
    if (running || disposed) return
    running = true
    try {
      while (pending && !disposed) {
        const task = pending
        pending = null
        await run(task.value)
      }
    } finally { running = false }
  }
  return {
    push(value: T) { pending = { value }; void drain() },
    dispose() { disposed = true; pending = null }
  }
}
