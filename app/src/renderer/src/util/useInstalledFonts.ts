import { useEffect, useState } from 'react'
import { engine } from '../engine/client'

let pending: Promise<string[]> | undefined
const defaults = ['Pretendard', 'Pretendard-Medium', 'Pretendard-Bold', 'Pretendard-Black', 'Malgun Gothic', 'S-CoreDream-5Medium', 'S-CoreDream-6Bold', 'S-CoreDream-9Black', 'Noto Sans KR', 'Arial', 'Impact']

export function useInstalledFonts(current: string): string[] {
  const [installed, setInstalled] = useState<string[]>(defaults)
  useEffect(() => {
    let active = true
    pending ??= engine.call<string[]>('fonts.list').catch(() => {
      pending = undefined
      return defaults
    })
    void pending.then(names => { if (active) setInstalled(names) })
    return () => { active = false }
  }, [])
  return installed.includes(current) ? installed : [current, ...installed]
}
