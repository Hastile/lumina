import { useEffect } from 'react'
import { t } from '@shared/i18n'
import { DockviewReact, type DockviewReadyEvent, type IDockviewPanelProps } from 'dockview-react'
import { Home } from 'lucide-react'
import { openProjectPath } from './actions/actions'
import { installKeymap } from './actions/keymap'
import { restoreLayout, setDockApi } from './layout/dock'
import { ChoiceHost, ContextMenuHost, DialogHost, Toasts } from './layout/Chrome'
import { MediaCacheDialog } from './layout/MediaCacheDialog'
import { ExportDialog, RenderQueue } from './layout/ExportDialog'
import { ShortcutsDialog } from './layout/ShortcutsDialog'
import { SpeedDialog } from './layout/SpeedDialog'
import { HistoryPanel } from './panels/HistoryPanel'
import { connectEngine, set, useStore, type PanelId } from './state/store'
import { ProjectPanel } from './panels/ProjectPanel'
import { ProgramMonitor, SourceMonitor } from './panels/Monitors'
import { TimelinePanel } from './timeline/TimelinePanel'
import { EffectControlsPanel } from './panels/EffectControls'
import { ToolsPanel } from './panels/ToolsPanel'
import { MediaBrowserPanel } from './panels/Placeholders'
import { AudioClipMixerPanel, AudioMeters, AudioTrackMixerPanel } from './panels/Audio'
import { EffectsPanel } from './panels/EffectsPanel'
import { GraphicTemplatesPanel, LumetriPanel, MetadataPanel, PropertiesPanel } from './panels/RightPanels'
import { EssentialSoundPanel } from './panels/EssentialSound'
import { SourceReviewPanel } from './panels/SourceReviewPanel'
import { MotionBroPanel } from './panels/MotionBroPanel'
import { TextPanel } from './panels/TextPanel'

const panel = (id: PanelId, C: React.FC) => {
  const Wrapped = (_: IDockviewPanelProps) => (
    <div style={{ height: '100%' }} onMouseDownCapture={() => useStore.getState().focusedPanel !== id && set({ focusedPanel: id })}>
      <C />
    </div>
  )
  Wrapped.displayName = `Panel(${id})`
  return Wrapped
}

const components: Record<string, React.FunctionComponent<IDockviewPanelProps>> = {
  project: panel('project', ProjectPanel),
  source: panel('source', SourceMonitor),
  program: panel('program', ProgramMonitor),
  timeline: panel('timeline', TimelinePanel),
  effectControls: panel('effectControls', EffectControlsPanel),
  audioMixer: panel('audioMixer', AudioClipMixerPanel),
  effects: panel('effects', EffectsPanel),
  mediaBrowser: panel('mediaBrowser', MediaBrowserPanel),
  tools: panel('tools', ToolsPanel),
  audioMeters: panel('audioMeters', AudioMeters),
  essentialSound: panel('essentialSound', EssentialSoundPanel),
  lumetri: panel('lumetri', LumetriPanel),
  properties: panel('properties', PropertiesPanel),
  metadata: panel('metadata', MetadataPanel),
  text: panel('text', TextPanel),
  sourceReview: panel('sourceReview', SourceReviewPanel),
  audioTrackMixer: panel('audioTrackMixer', AudioTrackMixerPanel),
  motionBro: panel('motionBro', MotionBroPanel),
  graphicTemplates: panel('graphicTemplates', GraphicTemplatesPanel),
  history: panel('history', HistoryPanel)
}

const LUMINA_THEME = { name: 'lumina', className: 'dockview-theme-lumina', colorScheme: 'dark' as const, gap: 4 }

// Premiere 2025+ header: no workspace tabs, project name centered.
function TopBar() {
  const connected = useStore((s) => s.connected)
  const history = useStore((s) => s.history)
  const path = useStore((s) => s.path)
  const name = useStore((s) => s.doc?.name)
  const title = path ? path.split(/[\\/]/).pop()!.replace(/\.lumina$/, '') : name ?? 'Untitled'
  return (
    <div className="lm-topbar">
      <span className="home">
        <Home size={15} />
      </span>
      <span className="title">
        {title}
        {history.dirty ? ' *' : ''}
      </span>
      <span className="status">
        {history.in_transaction && <span>{t('Transaction open')}</span>}
        <span>
          <span className={`dot ${connected ? '' : 'off'}`} />
          {connected ? 'Engine' : 'Engine offline'}
        </span>
      </span>
    </div>
  )
}

export function App() {
  const fatal = useStore((s) => s.fatal)
  const docName = useStore((s) => s.doc?.name)
  const path = useStore((s) => s.path)
  const dirty = useStore((s) => s.history.dirty)

  useEffect(() => {
    // files from Explorer open once the engine is up
    const openLaunchFiles = async () => {
      if (!useStore.getState().connected) return
      for (const p of await window.lumina.takeOpenFiles()) await openProjectPath(p)
    }
    void connectEngine().then(openLaunchFiles)
    const offOpen = window.lumina.onOpenFiles(() => void openLaunchFiles())
    const offKeys = installKeymap()
    return () => {
      offOpen()
      offKeys()
    }
  }, [])

  useEffect(() => {
    void window.lumina.setTitle(`Lumina - ${path ?? docName ?? 'Untitled'}${dirty ? ' *' : ''}`)
  }, [docName, path, dirty])

  const onReady = (e: DockviewReadyEvent) => {
    setDockApi(e.api)
    restoreLayout(e.api)
  }

  return (
    <div className="lm-app">
      <TopBar />
      <div className="lm-dock">
        <DockviewReact theme={LUMINA_THEME} components={components} onReady={onReady} />
      </div>
      <DialogHost />
      <ExportDialog />
      <ShortcutsDialog />
      <SpeedDialog />
      <MediaCacheDialog />
      <ChoiceHost />
      <RenderQueue />
      <ContextMenuHost />
      <Toasts />
      {fatal && (
        <div className="lm-fatal">
          <div>
            <b>{t('The Lumina engine could not start.')}</b>
            {'\n\n'}
            {fatal}
            {'\n\n'}Check that uv and FFmpeg are installed, or set LUMINA_ENGINE_CMD.
          </div>
        </div>
      )}
    </div>
  )
}
