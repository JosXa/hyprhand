import { rememberedWindow, rememberWindow } from './agent.js'
import { showCursor } from './cursor.js'
import { listWindows, moveCursor } from './hypr.js'
import { checkPosition, pointerClick, pointerDrag, pointerScroll, pressKeys, pressPhysicalKeys, typeText, withRealInput } from './input.js'
import { a11y } from './python.js'
import { sleep } from './session.js'
import { center, tryWindow } from './target.js'

function elementRequest(element, extra = {}) {
  return { pid: element.pid, path: element.path, role: element.role, name: element.name, ...extra }
}

function keyboardWindow(target) {
  if (target?.window) return target.window
  if (target) throw new Error(`There is no window at ${target.point.join(',')}, so no keys were sent; pass a window id`)
  const remembered = rememberedWindow()
  if (!remembered) throw new Error('No target window yet; pass --into W or --to W')
  const window = tryWindow(remembered)
  if (!window) throw new Error(`Your last window ${remembered} is gone; pass --into W or --to W so input cannot land in another window`)
  return window
}

function current(target, visible = true) {
  if (!target.window) return target
  const window = listWindows({ all: !visible }).find((w) => w.address === target.window.address && w.pid === target.window.pid)
  if (!window) throw new Error(`The window of ${target.window.id} is gone or hidden; run observe again`)
  if (target.kind === 'element') {
    const result = a11y('whereabouts', elementRequest(target.element, { window }))
    if (!result.ok) throw new Error(result.error)
    if (!result.bounds) {
      if (!visible) return null
      throw new Error('Element has no visible bounds; run observe again')
    }
    return { ...target, window, bounds: result.bounds, point: center(result.bounds) }
  }
  if (window.bounds.some((v, i) => v !== target.window.bounds[i])) throw new Error('The window moved; run observe again')
  return target
}

function confirmHit(hit) {
  const now = current(hit)
  if (hit.kind !== 'element') return
  const [x, y, w, h] = now.bounds
  const [px, py] = hit.point
  if (px < x || px >= x + w || py < y || py >= y + h) throw new Error('The element moved under the pointer; run observe again')
}

async function press(target, button, count, label = target.label) {
  const hit = current(target)
  await pointerClick(hit.point, { button, count, async confirm() {
    await showCursor.moveTo(hit.point, { bounds: hit.bounds, label })
    confirmHit(hit)
  } })
  await showCursor.click(hit.point, { label, travel_ms: 1 })
  return hit
}

export async function click(target, { button = 'left', double = false, physical = false, action, stay = false, label } = {}) {
  rememberWindow(target.window)
  if (target.kind === 'element' && !physical && !double && button === 'left') {
    const hit = current(target, false)
    const result = a11y('act', elementRequest(target.element, { action }))
    if (result.ok) {
      if (hit?.window.visible) await showCursor.click(hit.point, { bounds: hit.bounds, label: label ?? target.label })
      return { delivered: 'accessibility', action: result.action, target: target.element.id }
    }
    if (!result.fallback) throw new Error(result.error)
  }
  const hit = await withRealInput(target.window, () => press(target, button, double ? 2 : 1, label), { stay })
  return { delivered: 'pointer', at: hit.point }
}

export async function move(target, { physical = false, label } = {}) {
  if (physical) await withRealInput(null, () => {
    target = current(target)
    moveCursor(...target.point)
    checkPosition(target.point)
  }, { stay: true })
  else target = current(target)
  await showCursor.moveTo(target.point, { bounds: target.bounds, label })
  return { at: target.point }
}

export async function drag(from, to, { durationMs = 700, button = 'left', stay = false } = {}) {
  rememberWindow(from.window)
  let travel
  const followDrag = () => {
    travel = showCursor.moveTo(to.point, { bounds: to.bounds, travel_ms: durationMs, straight: true, label: 'drag' })
  }
  await withRealInput(from.window, async () => {
    from = current(from)
    to = current(to)
    await showCursor.moveTo(from.point, { bounds: from.bounds, label: 'drag', travel_ms: 1 })
    await pointerDrag(from.point, to.point, { button, durationMs, onPressed: followDrag, confirm() {
      confirmHit(to)
      confirmHit(from)
    } })
  }, { stay })
  await travel
  return { from: from.point, to: to.point }
}

async function giveFocus(target) {
  if (target?.kind !== 'element') return
  const result = a11y('focus', elementRequest(target.element))
  if (!result.ok && !result.fallback) throw new Error(result.error)
  if (!result.ok) await press(target, 'left', 1)
  await sleep(40)
}

export async function type(target, text, { append = false, submit = false, keyboard = false, stay = false } = {}) {
  const window = keyboardWindow(target)
  const hit = target ? current(target, false) : { window, point: center(window.bounds) }
  if (hit?.window.visible) await showCursor.typing(hit.point, Math.min(4, 0.4 + text.length * 0.02), { bounds: hit.bounds })
  rememberWindow(window)
  const address = window?.address
  if (target?.kind === 'element' && !keyboard) {
    const result = a11y('set-text', elementRequest(target.element, { text, append }))
    if (result.ok && !submit) return { delivered: 'accessibility', text: result.text }
    if (result.ok) {
      await withRealInput(window, async () => {
        await giveFocus(target)
        pressKeys(['Return'], { window: address })
      }, { stay, keyboardFocus: true })
      return { delivered: 'accessibility+keyboard', text: result.text }
    }
    if (!result.fallback) throw new Error(result.error)
  }
  await withRealInput(window, async () => {
    await giveFocus(target)
    await typeText(text, { window: address })
    if (submit) pressKeys(['Return'], { window: address })
  }, { stay, keyboardFocus: true })
  return { delivered: 'keyboard', window: window?.id ?? 'focused' }
}

export async function keys(target, combos, { stay = false, physical = false, holdMs } = {}) {
  const window = keyboardWindow(target)
  rememberWindow(window)
  if (window) await showCursor.typing(center(window.bounds), 0.6, { label: combos.join(' ') })
  const address = window?.address
  const press = physical || holdMs ? () => pressPhysicalKeys(combos, { window: address, holdMs }) : async () => pressKeys(combos, { window: address })
  await withRealInput(window, press, { stay, keyboardFocus: true })
  return { pressed: combos, window: window?.id ?? 'focused', delivered: physical || holdMs ? 'physical' : 'virtual' }
}

export async function scroll(target, direction = 'down', amount = 3) {
  const window = target?.window ?? keyboardWindow()
  rememberWindow(window)
  const hit = await withRealInput(window, async () => {
    const at = current(target ?? { window, point: center(window.bounds) })
    await pointerScroll(at.point, direction, amount, async () => {
      await showCursor.moveTo(at.point, { bounds: at.bounds })
      confirmHit(at)
    })
    return at
  })
  return { scrolled: direction, at: hit.point }
}

export async function setValue(target, value) {
  const hit = current(target, false)
  if (hit?.window.visible) await showCursor.click(hit.point, { bounds: hit.bounds })
  const result = a11y('set-value', elementRequest(target.element, { value }))
  if (!result.ok) throw new Error(result.error)
  return result
}

export function read(target) {
  const result = a11y('read', elementRequest(target.element))
  if (!result.ok) throw new Error(result.error)
  return result
}
