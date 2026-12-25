import { useMemo, useState } from 'react'
import { t } from '@shared/i18n'
import { ChevronDown, ChevronLeft, ChevronRight, X, Film, Folder, FolderPlus, Image, LayoutGrid, List, Music, Search, Clapperboard, FilePlus2, Captions, Layers, Sparkles } from 'lucide-react'
import type { Asset, MediaItem, Sequence } from '../engine/document'
import { mediaUrl } from '../engine/client'
import { importFiles, runAction } from '../actions/actions'
import { openContextMenu } from '../layout/Chrome'
import { focusPanel } from '../layout/dock'
import { activeSequence, exec, get, openSequence, set, useStore } from '../state/store'
import { openInAudition } from '../state/audition'
import { linkMedia, makeOffline, newAdjustmentLayer, placeAsset } from '../actions/extra'
import { activateProject, closeProject } from '../actions/projects'
import { timecode } from '../util/time'

export const DRAG_MIME = 'application/x-lumina-item'

/** The project items being dragged right now: a drop target can preview them during dragover,
 * when the browser does not let it read the drag's data yet. */
let dragging: string[] = []
export const draggedItems = (): string[] => dragging
export function setDraggedItems(ids: string[]): void {
  dragging = ids
}

type Row =
  | { kind: 'bin'; id: string; name: string; depth: number }
  | { kind: 'media'; id: string; name: string; item: MediaItem; depth: number }
  | { kind: 'sequence'; id: string; name: string; seq: Sequence; depth: number }
  | { kind: 'asset'; id: string; name: string; asset: Asset; depth: number }

type SortKey = 'name' | 'fps' | 'duration' | 'size' | 'usage'

export function explorerItem(path?: string | null) {
  return { label: t('Show in Explorer'), disabled: !path, run: () => path && void window.lumina.showItemInFolder(path) }
}

function rateLabel(num?: number, den?: number): string {
  if (!num || !den) return ''
  const v = num / den
  return `${Number.isInteger(v) ? v.toFixed(2) : v.toFixed(3)} fps`
}

function durationLabel(r: Row): string {
  if (r.kind === 'media') {
    const v = r.item.video
    const rate = v ? { fps_num: v.fps_num, fps_den: v.fps_den } : { fps_num: 30, fps_den: 1 }
    return r.item.kind === 'image' ? '' : timecode(r.item.duration, rate)
  }
  if (r.kind === 'asset') {
    const cues = r.asset.cues ?? []
    return cues.length ? timecode(cues[cues.length - 1].end, { fps_num: 30, fps_den: 1 }) : ''
  }
  if (r.kind === 'sequence') {
    let end = 0
    for (const t of Object.values(r.seq.tracks)) for (const c of Object.values(t.clips)) end = Math.max(end, c.end)
    return timecode(end, r.seq.settings)
  }
  return ''
}

function openRow(r: Row): void {
  if (r.kind === 'bin') set({ currentBin: r.id, selectedItems: [] })
  else if (r.kind === 'asset') void placeAsset(r.id)
  else if (r.kind === 'media') {
    set({ sourceMediaId: r.id, sourceClip: null, sourceTime: r.item.in_point ?? 0 })
    focusPanel('source')
  } else {
    openSequence(r.id)
    set({ programTime: r.seq.playhead })
    focusPanel('timeline')
  }
}

function RowIcon({ r }: { r: Row }) {
  if (r.kind === 'asset') {
    const A = r.asset.kind === 'captions' ? Captions : r.asset.kind === 'template' ? Sparkles : Layers
    return <A size={14} color={`var(--label-${r.asset.label})`} style={{ flex: 'none' }} />
  }
  const color = r.kind === 'media' ? `var(--label-${r.item.label})` : r.kind === 'sequence' ? 'var(--label-forest)' : '#c9a64a'
  const Icon = r.kind === 'bin' ? Folder : r.kind === 'sequence' ? Clapperboard : r.item.kind === 'audio' ? Music : r.item.kind === 'image' ? Image : Film
  return <Icon size={14} color={color} style={{ flex: 'none' }} />
}

export function ProjectPanel() {
  const doc = useStore((s) => s.doc)
  const seq = useStore((s) => activeSequence(s))
  const currentBin = useStore((s) => s.currentBin)
  const selected = useStore((s) => s.selectedItems)
  const jobs = useStore((s) => s.jobs)
  const projects = useStore((s) => s.projects)
  const path = useStore((s) => s.path)
  const [query, setQuery] = useState('')
  const [view, setView] = useState<'list' | 'icon'>('list')
  const [dropping, setDropping] = useState(false)
  const [expanded, setExpanded] = useState<Record<string, boolean>>({})
  const [sort, setSort] = useState<{ key: SortKey; dir: 1 | -1 }>({ key: 'name', dir: 1 })

  // Count how many times each media item or nested sequence is used in the active sequence
  const usageMap = useMemo(() => {
    const counts: Record<string, number> = {}
    if (!seq) return counts
    for (const tr of Object.values(seq.tracks)) {
      for (const c of Object.values(tr.clips)) {
        const key = c.media_id ?? c.sequence_id
        if (key) counts[key] = (counts[key] ?? 0) + 1
      }
    }
    return counts
  }, [seq])

  const binId = currentBin && doc?.bins[currentBin] ? currentBin : doc?.root_bin_id
  const rows = useMemo<Row[]>(() => {
    if (!doc || !binId) return []
    const q = query.trim().toLowerCase()
    const sortVal = (r: Row): string | number => {
      if (sort.key === 'name') return r.name.toLowerCase()
      if (sort.key === 'usage') return usageMap[r.id] ?? 0
      if (sort.key === 'fps') {
        const v = r.kind === 'media' ? r.item.video : r.kind === 'sequence' ? r.seq.settings : null
        return v ? v.fps_num / v.fps_den : 0
      }
      if (sort.key === 'duration') {
        if (r.kind === 'media') return r.item.kind === 'image' ? 0 : r.item.duration
        if (r.kind === 'sequence') {
          let end = 0
          for (const tr of Object.values(r.seq.tracks)) for (const c of Object.values(tr.clips)) end = Math.max(end, c.end)
          return end
        }
        return 0
      }
      const dim = r.kind === 'media' ? r.item.video : r.kind === 'sequence' ? r.seq.settings : null
      return dim ? dim.width * dim.height : 0
    }
    const cmp = (a: Row, b: Row) => {
      // keep bins grouped at top when sorting by non-name columns
      if (sort.key !== 'name' && (a.kind === 'bin') !== (b.kind === 'bin')) return a.kind === 'bin' ? -1 : 1
      const va = sortVal(a), vb = sortVal(b)
      const d = typeof va === 'string' && typeof vb === 'string' ? va.localeCompare(vb) : Number(va) - Number(vb)
      return (d !== 0 ? d : a.name.localeCompare(b.name)) * sort.dir
    }
    if (q) {
      const flat: Row[] = [
        ...Object.values(doc.bins).filter((b) => b.parent_id).map((b) => ({ kind: 'bin' as const, id: b.id, name: b.name, depth: 0 })),
        ...Object.values(doc.sequences).map((s) => ({ kind: 'sequence' as const, id: s.id, name: s.name, seq: s, depth: 0 })),
        ...Object.values(doc.media).map((m) => ({ kind: 'media' as const, id: m.id, name: m.name, item: m, depth: 0 })),
        ...Object.values(doc.assets ?? {}).map((a) => ({ kind: 'asset' as const, id: a.id, name: a.name, asset: a, depth: 0 }))
      ]
      return flat.filter((r) => r.name.toLowerCase().includes(q)).sort(cmp)
    }
    const collect = (parentId: string, depth: number): Row[] => {
      const children: Row[] = [
        ...Object.values(doc.bins).filter((b) => b.parent_id === parentId).map((b) => ({ kind: 'bin' as const, id: b.id, name: b.name, depth })),
        ...Object.values(doc.sequences).filter((s) => s.bin_id === parentId).map((s) => ({ kind: 'sequence' as const, id: s.id, name: s.name, seq: s, depth })),
        ...Object.values(doc.media).filter((m) => m.bin_id === parentId).map((m) => ({ kind: 'media' as const, id: m.id, name: m.name, item: m, depth })),
        ...Object.values(doc.assets ?? {}).filter((a) => a.bin_id === parentId).map((a) => ({ kind: 'asset' as const, id: a.id, name: a.name, asset: a, depth }))
      ].sort(cmp)
      const res: Row[] = []
      for (const r of children) {
        res.push(r)
        if (view === 'list' && r.kind === 'bin' && expanded[r.id]) {
          res.push(...collect(r.id, depth + 1))
        }
      }
      return res
    }
    return collect(binId, 0)
  }, [doc, binId, query, expanded, sort, usageMap, view])

  const toggleSort = (key: SortKey) => setSort((s) => (s.key === key ? { key, dir: s.dir === 1 ? -1 : 1 } : { key, dir: 1 }))
  const sortArrow = (key: SortKey) => (sort.key === key ? (sort.dir === 1 ? ' ▲' : ' ▼') : '')

  if (!doc) return <div className="lm-panel" />
  const bin = doc.bins[binId!]
  const busy = new Set(Object.values(jobs).filter((j) => j.status === 'running' || j.status === 'queued').map((j) => j.media_id))

  const select = (e: React.MouseEvent, id: string) => {
    const s = get().selectedItems
    if (e.ctrlKey) set({ selectedItems: s.includes(id) ? s.filter((x) => x !== id) : [...s, id] })
    else if (e.shiftKey && s.length) {
      const ids = rows.map((r) => r.id)
      const a = ids.indexOf(s[s.length - 1])
      const b = ids.indexOf(id)
      set({ selectedItems: ids.slice(Math.min(a, b), Math.max(a, b) + 1) })
    } else if (!s.includes(id)) set({ selectedItems: [id] })
  }

  const onDragStart = (e: React.DragEvent, r: Row) => {
    const ids = selected.includes(r.id) ? selected : [r.id]
    e.dataTransfer.setData(DRAG_MIME, JSON.stringify(ids))
    e.dataTransfer.effectAllowed = 'copyMove'
    if (r.kind === 'media') {
      // The timeline draws the marked range; don't also carry a full source-row image.
      const blank = document.createElement('canvas')
      blank.width = blank.height = 1
      e.dataTransfer.setDragImage(blank, 0, 0)
    }
    setDraggedItems(ids)
  }

  const onDrop = async (e: React.DragEvent, targetBin?: string) => {
    e.preventDefault()
    setDropping(false)
    const internal = e.dataTransfer.getData(DRAG_MIME)
    if (internal) {
      const ids = (JSON.parse(internal) as string[]).filter((id) => id !== targetBin)
      if (targetBin && ids.length) await exec('bin.move_items', { item_ids: ids, bin_id: targetBin })
      return
    }
    const paths = [...e.dataTransfer.files].map((f) => window.lumina.pathForFile(f)).filter(Boolean)
    if (paths.length) await importFiles(paths)
  }

  const rowMenu = (e: React.MouseEvent, r?: Row) => {
    if (r && !selected.includes(r.id)) set({ selectedItems: [r.id] })
    let filePath = r ? null : path
    if (r?.kind === 'media') filePath = r.item.path
    if (r?.kind === 'asset') filePath = r.asset.path
    openContextMenu(e, [
      { label: t('New Bin'), action: 'file.newBin' },
      { label: t('New Sequence...'), action: 'file.newSequence' },
      { label: t('New Item > Adjustment Layer'), run: () => void newAdjustmentLayer() },
      'sep',
      { label: t('Import...'), action: 'file.import' },
      ...(filePath ? [explorerItem(filePath)] : []),
      'sep',
      { label: t('Rename'), action: 'clip.rename', disabled: !r },
      { label: t('Clear'), action: 'edit.clear', disabled: !r },
      'sep',
      {
        label: t('New Sequence From Clip'),
        disabled: !r || r.kind !== 'media',
        run: () => r && r.kind === 'media' && void exec('sequence.create_from_media', { media_id: r.id }).then(() => focusPanel('timeline'))
      },
      { label: t('Duplicate'), disabled: !r || r.kind !== 'sequence', run: () => r && void exec('sequence.duplicate', { sequence_id: r.id }) },
      ...(r && r.kind === 'asset' ? [{ label: r.asset.kind === 'captions' ? t('Place on a Caption Track') : t('Place at Playhead'), run: () => void placeAsset(r.id) }] : []),
      'sep',
      { label: t('Link Media...'), disabled: !r || r.kind !== 'media', run: () => r && r.kind === 'media' && linkMedia(r.id) },
      {
        label: t('Edit in Adobe Audition'),
        disabled: !r || r.kind !== 'media' || r.item.kind !== 'audio',
        run: () => {
          const doc = get().doc
          void openInAudition(get().selectedItems.map((id) => doc?.media[id]).filter((m) => m?.kind === 'audio').map((m) => m!.path))
        }
      },
      {
        label: r && r.kind === 'media' && r.item.offline ? t('Make Online') : t('Make Offline'),
        disabled: !r || r.kind !== 'media',
        run: () => {
          const ids = get().selectedItems.filter((id) => get().doc?.media[id])
          const offline = !(r && r.kind === 'media' && r.item.offline)
          void makeOffline(ids, offline)
        }
      },
      { label: t('Search for Missing Media...'), action: 'project.locateMedia' },
      { label: t('Scan Media (Offline / Duplicates)...'), action: 'project.scanMedia' }
    ])
  }

  return (
    <div
      className={`lm-panel lm-project ${dropping ? 'dropping' : ''}`}
      onDragOver={(e) => {
        e.preventDefault()
        if (e.dataTransfer.types.includes('Files')) setDropping(true)
      }}
      onDragLeave={() => setDropping(false)}
      onDrop={(e) => onDrop(e)}
      onContextMenu={(e) => rowMenu(e)}
    >
      {projects.length > 1 && (
        <div className="lm-project-tabs" data-project-tabs="">
          {projects.map((p) => (
            <div
              key={p.key}
              className={`tab ${p.active ? 'active' : ''}`}
              data-project-tab={p.name}
              title={p.path ?? p.name}
              onMouseDown={(e) => e.button === 0 && void activateProject(p.key)}
              onAuxClick={(e) => e.button === 1 && void closeProject(p.key)}
              onContextMenu={(e) => {
                e.stopPropagation()
                openContextMenu(e, [
                  explorerItem(p.path),
                  { label: t('Close Project'), run: () => void closeProject(p.key) },
                  { label: t('Close All Projects'), run: () => runAction('file.closeAllProjects') }
                ])
              }}
            >
              <span className="text">{p.name}{p.dirty ? ' *' : ''}</span>
              <button
                className="close"
                title={t('Close Project')}
                onMouseDown={(e) => e.stopPropagation()}
                onClick={() => void closeProject(p.key)}
              >
                <X size={11} />
              </button>
            </div>
          ))}
        </div>
      )}
      <div className="lm-toolbar lm-project-head">
        {bin?.parent_id ? (
          <button className="lm-iconbtn" title={t('Up one level')} onClick={() => set({ currentBin: bin.parent_id })}>
            <ChevronLeft size={15} />
          </button>
        ) : null}
        <span className="lm-project-title">{bin?.parent_id ? bin.name : `${path ? path.split(/[\\/]/).pop()!.replace(/\.lumina$/i, '') : doc.name}.lumina`}</span>
        <span className="lm-count">{rows.length} {t('items')}</span>
      </div>
      <div className="lm-toolbar">
        <div className="lm-search">
          <Search size={13} />
          <input placeholder="" value={query} onChange={(e) => setQuery(e.target.value)} />
        </div>
      </div>
      {view === 'list' ? (
        <div className="lm-project-list" onMouseDown={(e) => e.target === e.currentTarget && set({ selectedItems: [] })}>
          <div className="lm-project-row header">
            <span className="name sortable" onClick={() => toggleSort('name')}>{t('Name')}{sortArrow('name')}</span>
            <span className="sortable" onClick={() => toggleSort('fps')}>{t('Frame Rate')}{sortArrow('fps')}</span>
            <span className="sortable" onClick={() => toggleSort('duration')}>{t('Media Duration')}{sortArrow('duration')}</span>
            <span className="sortable" onClick={() => toggleSort('size')}>{t('Video Info')}{sortArrow('size')}</span>
            <span className="sortable" onClick={() => toggleSort('usage')}>Usage{sortArrow('usage')}</span>
          </div>
          {rows.map((r) => (
            <div
              key={r.id}
              className={`lm-project-row ${selected.includes(r.id) ? 'selected' : ''}`}
              draggable
              onDragStart={(e) => onDragStart(e, r)}
              onDragEnd={() => setDraggedItems([])}
              onDragOver={(e) => r.kind === 'bin' && e.preventDefault()}
              onDrop={(e) => {
                if (r.kind === 'bin') {
                  e.stopPropagation()
                  void onDrop(e, r.id)
                }
              }}
              onMouseDown={(e) => select(e, r.id)}
              onClick={(e) => { if (r.kind === 'media' && !e.ctrlKey && !e.shiftKey) openRow(r) }}
              onDoubleClick={() => openRow(r)}
              onContextMenu={(e) => rowMenu(e, r)}
            >
              <span className="name" style={{ paddingLeft: r.depth * 14 }}>
                {r.kind === 'bin' ? (
                  <button
                    className="twirl-bin"
                    onMouseDown={(e) => e.stopPropagation()}
                    onClick={(e) => {
                      e.stopPropagation()
                      setExpanded((ex) => ({ ...ex, [r.id]: !ex[r.id] }))
                    }}
                  >
                    {expanded[r.id] ? <ChevronDown size={12} /> : <ChevronRight size={12} />}
                  </button>
                ) : (
                  <span className="swatch" style={{ background: r.kind === 'media' ? `var(--label-${r.item.label})` : r.kind === 'sequence' ? 'var(--label-forest)' : 'transparent' }} />
                )}
                <RowIcon r={r} />
                <span className="text">{r.name}</span>
                {r.kind === 'media' && busy.has(r.id) && <span className="busy">{t('processing')}</span>}
                {r.kind === 'media' && r.item.offline && <span className="busy offline">{t('offline')}</span>}
              </span>
              <span>{r.kind === 'media' ? rateLabel(r.item.video?.fps_num, r.item.video?.fps_den) : r.kind === 'sequence' ? rateLabel(r.seq.settings.fps_num, r.seq.settings.fps_den) : ''}</span>
              <span>{durationLabel(r)}</span>
              <span>
                {r.kind === 'media' && r.item.video ? `${r.item.video.width} x ${r.item.video.height}` : r.kind === 'sequence' ? `${r.seq.settings.width} x ${r.seq.settings.height}` : ''}
              </span>
              <span className="usage">{usageMap[r.id] ? `${usageMap[r.id]}` : ''}</span>
            </div>
          ))}
          {!rows.length && <div className="lm-empty">{t('Import media to start')}<br />{t('(drag files here, or Ctrl+I)')}</div>}
        </div>
      ) : (
        <div className="lm-project-grid" onMouseDown={(e) => e.target === e.currentTarget && set({ selectedItems: [] })}>
          {rows.map((r) => (
            <div
              key={r.id}
              className={`lm-tile ${selected.includes(r.id) ? 'selected' : ''}`}
              draggable
              onDragStart={(e) => onDragStart(e, r)}
              onDragEnd={() => setDraggedItems([])}
              onMouseDown={(e) => select(e, r.id)}
              onClick={(e) => { if (r.kind === 'media' && !e.ctrlKey && !e.shiftKey) openRow(r) }}
              onDoubleClick={() => openRow(r)}
              onContextMenu={(e) => rowMenu(e, r)}
            >
              <div className="thumb">
                {r.kind === 'media' && r.item.thumbnail_path ? <img src={mediaUrl(r.item.thumbnail_path)} /> : <RowIcon r={r} />}
                <span className="dur">{durationLabel(r)}</span>
              </div>
              <div className="cap">
                <RowIcon r={r} />
                <span className="text">{r.name}</span>
              </div>
            </div>
          ))}
        </div>
      )}
      <div className="lm-toolbar lm-project-foot">
        <button className={`lm-iconbtn ${view === 'list' ? 'on' : ''}`} title={t('List View')} onClick={() => setView('list')}>
          <List size={15} />
        </button>
        <button className={`lm-iconbtn ${view === 'icon' ? 'on' : ''}`} title={t('Icon View')} onClick={() => setView('icon')}>
          <LayoutGrid size={15} />
        </button>
        <span style={{ flex: 1 }} />
        <button className="lm-iconbtn" title={t('New Bin')} onClick={() => runAction('file.newBin')}>
          <FolderPlus size={15} />
        </button>
        <button className="lm-iconbtn" title={t('New Item')} onClick={(e) => openContextMenu(e, [{ label: t('Sequence...'), action: 'file.newSequence' }, { label: t('Adjustment Layer'), run: () => void newAdjustmentLayer() }, { label: t('Import...'), action: 'file.import' }])}>
          <FilePlus2 size={15} />
        </button>
      </div>
    </div>
  )
}

