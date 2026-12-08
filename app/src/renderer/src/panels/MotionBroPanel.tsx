import { useEffect, useRef, useState } from 'react'
import { engine, mediaUrl } from '../engine/client'
import { activeSequence, get, useStore } from '../state/store'

type Item = { id: string; name: string; pack: string; category: string; path: string | null; preview: string | null; kind: string; supported: boolean; reason: string }
type Catalog = { root: string; packs: string[]; items: Item[]; warnings: string[] }
export function MotionBroPanel() {
  const connected = useStore(s => s.connected)
  const [data, setData] = useState<Catalog | null>(null)
  const [query, search] = useState(''), [pack, setPack] = useState(''), [category, setCategory] = useState('')
  const [selected, select] = useState<Item | null>(null), [message, setMessage] = useState(''), [busy, setBusy] = useState(false)
  const [expanded, setExpanded] = useState<Set<string>>(new Set())
  const [muted, setMuted] = useState(false)
  const activePreview = useRef<HTMLMediaElement | null>(null)
  const applying = useRef(false)
  const stopPreview = () => { activePreview.current?.pause(); activePreview.current = null }
  useEffect(() => stopPreview, [])
  const [page, setPage] = useState(0)
  const load = async (root?: string) => {
    stopPreview(); setBusy(true); setMessage('팩 읽는 중…'); select(null)
    try { const d = await engine.exec<Catalog>('asset.motion_bro_catalog', { root }); setData(d); setMessage(d.warnings.join('\n')); setPage(0); setCategory(''); setPack(''); if (d.root) localStorage.setItem('lumina.motionBroRoot',d.root) }
    catch(e) { setMessage(String(e)) } finally { setBusy(false) }
  }
  useEffect(() => { if (connected) void load(localStorage.getItem('lumina.motionBroRoot') || undefined) }, [connected])
  const choose = async () => { const paths=await window.lumina.openDialog({title:'Motion Bro 팩 폴더',properties:['openDirectory']},'import');if(paths[0]) await load(paths[0]) }
  const items=(data?.items ?? []).filter(i=>(!pack || i.pack===pack) && (!category || i.category===category || i.category.startsWith(category+' / ')) && `${i.name} ${i.category}`.toLowerCase().includes(query.toLowerCase()))
  const apply = async (item: Item | null = selected) => {
    if (applying.current || busy) return
    const seq=activeSequence(), initial=get(), at=initial.programTime
    if(!seq || !item?.path || !item.supported) { setMessage('시퀀스와 적용할 항목을 선택하세요');return }
    applying.current=true;stopPreview();select(item);setBusy(true);setMessage('배치 중…')
    let transaction=false
    try {
      await engine.call('transaction.begin',{label:`Motion Bro · ${item.name}`});transaction=true
      if(item.kind==='template') {
        const r=await engine.exec<{asset_id:string}>('asset.add',{kind:'template',path:item.path})
        if(get().doc?.id!==initial.doc?.id || activeSequence()?.id!==seq.id) throw new Error('작업 대상 시퀀스가 변경되었습니다')
        await engine.exec('asset.place',{sequence_id:seq.id,asset_id:r.asset_id,at,track_policy:'first_free_existing'})
      } else {
        let id=Object.values(initial.doc?.media ?? {}).find(m=>m.path.replaceAll('\\','/').toLowerCase()===item.path!.replaceAll('\\','/').toLowerCase())?.id
        if(!id) {
          const r=await engine.exec<{media_ids:string[];errors:{error:string}[]}>('media.import',{paths:[item.path]})
          id=r.media_ids[0];if(!id) throw new Error(r.errors?.[0]?.error || '파일 가져오기 실패')
        }
        if(get().doc?.id!==initial.doc?.id || activeSequence()?.id!==seq.id) throw new Error('작업 대상 시퀀스가 변경되었습니다')
        await engine.exec('clip.place',{sequence_id:seq.id,media_id:id,at,source_in:0,take_video:item.kind!=='audio',take_audio:true,track_policy:'first_free_existing'})
      }
      await engine.call('transaction.commit');transaction=false;setMessage(`${item.name} 배치 완료 · Undo로 취소 가능`)
    } catch(e) { if(transaction) await engine.call('transaction.rollback').catch(()=>{});setMessage(String(e)) } finally {applying.current=false;setBusy(false)}
  }
  const packItems=(data?.items ?? []).filter(i=>!pack||i.pack===pack)
  const counts = new Map<string, number>()
  for (const item of packItems) {
    const parts = item.category.split(' / ').filter(Boolean)
    for (let depth = 1; depth <= parts.length; depth++) {
      const path = parts.slice(0, depth).join(' / ')
      counts.set(path, (counts.get(path) ?? 0) + 1)
    }
  }
  const branches = [...counts.keys()]
  const tree = (parent = '', depth = 0): React.ReactNode => branches.filter(path => {
    const parts = path.split(' / ')
    return parts.length === depth + 1 && parts.slice(0, depth).join(' / ') === parent
  }).map(path => {
    const children = branches.some(p => p.startsWith(path + ' / '))
    const open = expanded.has(path)
    return <div key={path} role="treeitem" aria-selected={category===path} aria-expanded={children?open:undefined}>
      <div className={`mb-category-row ${category===path?'active':''}`} style={{paddingLeft:depth*12}}>
        {children ? <button className="mb-expand" aria-label={`${path} ${open?'접기':'펼치기'}`} onClick={()=>setExpanded(prev=>{const next=new Set(prev);if(next.has(path))next.delete(path);else next.add(path);return next})}>{open?'▾':'▸'}</button> : <span className="mb-expand-spacer"/>}
        <button className="mb-category" title={path} onClick={()=>{stopPreview();setCategory(path);setPage(0);if(children)setExpanded(prev=>new Set([...prev,path]))}}><span>{path.split(' / ').at(-1)}</span><small>{counts.get(path)}</small></button>
      </div>{children && open && <div role="group">{tree(path,depth+1)}</div>}
    </div>
  })
  const shown=items.slice(page*24,page*24+24)
  return <div className="lm-panel mb-panel" data-motion-bro="">
    <header className="mb-header"><strong><span>ϟ</span> MOTION BRO</strong><span className="dim">보유 팩</span><button disabled={busy} onClick={()=>void choose()}>폴더 연결</button><button disabled={busy} onClick={()=>void load(data?.root)} aria-label="팩 새로고침">↻</button></header>
    <div className="mb-pack"><select aria-label="Motion Bro 팩" value={pack} onChange={e=>{stopPreview();setPack(e.target.value);setCategory('');setPage(0)}}><option value="">모든 팩</option>{data?.packs.map(p=><option key={p}>{p}</option>)}</select><span>{packItems.length}개</span></div>
    <div className="mb-body"><nav className="mb-sidebar" aria-label="Motion Bro 분류">
      <button className={!category?'active':''} onClick={()=>{stopPreview();setCategory('');setPage(0)}}>전체 <small>{packItems.length}</small></button>
      <div role="tree" aria-label="팩 세부 분류">{tree()}</div>
    </nav><main className="mb-content">
      <div className="mb-search"><input aria-label="Motion Bro 검색" placeholder="검색" value={query} onChange={e=>{stopPreview();search(e.target.value);setPage(0)}}/><button aria-label="미리듣기 음소거" aria-pressed={muted} onClick={()=>setMuted(!muted)}>{muted?'소리 끔':'소리 켬'}</button></div>
      <div className="mb-results">
      {shown.map((i,index)=><section key={i.id}>{(index===0 || shown[index-1].category!==i.category) && <h3>{i.category.split(' / ').slice(1).join(' / ') || i.category || i.pack}</h3>}
        <PreviewCard item={i} selected={selected?.id===i.id} muted={muted} onSelect={()=>select(i)} onApply={()=>void apply(i)} onPlay={el=>{if(activePreview.current!==el) stopPreview();activePreview.current=el}}/>
      </section>)}
      {!items.length && !busy && <p className="dim">표시할 항목이 없습니다. 폴더와 검색 조건을 확인하세요.</p>}
      <div className="mb-pagination"><button disabled={!page} onClick={()=>{stopPreview();setPage(page-1)}}>이전</button><span>{page+1} / {Math.max(1,Math.ceil(items.length/24))}</span><button disabled={(page+1)*24>=items.length} onClick={()=>{stopPreview();setPage(page+1)}}>다음</button></div>
      </div></main></div>
    <footer className="mb-footer"><span title={selected?.name}>{selected?.name || '마우스를 올려 미리보기 · 더블클릭해 배치'}</span><button disabled={busy||!selected?.supported} onClick={()=>void apply()}>재생헤드에 배치</button>{message && <small role="status">{message}</small>}</footer>
  </div>
}

function PreviewCard({item,selected,muted,onSelect,onApply,onPlay}: {item:Item;selected:boolean;muted:boolean;onSelect:()=>void;onApply:()=>void;onPlay:(el:HTMLMediaElement)=>void}) {
  const element=useRef<HTMLVideoElement>(null), card=useRef<HTMLButtonElement>(null), hovering=useRef(false)
  const [visible,setVisible]=useState(false),[failed,setFailed]=useState(false)
  const preview=item.preview || (item.kind==='audio'?item.path:null)
  const stop=()=>{hovering.current=false;if(element.current){element.current.pause();if(element.current.readyState) element.current.currentTime=0}}
  useEffect(()=>{
    const observer=new IntersectionObserver(([entry])=>{setVisible(entry.isIntersecting);if(!entry.isIntersecting) stop()})
    if(card.current) observer.observe(card.current)
    const blur=()=>stop();window.addEventListener('blur',blur)
    return ()=>{observer.disconnect();window.removeEventListener('blur',blur);stop()}
  },[])
  const play=()=>{
    hovering.current=true
    const el=element.current;if(!el||!preview) return
    onPlay(el);setFailed(false)
    void el.play().then(()=>{if(!hovering.current)el.pause()}).catch(()=>{if(hovering.current)setFailed(true)})
  }
  return <button ref={card} className={`mb-card ${selected?'selected':''}`} onMouseEnter={play} onMouseLeave={stop} onFocus={play} onBlur={stop} onClick={()=>{onSelect();play()}} onDoubleClick={()=>{stop();onApply()}} aria-label={item.name}>
    <div className="mb-preview">{preview ? <video ref={element} src={visible?mediaUrl(preview):undefined} preload="metadata" muted={muted} playsInline onLoadedData={()=>{if(hovering.current)play()}} onError={()=>setFailed(true)}/> : <span>미리보기 없음</span>}{failed && <span className="mb-preview-hint">미리보기 재생 불가 · 클릭해 다시 시도</span>}</div>
    <span className="mb-card-name">{item.name.replace(/^[^-]+ - [^-]+ - /,'')}</span>{!item.supported && <small>{item.reason}</small>}
  </button>
}
