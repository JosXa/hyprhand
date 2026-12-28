import { spawn } from 'node:child_process'
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import { activeWindowAddress, assertFocusAvailable, cursorPosition, focusAddress, layerNamespaces, moveCursor, option, setOption, watchFocus } from './hypr.js'
import { hasCommand, run, sleep, stateDir, targetsNestedHyprland } from './session.js'

const buttonCodes = { left: 0x00, right: 0x01, middle: 0x02, back: 0x06, forward: 0x05 }
const keyAliases = {
  enter: 'Return', return: 'Return', esc: 'Escape', escape: 'Escape', tab: 'Tab', space: 'space',
  backspace: 'BackSpace', bs: 'BackSpace', delete: 'Delete', del: 'Delete', insert: 'Insert', ins: 'Insert',
  up: 'Up', down: 'Down', left: 'Left', right: 'Right', home: 'Home', end: 'End',
  pageup: 'Prior', pgup: 'Prior', pagedown: 'Next', pgdn: 'Next', menu: 'Menu', print: 'Print',
  plus: 'plus', minus: 'minus', comma: 'comma', period: 'period', slash: 'slash', backslash: 'backslash',
  semicolon: 'semicolon', apostrophe: 'apostrophe', grave: 'grave', equal: 'equal',
}
const modifierAliases = {
  ctrl: 'ctrl', control: 'ctrl', shift: 'shift', alt: 'alt', altgr: 'altgr',
  super: 'logo', win: 'logo', meta: 'logo', cmd: 'logo', logo: 'logo',
}

function lockDir() {
  return path.join(stateDir(), 'input.lock')
}

function processAlive(pid) {
  try {
    process.kill(pid, 0)
    return true
  } catch {
    return false
  }
}

async function withInputLock(action, { timeoutMs = 20000 } = {}) {
  const dir = lockDir()
  const deadline = Date.now() + timeoutMs
  for (;;) {
    try {
      mkdirSync(dir)
      writeFileSync(path.join(dir, 'owner'), String(process.pid))
      break
    } catch (error) {
      if (error.code !== 'EEXIST') throw error
      let owner = 0
      try {
        owner = Number(readFileSync(path.join(dir, 'owner'), 'utf8'))
      } catch {}
      if (owner && !processAlive(owner)) rmSync(dir, { recursive: true, force: true })
      else if (Date.now() > deadline) throw new Error('Another agent holds the input lock; try again')
      else await sleep(25)
    }
  }
  try {
    return await action()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
}

const HOVER_FOCUS = 1
const POINTER_ONLY = 2

async function withHoverFocusPaused(action) {
  const hoverFocus = option('input:follow_mouse').int === HOVER_FOCUS
  if (hoverFocus) setOption('input:follow_mouse', POINTER_ONLY)
  try {
    return await action()
  } finally {
    if (hoverFocus && option('input:follow_mouse').int === POINTER_ONLY) setOption('input:follow_mouse', HOVER_FOCUS)
  }
}

function assertFocus(address) {
  assertFocusAvailable()
  if (!address) return
  const focused = activeWindowAddress()
  if (focused !== address) throw focusError(focused)
}

function focusError(focused) {
  return new Error(`Keyboard focus is on ${focused ?? 'nothing'} instead of the target window, so nothing more was sent. If a launcher or menu is open, it holds the keyboard (open layers: ${layerNamespaces().join(', ') || 'none'})`)
}

function restoreEnabled() {
  return !['0', 'false', 'off', 'no'].includes(String(process.env.HYPRHAND_RESTORE ?? '1').toLowerCase())
}

async function withUserPointerRestored(action) {
  if (!restoreEnabled()) return action()
  const pointer = cursorPosition()
  const focused = activeWindowAddress()
  try {
    return await action()
  } finally {
    await sleep(40)
    if (focused) {
      try {
        focusAddress(focused)
      } catch {}
    }
    moveCursor(pointer.x, pointer.y)
    markLayoutChange()
  }
}

const LAYOUT_SETTLE_MS = 450

function layoutSettleFile() {
  return path.join(stateDir(), 'layout-settles-at')
}

function markLayoutChange() {
  writeFileSync(layoutSettleFile(), String(Date.now() + LAYOUT_SETTLE_MS))
}

export async function settleLayout() {
  let settlesAt = 0
  try {
    settlesAt = Number(readFileSync(layoutSettleFile(), 'utf8'))
  } catch {}
  const remaining = Math.min(settlesAt - Date.now(), LAYOUT_SETTLE_MS)
  if (remaining > 0) await sleep(remaining)
}

export async function withRealInput(window, action, { stay = false, keyboardFocus = false } = {}) {
  const perform = async () => {
    if (window && (!window.visible || keyboardFocus)) {
      focusAddress(window.address)
      await sleep(window.visible ? 60 : 120)
    }
    return action()
  }
  return withInputLock(() => withHoverFocusPaused(() => (stay ? perform() : withUserPointerRestored(perform))))
}

function ydotool(...args) {
  if (!hasCommand('ydotool')) throw new Error('ydotool is required for pointer input')
  run('ydotool', args.map(String))
}

function buttonCode(button = 'left') {
  const code = buttonCodes[button]
  if (code === undefined) throw new Error(`Unknown button "${button}". Use ${Object.keys(buttonCodes).join(', ')}`)
  return code
}

function wlrctlPointer(...args) {
  if (!hasCommand('wlrctl')) throw new Error('wlrctl is required for pointer input in a nested Hyprland session')
  run('wlrctl', ['pointer', ...args.map(String)])
}

export function checkPosition([x, y], at = cursorPosition()) {
  if (at.x !== x || at.y !== y) throw new Error(`Pointer reached ${at.x},${at.y} instead of ${x},${y}; stopped before sending more input`)
}

async function position([x, y], delay) {
  moveCursor(x, y)
  await sleep(delay)
  checkPosition([x, y])
}

export async function pointerClick(point, { button = 'left', count = 1, confirm } = {}) {
  assertFocusAvailable()
  await position(point, 35)
  await confirm?.()
  assertFocusAvailable()
  checkPosition(point)
  const code = 0xc0 | buttonCode(button)
  if (!targetsNestedHyprland()) return ydotool('click', '-r', count, '-D', 60, `0x${code.toString(16)}`)
  for (let click = 0; click < count; click++) {
    if (click) await sleep(60)
    wlrctlPointer('click', button)
  }
}

export async function pointerDrag(from, to, { button = 'left', durationMs = 600, confirm, onPressed } = {}) {
  assertFocusAvailable()
  if (targetsNestedHyprland()) throw new Error('drag is unavailable in a nested Hyprland session: wlrctl cannot hold a button down')
  const code = buttonCode(button)
  await position(from, 50)
  confirm?.()
  assertFocusAvailable()
  checkPosition(from)
  ydotool('click', `0x${(0x40 | code).toString(16)}`)
  try {
    await sleep(80)
    onPressed?.()
    const began = Date.now()
    for (let t = 0; t < 1; ) {
      await sleep(8)
      t = Math.min(1, (Date.now() - began) / durationMs)
      moveCursor(from[0] + (to[0] - from[0]) * t, from[1] + (to[1] - from[1]) * t)
    }
    await sleep(80)
    const at = cursorPosition()
    if (at.x !== to[0] || at.y !== to[1]) throw new Error(`Drag ended at ${at.x},${at.y}; releasing the button there`)
  } finally {
    ydotool('click', `0x${(0x80 | code).toString(16)}`)
  }
}

export async function pointerScroll(point, direction, amount = 3, confirm) {
  assertFocusAvailable()
  await position(point, 30)
  await confirm?.()
  assertFocusAvailable()
  checkPosition(point)
  const vertical = { up: [0, 1], down: [0, -1], left: [1, 0], right: [-1, 0] }[direction]
  if (!vertical) throw new Error('Scroll direction must be up, down, left, or right')
  for (let notch = 0; notch < amount; notch++) {
    if (targetsNestedHyprland()) wlrctlPointer('scroll', -15 * vertical[1], -15 * vertical[0])
    else ydotool('mousemove', '--wheel', '-x', vertical[0], '-y', vertical[1])
    await sleep(20)
  }
}

export function parseKeyCombo(combo) {
  const parts = combo.split('+').map((part) => part.trim()).filter(Boolean)
  if (!parts.length) throw new Error(`Empty key combo "${combo}"`)
  const key = parts.pop()
  const modifiers = parts.map((part) => {
    const modifier = modifierAliases[part.toLowerCase()]
    if (!modifier) throw new Error(`Unknown modifier "${part}" in "${combo}"`)
    return modifier
  })
  const keysym = keyAliases[key.toLowerCase()] ?? (/^f\d{1,2}$/i.test(key) ? key.toUpperCase() : key.length === 1 && modifiers.length ? key.toLowerCase() : key)
  return { modifiers, keysym }
}

function wtype(args, input) {
  if (!hasCommand('wtype')) throw new Error('wtype is required for keyboard input')
  run('wtype', args, input === undefined ? {} : { input })
}

const evdevModifiers = { ctrl: 29, shift: 42, alt: 56, altgr: 100, logo: 125 }
const evdevNamedKeys = {
  Escape: 1, minus: 12, equal: 13, BackSpace: 14, Tab: 15, Return: 28, semicolon: 39, apostrophe: 40, grave: 41,
  backslash: 43, comma: 51, period: 52, slash: 53, space: 57, Print: 99, Home: 102, Up: 103, Prior: 104, Left: 105,
  Right: 106, End: 107, Down: 108, Next: 109, Insert: 110, Delete: 111, Menu: 127,
  F1: 59, F2: 60, F3: 61, F4: 62, F5: 63, F6: 64, F7: 65, F8: 66, F9: 67, F10: 68, F11: 87, F12: 88,
}
const evdevRows = [['1234567890', 2], ['qwertyuiop', 16], ['asdfghjkl', 30], ['zxcvbnm', 44]]

export function evdevKeyCode(keysym) {
  if (evdevNamedKeys[keysym] !== undefined) return evdevNamedKeys[keysym]
  const lower = keysym.length === 1 ? keysym.toLowerCase() : ''
  for (const [row, first] of evdevRows) {
    const index = lower ? row.indexOf(lower) : -1
    if (index >= 0) return first + index
  }
  throw new Error(`Key "${keysym}" has no physical key code; physical keys cover letters, digits, F1-F12, navigation keys and common punctuation`)
}

export async function pressPhysicalKeys(combos, { window, holdMs = 80 } = {}) {
  if (targetsNestedHyprland()) throw new Error('physical keys are unavailable in a nested Hyprland session')
  const presses = combos.map((combo) => {
    const { modifiers, keysym } = parseKeyCombo(combo)
    return [...modifiers.map((modifier) => evdevModifiers[modifier]), evdevKeyCode(keysym)]
  })
  for (const codes of presses) {
    assertFocus(window)
    ydotool('key', ...codes.map((code) => `${code}:1`))
    await sleep(holdMs)
    ydotool('key', ...[...codes].reverse().map((code) => `${code}:0`))
    await sleep(40)
  }
}

export function pressKeys(combos, { window } = {}) {
  assertFocus(window)
  const args = []
  for (const combo of combos) {
    const { modifiers, keysym } = parseKeyCombo(combo)
    for (const modifier of modifiers) args.push('-M', modifier)
    args.push('-k', keysym)
    for (const modifier of [...modifiers].reverse()) args.push('-m', modifier)
  }
  wtype(args)
}

export async function typeText(text, { delayMs = 4, window } = {}) {
  if (!text) return
  if (!hasCommand('wtype')) throw new Error('wtype is required for keyboard input')
  assertFocus(window)
  let movedTo
  const stopWatching = window
    ? await watchFocus((address) => {
        if (address === window || movedTo !== undefined) return
        movedTo = address
        typing.kill('SIGKILL')
      })
    : () => {}
  const typing = spawn('wtype', ['-d', String(delayMs), '--', text], { stdio: ['ignore', 'ignore', 'pipe'] })
  let stderr = ''
  typing.stderr.on('data', (chunk) => (stderr += chunk))
  try {
    const code = await new Promise((resolve, reject) => {
      typing.once('error', reject)
      typing.once('close', resolve)
    })
    if (movedTo !== undefined) throw focusError(movedTo)
    if (code !== 0) throw new Error(`wtype failed: ${stderr.trim()}`)
  } finally {
    stopWatching()
  }
}
