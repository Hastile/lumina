import { app, BrowserWindow, dialog, ipcMain, Menu, protocol, shell, type MenuItemConstructorOptions } from 'electron'
import { spawn, execFile, type ChildProcess } from 'node:child_process'
import { createReadStream, existsSync, mkdirSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { Readable } from 'node:stream'
import { createInterface } from 'node:readline'
import { setLocale, t, type Locale } from '../shared/i18n'
import { addRecent, clearRecent, defaultExportDir, setDefaultExportDir, lastDir, recentProjects, rememberPick, removeRecent, setDir, withDefaultDir, type Purpose } from './recent'

// Explorer-brokered launches do not inherit MCP's custom environment.
const launchHome = app.commandLine.getSwitchValue('lumina-home')
if (launchHome) process.env.LUMINA_HOME = resolve(launchHome)

// ---------------------------------------------------------------- media protocol
// Renderer loads media as lumina-media://file/<encodeURIComponent(path)>, with
// HTTP Range support so <video> can seek inside multi-GB files.

protocol.registerSchemesAsPrivileged([
  { scheme: 'lumina-media', privileges: { standard: true, secure: true, stream: true, supportFetchAPI: true, bypassCSP: true, corsEnabled: true } }
])

const MIME: Record<string, string> = {
  mp4: 'video/mp4', m4v: 'video/mp4', mov: 'video/quicktime', webm: 'video/webm', mkv: 'video/x-matroska',
  m4a: 'audio/mp4', mp3: 'audio/mpeg', wav: 'audio/wav', aac: 'audio/aac', flac: 'audio/flac', ogg: 'audio/ogg',
  png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', bmp: 'image/bmp',
  json: 'application/json'
}

function registerMediaProtocol(): void {
  protocol.handle('lumina-media', (request) => {
    const url = new URL(request.url)
    const path = decodeURIComponent(url.pathname.replace(/^\//, ''))
    let size: number
    try {
      size = statSync(path).size
    } catch {
      return new Response('not found', { status: 404 })
    }
    const ext = path.split('.').pop()?.toLowerCase() ?? ''
    const type = MIME[ext] ?? 'application/octet-stream'
    const range = request.headers.get('range')
    const headers: Record<string, string> = { 'Content-Type': type, 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*' }
    if (range) {
      const m = /bytes=(\d*)-(\d*)/.exec(range)
      let start = m && m[1] ? Number(m[1]) : 0
      let end = m && m[2] ? Number(m[2]) : size - 1
      if (m && !m[1] && m[2]) {
        start = size - Number(m[2])
        end = size - 1
      }
      end = Math.min(end, size - 1)
      if (start > end || start >= size) {
        return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } })
      }
      const stream = Readable.toWeb(createReadStream(path, { start, end })) as ReadableStream
      return new Response(stream, {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) }
      })
    }
    const stream = Readable.toWeb(createReadStream(path)) as ReadableStream
    return new Response(stream, { status: 200, headers: { ...headers, 'Content-Length': String(size) } })
  })
}

// ---------------------------------------------------------------- engine process

type EngineInfo = { host: string; port: number; token: string; pid: number }
let engineProc: ChildProcess | null = null
let engineInfo: EngineInfo | null = null
let engineError: string | null = null

function engineDir(): string {
  return process.env.LUMINA_ENGINE_DIR ?? resolve(app.getAppPath(), '..', 'engine')
}

// Packaged builds ship the frozen engine (PyInstaller) and FFmpeg under resources/.
function bundledEngine(): string | null {
  if (!app.isPackaged) return null
  const exe = join(process.resourcesPath, 'engine', process.platform === 'win32' ? 'lumina-engine.exe' : 'lumina-engine')
  return existsSync(exe) ? exe : null
}

function bundledFfmpegEnv(): Record<string, string> {
  if (!app.isPackaged) return {}
  const ext = process.platform === 'win32' ? '.exe' : ''
  const ffmpeg = join(process.resourcesPath, 'ffmpeg', `ffmpeg${ext}`)
  const ffprobe = join(process.resourcesPath, 'ffmpeg', `ffprobe${ext}`)
  return existsSync(ffmpeg) && existsSync(ffprobe) ? { LUMINA_FFMPEG: ffmpeg, LUMINA_FFPROBE: ffprobe } : {}
}

function startEngine(): Promise<EngineInfo> {
  return new Promise((resolvePromise, reject) => {
    const custom = process.env.LUMINA_ENGINE_CMD
    const bundled = bundledEngine()
    const [cmd, args] = custom
      ? [custom.split(' ')[0], [...custom.split(' ').slice(1), 'serve']]
      : bundled
        ? [bundled, ['serve']]
        : ['uv', ['run', '--project', engineDir(), 'lumina', 'serve']]
    args.push('--parent-pid', String(process.pid))
    const cwd = bundled && !custom ? dirname(bundled) : engineDir()
    const env = { ...process.env, ...bundledFfmpegEnv(), PYTHONUNBUFFERED: '1' }
    const proc = spawn(cmd, args, { cwd, windowsHide: true, env })
    engineProc = proc
    let stderr = ''
    proc.stderr?.on('data', (d) => {
      stderr += d.toString()
      process.stderr.write(`[engine] ${d}`)
    })
    const rl = createInterface({ input: proc.stdout! })
    rl.on('line', (line) => {
      try {
        const msg = JSON.parse(line)
        if (msg.ready) {
          engineInfo = { host: msg.host, port: msg.port, token: msg.token, pid: msg.pid }
          resolvePromise(engineInfo)
          return
        }
      } catch {
        /* plain log line */
      }
      console.log(`[engine] ${line}`)
    })
    proc.on('error', (err) => reject(new Error(`could not start engine (${cmd}): ${err.message}`)))
    proc.on('exit', (code) => {
      if (!engineInfo) reject(new Error(`engine exited (${code}): ${stderr.slice(-2000)}`))
      engineProc = null
    })
  })
}

function stopEngine(): void {
  const proc = engineProc
  if (!proc?.pid) return
  if (process.platform === 'win32') {
    // uv spawns python as a child; kill the whole tree
    execFile('taskkill', ['/pid', String(proc.pid), '/T', '/F'], () => undefined)
  } else {
    proc.kill('SIGTERM')
  }
  engineProc = null
}

// ---------------------------------------------------------------- menus
// Premiere's menu structure. Accelerators are display-only
// (registerAccelerator: false): the renderer's keymap owns every shortcut so
// panels can scope them, exactly like Premiere's keyboard shortcut contexts.

type Item = { label: string; action?: string; accel?: string; enabled?: boolean; submenu?: { label: string; action: string }[]; recent?: true } | 'sep'

const MENU: Record<string, Item[]> = {
  File: [
    { label: 'New Project...', action: 'file.newProject', accel: 'Ctrl+Alt+N' },
    { label: 'New Project from Template...', action: 'file.newFromTemplate' },
    { label: 'New Sequence...', action: 'file.newSequence', accel: 'Ctrl+N' },
    { label: 'New Bin', action: 'file.newBin', accel: 'Ctrl+/' },
    'sep',
    { label: 'Open Project...', action: 'file.open', accel: 'Ctrl+O' },
    { label: 'Open Premiere Pro Project (.prproj)...', action: 'file.open' },
    { label: 'Open Recent', recent: true },
    'sep',
    { label: 'Close Project', action: 'file.closeProject', accel: 'Ctrl+Shift+W' },
    { label: 'Close All Projects', action: 'file.closeAllProjects' },
    'sep',
    { label: 'Save', action: 'file.save', accel: 'Ctrl+S' },
    { label: 'Save As...', action: 'file.saveAs', accel: 'Ctrl+Shift+S' },
    'sep',
    { label: 'Import...', action: 'file.import', accel: 'Ctrl+I' },
    { label: 'Import Captions...', action: 'file.importCaptions' },
    { label: 'Export Media...', action: 'file.export', accel: 'Ctrl+M' },
    { label: 'Export Frame...', action: 'file.exportFrame', accel: 'Ctrl+Shift+E' },
    { label: 'Export Captions (SRT)...', action: 'file.exportCaptions' },
    'sep',
    { label: 'Search for Missing Media...', action: 'project.locateMedia' },
    { label: 'Scan Media (Offline / Duplicates)...', action: 'project.scanMedia' },
    'sep',
    { label: 'Exit', action: 'app.quit', accel: 'Ctrl+Q' }
  ],
  Edit: [
    { label: 'Undo', action: 'edit.undo', accel: 'Ctrl+Z' },
    { label: 'Redo', action: 'edit.redo', accel: 'Ctrl+Shift+Z' },
    'sep',
    { label: 'Cut', action: 'edit.cut', accel: 'Ctrl+X' },
    { label: 'Copy', action: 'edit.copy', accel: 'Ctrl+C' },
    { label: 'Paste', action: 'edit.paste', accel: 'Ctrl+V' },
    { label: 'Paste Insert', action: 'edit.pasteInsert', accel: 'Ctrl+Shift+V' },
    { label: 'Paste Attributes...', action: 'edit.pasteAttributes', accel: 'Ctrl+Alt+V' },
    { label: 'Clear', action: 'edit.clear', accel: 'Delete' },
    { label: 'Ripple Delete', action: 'edit.rippleDelete', accel: 'Shift+Delete' },
    'sep',
    { label: 'Select All', action: 'edit.selectAll', accel: 'Ctrl+A' },
    { label: 'Deselect All', action: 'edit.deselectAll', accel: 'Ctrl+Shift+A' },
    'sep',
    { label: 'Keyboard Shortcuts...', action: 'edit.keyboardShortcuts', accel: 'Ctrl+Alt+K' },
    { label: 'Media Cache...', action: 'edit.mediaCache' }
  ],
  Clip: [
    { label: 'Rename...', action: 'clip.rename' },
    { label: 'Nest...', action: 'clip.nest' },
    { label: 'Un-nest', action: 'clip.unnest' },
    { label: 'Speed/Duration...', action: 'clip.speed', accel: 'Ctrl+R' },
    { label: 'Reverse Speed', action: 'clip.reverse' },
    { label: 'Audio Gain...', action: 'clip.audioGain', accel: 'G' },
    'sep',
    { label: 'Frame Hold Options...', action: 'clip.frameHoldOptions' },
    { label: 'Add Frame Hold', action: 'clip.addFrameHold' },
    { label: 'Insert Frame Hold Segment', action: 'clip.insertFrameHold' },
    { label: 'Scene Edit Detection', action: 'clip.sceneEditDetection' },
    'sep',
    { label: 'Insert', action: 'clip.insert', accel: ',' },
    { label: 'Overwrite', action: 'clip.overwrite', accel: '.' },
    'sep',
    { label: 'Enable', action: 'clip.enable', accel: 'Shift+E' },
    { label: 'Link', action: 'clip.link', accel: 'Ctrl+L' }
  ],
  Sequence: [
    { label: 'Add Edit', action: 'sequence.addEdit', accel: 'Ctrl+K' },
    { label: 'Add Edit to All Tracks', action: 'sequence.addEditAll', accel: 'Ctrl+Shift+K' },
    'sep',
    { label: 'Lift', action: 'sequence.lift', accel: ';' },
    { label: 'Extract', action: 'sequence.extract', accel: "'" },
    'sep',
    { label: 'Apply Video Transition', action: 'sequence.applyVideoTransition', accel: 'Ctrl+D' },
    { label: 'Apply Audio Transition', action: 'sequence.applyAudioTransition', accel: 'Ctrl+Shift+D' },
    { label: 'Apply Default Transitions to Selection', action: 'sequence.applyDefaultTransitions', accel: 'Shift+D' },
    'sep',
    { label: 'Ripple Trim Previous Edit to Playhead', action: 'sequence.rippleTrimPrev', accel: 'Q' },
    { label: 'Ripple Trim Next Edit to Playhead', action: 'sequence.rippleTrimNext', accel: 'W' },
    'sep',
    { label: 'Snap in Timeline', action: 'sequence.toggleSnap', accel: 'S' },
    'sep',
    { label: 'Remove Silence...', action: 'sequence.removeSilence' },
    { label: 'Remove Black Frames...', action: 'sequence.removeBlack' },
    'sep',
    { label: 'Add Tracks...', action: 'sequence.addTracks' },
    { label: 'Add Caption Track', action: 'sequence.addCaptionTrack' }
  ],
  Markers: [
    { label: 'Mark In', action: 'markers.markIn', accel: 'I' },
    { label: 'Mark Out', action: 'markers.markOut', accel: 'O' },
    { label: 'Mark Clip', action: 'markers.markClip', accel: 'X' },
    'sep',
    { label: 'Go to In', action: 'markers.goIn', accel: 'Shift+I' },
    { label: 'Go to Out', action: 'markers.goOut', accel: 'Shift+O' },
    'sep',
    { label: 'Clear In and Out', action: 'markers.clearInOut', accel: 'Ctrl+Shift+X' },
    'sep',
    { label: 'Add Marker', action: 'markers.add', accel: 'M' }
  ],
  'Graphics and Titles': [
    { label: 'New Layer > Text', action: 'graphics.newText', accel: 'Ctrl+T' },
    { label: 'New Layer > Rectangle', action: 'graphics.newRectangle', accel: 'Ctrl+Alt+R' },
    { label: 'New Layer > Ellipse', action: 'graphics.newEllipse', accel: 'Ctrl+Alt+E' },
    'sep',
    { label: 'Import Text Styles...', action: 'graphics.importTextStyles' },
    { label: 'Add Caption', action: 'sequence.addCaption' },
    { label: 'Caption Track Style...', action: 'caption.style' },
    { label: 'Upgrade Caption to Graphic', action: 'caption.upgrade' }
  ],
  View: [
    { label: 'Zoom In', action: 'view.zoomIn', accel: '=' },
    { label: 'Zoom Out', action: 'view.zoomOut', accel: '-' },
    { label: 'Zoom to Sequence', action: 'view.zoomFit', accel: '\\' },
    'sep',
    'sep',
    { label: 'Language', submenu: [{ label: '한국어', action: 'view.locale.ko' }, { label: 'English', action: 'view.locale.en' }] },
    'sep',
    { label: 'Toggle Developer Tools', action: 'app.devtools', accel: 'Ctrl+Shift+I' }
  ],
  Window: [
    { label: 'Workspaces > Editing', action: 'window.workspace.editing', accel: 'Alt+Shift+2' },
    { label: 'Reset to Saved Layout', action: 'window.resetLayout', accel: 'Alt+Shift+0' },
    { label: 'Save Changes to This Workspace', action: 'window.saveLayout' },
    { label: 'Lock Workspace', action: 'window.lockLayout' },
    'sep',
    { label: 'Project', action: 'window.project', accel: 'Shift+1' },
    { label: 'Source Monitor', action: 'window.source', accel: 'Shift+2' },
    { label: 'Timelines', action: 'window.timeline', accel: 'Shift+3' },
    { label: 'Program Monitor', action: 'window.program', accel: 'Shift+4' },
    { label: 'Effect Controls', action: 'window.effectControls', accel: 'Shift+5' },
    { label: 'Audio Clip Mixer', action: 'window.audioMixer', accel: 'Shift+6' },
    { label: 'Effects', action: 'window.effects', accel: 'Shift+7' },
    { label: 'Media Browser', action: 'window.mediaBrowser', accel: 'Shift+8' },
    { label: 'Tools', action: 'window.tools' },
    { label: 'Audio Meters', action: 'window.audioMeters' },
    'sep',
    { label: 'Essential Sound', action: 'window.essentialSound' },
    { label: 'History', action: 'window.history' },
    { label: 'Lumetri Color', action: 'window.lumetri' },
    { label: 'Properties', action: 'window.properties' },
    { label: 'Metadata', action: 'window.metadata' },
    { label: 'Text', action: 'window.text' },
    { label: 'Source Review', action: 'window.sourceReview' },
    { label: 'Audio Track Mixer', action: 'window.audioTrackMixer' },
    { label: 'Motion Bro', action: 'window.motionBro' },
    { label: 'Graphic Templates', action: 'window.graphicTemplates' }
  ],
  Help: [{ label: 'Lumina Help', action: 'help.docs' }]
}

/** File > Open Recent: full paths like Premiere, newest first, then Clear. */
function recentMenu(send: (action: string) => () => void): MenuItemConstructorOptions[] {
  const paths = recentProjects()
  if (!paths.length) return [{ label: t('(none)'), enabled: false }]
  return [
    ...paths.map((p) => ({ label: p.replace(/&/g, '&&'), click: send(`file.openRecent:${p}`) })),
    { type: 'separator' as const },
    { label: t('Clear'), click: () => {
      clearRecent()
      rebuildMenus()
    } }
  ]
}

function rebuildMenus(): void {
  const win = BrowserWindow.getAllWindows()[0]
  if (win) buildMenu(win)
}

function buildMenu(win: BrowserWindow): void {
  const send = (action: string) => () => {
    if (action === 'app.quit') return app.quit()
    if (action === 'app.devtools') return win.webContents.toggleDevTools()
    if (action === 'help.docs') return shell.openExternal('https://github.com/')
    win.webContents.send('menu:action', action)
  }
  const template: MenuItemConstructorOptions[] = Object.entries(MENU).map(([label, items]) => ({
    label: t(label, { menu: true }),
    submenu: items.map((it): MenuItemConstructorOptions =>
      it === 'sep'
        ? { type: 'separator' }
        : it.recent
          ? { label: t(it.label), submenu: recentMenu(send) }
          : it.submenu
          ? { label: t(it.label), submenu: it.submenu.map((sub) => ({ label: sub.label, click: send(sub.action) })) }
          : {
            label: t(it.label),
            enabled: it.enabled ?? true,
            accelerator: it.accel && /^(Ctrl|Alt|Shift)/.test(it.accel) && it.accel.includes('+') ? it.accel.replace('Ctrl', 'CmdOrCtrl') : undefined,
            registerAccelerator: false,
            click: it.action ? send(it.action) : undefined
          }
    )
  }))
  Menu.setApplicationMenu(Menu.buildFromTemplate(template))
}

// ---------------------------------------------------------------- window

function createWindow(): BrowserWindow {
  const win = new BrowserWindow({
    width: 1600,
    height: 960,
    minWidth: 1024,
    minHeight: 640,
    backgroundColor: '#1d1d1d',
    title: 'Lumina',
    show: false,
    webPreferences: {
      preload: join(__dirname, '../preload/index.cjs'),
      contextIsolation: true,
      sandbox: false
    }
  })
  win.once('ready-to-show', () => {
    win.maximize()
    win.show()
  })
  buildMenu(win)
  // Closing asks the renderer first: unsaved projects get Save / Don't Save / Cancel, and the
  // renderer answers with app:confirmClose. A dead renderer does not keep the window open.
  win.on('close', (e) => {
    if (closeConfirmed.has(win) || win.webContents.isCrashed() || win.webContents.isLoading()) return
    e.preventDefault()
    win.webContents.send('app:closeRequest')
  })
  win.webContents.on('render-process-gone', () => closeConfirmed.add(win))
  // Alt used with the mouse (Alt-drag duplicates a clip): its release must not put Windows' focus on
  // the menu bar, where the next keys would go
  win.webContents.on('before-input-event', (e, input) => {
    if (input.key !== 'Alt') return
    if (input.type === 'keyDown') altGestures.delete(win.webContents.id)
    else if (altGestures.delete(win.webContents.id)) e.preventDefault()
  })
  // Test hook: LUMINA_CAPTURE=out.png [LUMINA_CAPTURE_DELAY=ms] saves a screenshot.
  // Repeats every LUMINA_CAPTURE_EVERY ms when set (out.png is overwritten).
  if (process.env.LUMINA_CAPTURE) {
    const shot = async () => {
      const img = await win.webContents.capturePage()
      writeFileSync(process.env.LUMINA_CAPTURE!, img.toPNG())
    }
    win.webContents.once('did-finish-load', () => {
      setTimeout(() => {
        void shot()
        const every = Number(process.env.LUMINA_CAPTURE_EVERY || 0)
        if (every) setInterval(() => void shot(), every)
      }, Number(process.env.LUMINA_CAPTURE_DELAY || 6000))
    })
  }
  if (process.env.ELECTRON_RENDERER_URL) {
    win.loadURL(process.env.ELECTRON_RENDERER_URL)
  } else {
    win.loadFile(join(__dirname, '../renderer/index.html'))
  }
  return win
}

const closeConfirmed = new WeakSet<BrowserWindow>()
const altGestures = new Set<number>()
ipcMain.on('app:altGesture', (e) => altGestures.add(e.sender.id))
ipcMain.handle('app:confirmClose', (e) => {
  const win = BrowserWindow.fromWebContents(e.sender)
  if (!win) return
  closeConfirmed.add(win)
  win.close()
})

ipcMain.handle('engine:info', async () => {
  if (engineInfo) return { ok: true, info: engineInfo }
  return { ok: false, error: engineError ?? 'engine starting' }
})

// file dialogs start in the last folder used for the same purpose (project, import, export)
ipcMain.handle('dialog:open', async (e, opts: Electron.OpenDialogOptions, purpose: Purpose = 'any') => {
  const win = BrowserWindow.fromWebContents(e.sender)!
  const res = await dialog.showOpenDialog(win, withDefaultDir(opts, purpose))
  if (res.canceled || !res.filePaths.length) return []
  rememberPick(purpose, res.filePaths[0])
  return res.filePaths
})

ipcMain.handle('dialog:save', async (e, opts: Electron.SaveDialogOptions, purpose: Purpose = 'any') => {
  const win = BrowserWindow.fromWebContents(e.sender)!
  const res = await dialog.showSaveDialog(win, withDefaultDir(opts, purpose))
  if (res.canceled || !res.filePath) return null
  rememberPick(purpose, res.filePath)
  return res.filePath
})

ipcMain.handle('recent:add', (_e, path: string) => {
  addRecent(path)
  rebuildMenus()
})
ipcMain.handle('recent:remove', (_e, path: string) => {
  removeRecent(path)
  rebuildMenus()
})
ipcMain.handle('recent:list', () => recentProjects())
ipcMain.handle('recent:lastDir', (_e, purpose: Purpose) => lastDir(purpose))
ipcMain.handle('recent:setDir', (_e, purpose: Purpose, dir: string) => setDir(purpose, dir))
ipcMain.handle('export:defaultDir', (_e, projectPath?: string | null) => defaultExportDir(projectPath))
ipcMain.handle('export:setDefaultDir', (_e, dir: string) => setDefaultExportDir(dir))

ipcMain.handle('app:setLocale', (e, locale: Locale) => {
  setLocale(locale)
  const win = BrowserWindow.fromWebContents(e.sender)
  if (win) buildMenu(win)
})

ipcMain.handle('shell:showItem', (_e, path: string) => shell.showItemInFolder(path))

/** The newest installed Adobe Audition (LUMINA_AUDITION overrides). */
function auditionExe(): string | null {
  if (process.env.LUMINA_AUDITION) return existsSync(process.env.LUMINA_AUDITION) ? process.env.LUMINA_AUDITION : null
  const roots = [...new Set([process.env.ProgramW6432, process.env.ProgramFiles, 'C:\\Program Files'].filter(Boolean) as string[])]
  const found: { exe: string; year: number }[] = []
  for (const root of roots) {
    let names: string[] = []
    try {
      names = readdirSync(join(root, 'Adobe')).filter((n) => /^Adobe Audition/i.test(n))
    } catch {
      continue
    }
    for (const n of names) {
      const exe = join(root, 'Adobe', n, 'Adobe Audition.exe')
      if (existsSync(exe)) found.push({ exe, year: Number(/(\d{4})/.exec(n)?.[1] ?? 0) })
    }
  }
  return found.sort((a, b) => b.year - a.year)[0]?.exe ?? null
}

// Edit in Adobe Audition: Audition opens the files (a running Audition takes them in); saving there is
// picked up by the engine's hot reload
ipcMain.handle('audition:open', (_e, paths: string[]) => {
  const exe = auditionExe()
  if (!exe) return { ok: false, error: t('Adobe Audition is not installed.') }
  try {
    spawn(exe, paths, { detached: true, stdio: 'ignore' }).unref()
    return { ok: true }
  } catch (err) {
    return { ok: false, error: (err as Error).message }
  }
})
ipcMain.handle('app:videosDir', () => app.getPath('videos'))

ipcMain.handle('window:setTitle', (e, title: string) => {
  BrowserWindow.fromWebContents(e.sender)?.setTitle(title)
})

// Opening a .lumina from Explorer (file association) passes its path on the command line. The
// renderer takes the queued paths once the engine is connected; a second launch hands its paths to
// the running window instead of starting another app.
const pendingOpen: string[] = []
const launchFiles = (argv: string[]): string[] =>
  argv.slice(1).filter((a) => /\.(lumina|prproj)$/i.test(a) && existsSync(a)).map((a) => resolve(a))
pendingOpen.push(...launchFiles(process.argv))

// Development, unpacked and installed builds belong to the same interactive editor.
// Test/custom homes remain isolated; explicit Electron profile switches take precedence.
app.setName('Lumina')
if (!app.commandLine.hasSwitch('user-data-dir')) {
  const profile = process.env.LUMINA_HOME ? join(process.env.LUMINA_HOME, 'gui') : join(app.getPath('appData'), 'Lumina')
  // Chromium's singleton lock requires the profile directory to exist already.
  mkdirSync(profile, { recursive: true })
  app.setPath('userData', profile)
}
const ownsInstance = app.requestSingleInstanceLock()
if (!ownsInstance) app.quit()
app.on('second-instance', (_e, argv) => {
  const win = BrowserWindow.getAllWindows()[0]
  pendingOpen.push(...launchFiles(argv))
  if (!win) return
  if (win.isMinimized()) win.restore()
  win.focus()
  win.webContents.send('app:openFiles')
})
ipcMain.handle('app:takeOpenFiles', () => pendingOpen.splice(0))

// app.quit() alone does not cancel a queued whenReady callback. A rejected second
// launch must not start an invisible engine and steal the discovery file.
if (ownsInstance) app.whenReady().then(async () => {
  registerMediaProtocol()
  const enginePromise = startEngine().catch((err: Error) => {
    engineError = err.message
    console.error(err.message)
  })
  createWindow()
  await enginePromise
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow()
  })
})

app.on('window-all-closed', () => {
  stopEngine()
  if (process.platform !== 'darwin') app.quit()
})

// (not before-quit: a window may still ask to save, which needs the engine, or cancel the quit)
app.on('will-quit', stopEngine)
