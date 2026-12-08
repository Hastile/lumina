import { describe, expect, it } from 'vitest'
import { latestTask } from '../src/renderer/src/util/latestTask'
describe('latest render request', () => {
 it('renders only the newest pending revision after the active request', async () => {
  const seen: number[] = []; const release: (() => void)[] = []
  const task = latestTask<number>(async value => { seen.push(value); await new Promise<void>(resolve => release.push(resolve)) })
  task.push(1); task.push(2); task.push(3)
  expect(seen).toEqual([1]); release.shift()!(); await Promise.resolve(); await Promise.resolve()
  expect(seen).toEqual([1,3]); release.shift()!(); task.dispose()
 })
 it('does not render a queued revision after disposal', async () => {
  let release!: () => void; const seen: number[] = []
  const task = latestTask<number>(async value => { seen.push(value); await new Promise<void>(r=>release=r) })
  task.push(1); task.push(2); task.dispose(); release(); await Promise.resolve(); await Promise.resolve()
  expect(seen).toEqual([1])
 })
})
