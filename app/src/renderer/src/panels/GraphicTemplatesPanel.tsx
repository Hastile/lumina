import { useEffect, useState } from 'react'
import { engine } from '../engine/client'
import { exec, useStore } from '../state/store'
import { DRAG_MIME, setDraggedItems } from './ProjectPanel'
import { placeAsset } from '../actions/extra'

type Preview = { status: string; thumbnail?: string; width?: number; height?: number; warning?: string; fields: { name?: string; text?: string }[]; controls?: { name: string; type: number; value: unknown; options: string[] }[]; metadata?: Record<string, string> }

export function GraphicTemplatesPanel() {
  const assets = useStore(s => s.doc?.assets)
  const [query, setQuery] = useState('')
  const [selected, select] = useState('')
  const [previews, setPreviews] = useState<Record<string, Preview>>({})
  const [error, setError] = useState('')
  const templates = Object.values(assets ?? {}).filter(a => a.kind === 'template').sort((a, b) => a.name.localeCompare(b.name))
  const signature = JSON.stringify(templates.map(a => [a.id, a.path]))
  useEffect(() => {
    let stopped = false
    setPreviews({})
    // Serialize inspection to keep large template libraries from flooding the engine.
    void (async () => {
      for (const a of templates) {
        if (stopped) break
        let info: Preview
        try { info = await engine.exec<Preview>('asset.inspect_template', { asset_id: a.id }) }
        catch (e) { info = { status: 'error', fields: [], warning: String(e) } }
        if (!stopped) setPreviews(p => ({ ...p, [a.id]: info }))
      }
    })()
    return () => { stopped = true }
  }, [signature])
  const add = async () => {
    try {
      const files = await window.lumina.openDialog({ title: '그래픽 템플릿 가져오기', properties: ['openFile', 'multiSelections'], filters: [{ name: 'MOGRT', extensions: ['mogrt', 'aegraphic'] }] }, 'import')
      for (const path of files) await exec('asset.add', { kind: 'template', path }, '그래픽 템플릿 가져오기')
    } catch (e) { setError(String(e)) }
  }
  const chosen = templates.find(a => a.id === selected)
  const info = previews[selected]
  const place = async (id: string) => { try { await placeAsset(id) } catch (e) { setError(String(e)) } }
  const picture = (p?: Preview) => p?.thumbnail
    ? <img src={p.thumbnail} alt="템플릿 내장 미리보기" />
    : <div className="template-text-preview">{p?.fields?.[0]?.text || (p ? '미리보기 없음' : '분석 중…')}</div>
  return <div className="lm-panel lm-templates">
    <div className="lm-toolbar"><input aria-label="템플릿 검색" placeholder="템플릿 검색" value={query} onChange={e => setQuery(e.target.value)} style={{ minWidth: 0, flex: 1 }} /><button data-add-template="" onClick={() => void add()}>+ 가져오기</button></div>
    {error && <div role="alert">{error}</div>}
    <div className="template-browser">
      <div className="template-grid">
        {templates.filter(a => a.name.toLowerCase().includes(query.toLowerCase())).map(a => {
          const p = previews[a.id], editable = p?.status === 'editable'
          return <button key={a.id} className={`template-card ${selected === a.id ? 'selected' : ''}`} data-template={a.id} aria-pressed={selected === a.id} onClick={() => select(a.id)} onDoubleClick={() => editable && void place(a.id)} draggable={editable}
            onDragStart={e => { e.dataTransfer.setData(DRAG_MIME, JSON.stringify([a.id])); e.dataTransfer.effectAllowed = 'copy'; setDraggedItems([a.id]) }} onDragEnd={() => setDraggedItems([])}>
            <div className="template-picture">{picture(p)}</div><strong title={a.name}>{a.name}</strong>
            <small>{!p ? '분석 중…' : editable ? `텍스트 ${p.fields.length}개 · 근사 변환` : p.status === 'missing' ? '파일 없음' : p.status === 'error' ? '분석 실패' : '미리보기 전용'}</small>
          </button>
        })}
      </div>
      {!templates.length && <div className="lm-empty">MOGRT를 가져오면 미리보기와 편집 가능한 텍스트를 확인할 수 있습니다.</div>}
      {!!templates.length && !templates.some(a => a.name.toLowerCase().includes(query.toLowerCase())) && <div className="lm-empty">검색 결과가 없습니다</div>}
      {chosen && <section className="template-details">
        <div className="template-picture">{picture(info)}</div>
        <strong>{chosen.name}</strong>
        <div className="dim">{info?.thumbnail ? '파일에 포함된 미리보기 · Lumina 결과와 다를 수 있음' : '텍스트 내용 미리보기 · 실제 배치와 다름'}</div>
        {info?.width && info?.height ? <div>{info.width} × {info.height}</div> : null}
        {info?.metadata && Object.entries(info.metadata).filter(([, value]) => value).map(([key, value]) => <div key={key}>{{ capsuleName: '템플릿 이름', authorApp: '제작 앱', description: '설명', apiVersion: '형식 버전' }[key] || key}: {value}</div>)}
        {info?.fields.map((field, i) => <div className="template-field" key={i}><small>{field.name || `텍스트 ${i + 1}`}</small><div>{field.text}</div></div>)}
        {!!info?.controls?.length && <details><summary>원본 템플릿 속성 {info.controls.length}개</summary><div className="dim">원본 정의 확인용 · 모든 속성을 Lumina에서 지원하지는 않습니다</div>{info.controls.map((c, i) => <div className="template-field" key={i}><small>{c.name}</small><div>{c.type === 13 && typeof c.value === 'number' ? c.options[c.value - 1] ?? String(c.value) : typeof c.value === 'string' ? c.value : JSON.stringify(c.value)}</div></div>)}</details>}
        <p className="dim">{info?.warning}</p>
        <button disabled={info?.status !== 'editable'} onClick={() => void place(chosen.id)}>재생헤드에 배치</button>
        <div className="dim">배치 후 속성 패널에서 텍스트를 수정하세요</div>
      </section>}
    </div>
  </div>
}
