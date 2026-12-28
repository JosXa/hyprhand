import { createConnection } from 'node:net'
import path from 'node:path'
import { prepareSession, run } from './session.js'

export function hyprctlJson(...args) {
  return JSON.parse(run('hyprctl', ['-j', ...args]) || 'null')
}

function hyprctl(command, lua) {
  const output = run('hyprctl', [command, lua]).trim()
  if (output && output !== 'ok') throw new Error(`hyprctl ${command} ${lua}: ${output}`)
}

export function luaValue(value) {
  if (typeof value === 'string') return `"${value.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`
  if (typeof value !== 'object') return String(value)
  return `{ ${Object.entries(value).map(([key, item]) => `${key} = ${luaValue(item)}`).join(', ')} }`
}

export function dispatcher(name, ...args) {
  return `hl.dsp.${name}(${args.map(luaValue).join(', ')})`
}

export function dispatch(expression) {
  hyprctl('dispatch', expression)
}

export function option(name) {
  return hyprctlJson('getoption', name)
}

export function setOption(name, value) {
  hyprctl('eval', `hl.config(${luaValue(name.split(':').reduceRight((inner, key) => ({ [key]: inner }), value))})`)
}

export function monitors() {
  return hyprctlJson('monitors')
}

export function workspaces() {
  return hyprctlJson('workspaces')
}

export function cursorPosition() {
  return hyprctlJson('cursorpos')
}

export function pointerMotion(x, y, at, outputs = monitors) {
  const dx = Math.round(x) - at.x
  const dy = Math.round(y) - at.y
  if (dx || dy) return { start: at, dx, dy }
  const step = outputs().some((m) => m.x === at.x) ? 1 : -1
  return { start: { x: at.x + step, y: at.y }, dx: -step, dy: 0 }
}

export function moveCursor(x, y) {
  const { start, dx, dy } = pointerMotion(x, y, cursorPosition())
  dispatch(dispatcher('cursor.move', start))
  run('wlrctl', ['pointer', 'move', String(dx), String(dy)])
}

export function watchFocus(onFocus) {
  prepareSession()
  const socket = createConnection(path.join(process.env.XDG_RUNTIME_DIR, 'hypr', process.env.HYPRLAND_INSTANCE_SIGNATURE, '.socket2.sock'))
  let pending = ''
  socket.setEncoding('utf8')
  socket.on('data', (chunk) => {
    const lines = (pending + chunk).split('\n')
    pending = lines.pop()
    for (const line of lines) {
      const match = /^activewindowv2>>(.*)$/.exec(line)
      if (match) onFocus(match[1] ? `0x${match[1].replace(/^0x/, '')}` : null)
    }
  })
  return new Promise((resolve, reject) => {
    socket.once('error', reject)
    socket.once('connect', () => resolve(() => socket.destroy()))
  })
}

export function activeWindowAddress() {
  return hyprctlJson('activewindow')?.address || null
}

export function layerNamespaces() {
  const names = Object.values(hyprctlJson('layers') ?? {}).flatMap((monitor) => Object.values(monitor.levels ?? {}).flat().map((layer) => layer.namespace))
  return [...new Set(names)].filter((name) => name && name !== 'hyprhand')
}

export function assertFocusAvailable() {
  const layer = run('hyprctl', ['repl', `for _, layer in ipairs(hl.get_layers()) do
    if layer.mapped and layer.layer >= 2 and layer.keyboard_interactivity == 1 then
      return layer.namespace
    end
  end
  return ""`]).trim()
  if (layer) throw new Error(`The ${layer} layer holds exclusive keyboard focus. Try again after it closes.`)
}

export function focusAddress(address) {
  assertFocusAvailable()
  dispatch(dispatcher('focus', { window: `address:${address}` }))
}

function windowId(address) {
  return `w${address.slice(-4)}`
}

export function listWindows({ all = false } = {}) {
  const visibleWorkspaces = new Set()
  for (const monitor of monitors()) {
    for (const workspace of [monitor.activeWorkspace, monitor.specialWorkspace]) {
      if (workspace?.name) visibleWorkspaces.add(workspace.name)
    }
  }
  const activeAddress = activeWindowAddress()
  return hyprctlJson('clients')
    .filter((client) => client.mapped && !client.hidden && client.size[0] > 1 && client.size[1] > 1)
    .map((client) => ({
      id: windowId(client.address),
      address: client.address,
      app: client.class || client.initialClass || '',
      title: client.title || '',
      pid: client.pid,
      bounds: [client.at[0], client.at[1], client.size[0], client.size[1]],
      workspace: client.workspace?.name ?? null,
      workspaceId: client.workspace?.id ?? null,
      floating: Boolean(client.floating),
      pinned: Boolean(client.pinned),
      visible: visibleWorkspaces.has(client.workspace?.name),
      focused: client.address === activeAddress,
      xwayland: client.xwayland,
      focusRank: client.focusHistoryID,
    }))
    .filter((window) => all || window.visible)
    .sort((a, b) => a.focusRank - b.focusRank)
}

export function resolveWindow(target, windows = listWindows({ all: true })) {
  const needle = String(target ?? '')
  if (!needle.trim()) throw new Error('A window is required: an id, an app or part of a title')
  const exact = windows.find((window) => window.id === needle || window.address === needle || `address:${window.address}` === needle)
  if (exact) return exact
  const lowered = needle.toLowerCase()
  const byClass = windows.filter((window) => window.app.toLowerCase() === lowered)
  if (byClass.length) return preferVisible(byClass)
  const pattern = new RegExp(needle, 'i')
  const byText = windows.filter((window) => pattern.test(window.app) || pattern.test(window.title))
  if (byText.length) return preferVisible(byText)
  throw noWindowError(`No window matches "${target}". Run "hyprhand windows --all" to list windows.`)
}

function preferVisible(windows) {
  return windows.find((window) => window.visible) ?? windows[0]
}

export function noWindowError(message) {
  return Object.assign(new Error(message), { code: 'NO_WINDOW' })
}
