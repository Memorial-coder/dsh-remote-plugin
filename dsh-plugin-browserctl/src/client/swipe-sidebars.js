// Touch-only navigation for the built-in conversation sidebars.
// No package-level hard dependency: older hosts without these services keep
// the remote-control panel unchanged, and every listener is disposed by ctx.effect.

const IGNORE_SELECTOR = [
  'input', 'textarea', 'select', 'button', 'a', 'summary',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]', '[role="slider"]', '[role="menu"]', '[role="dialog"]',
  '[data-shell-overlay]', '[data-swipe-sidebars-ignore]',
].join(',')

// Inside an open panel, swiping back is allowed to start on a card or row.
// Editable controls and menus stay excluded, and the trailing click is still
// suppressed after a successful close.
const PANEL_IGNORE_SELECTOR = [
  'input', 'textarea', 'select',
  '[contenteditable]:not([contenteditable="false"])',
  '[role="textbox"]', '[role="slider"]', '[role="menu"]',
  '[data-shell-overlay]', '[data-swipe-sidebars-ignore]',
].join(',')

function service(ctx, name) {
  const fromGetter = typeof ctx.get === 'function' ? ctx.get(name) : undefined
  return fromGetter || ctx[name]
}

const HANDLED_TOUCH_EVENTS = '__dshBrowserctlSwipeHandledEvents'

function claimTouchEvent(event) {
  // The production and test bundles may both be installed on one DSH. They
  // receive the same TouchEvent object; a shared WeakSet makes the first
  // listener the only one allowed to change layout for this gesture.
  const handled = window[HANDLED_TOUCH_EVENTS] || (window[HANDLED_TOUCH_EVENTS] = new WeakSet())
  if (handled.has(event)) return false
  handled.add(event)
  return true
}

function asElement(target) {
  if (typeof Element === 'undefined') return null
  if (target instanceof Element) return target
  return target && target.parentElement instanceof Element ? target.parentElement : null
}

function frameElement() {
  const rightColumn = document.querySelector('[data-rightbar-col]')
  return rightColumn === null ? null : rightColumn.parentElement
}

function conversationElement() {
  const rightColumn = document.querySelector('[data-rightbar-col]')
  return rightColumn === null ? null : rightColumn.previousElementSibling
}

function sidebarColumnElement() {
  const conversation = conversationElement()
  return conversation === null ? null : conversation.previousElementSibling
}

function gestureRegion(target) {
  const rightColumn = document.querySelector('[data-rightbar-col]')
  if (rightColumn !== null && rightColumn.contains(target)) return 'rightbar'
  const sidebar = sidebarColumnElement()
  if (sidebar !== null && sidebar.contains(target)) return 'sidebar'
  if (target.closest('[data-sidebar-mask]') !== null) return 'sidebar-mask'
  const conversation = conversationElement()
  if (conversation !== null && conversation.contains(target)) return 'conversation'
  return null
}

function sidebarIsOpen() {
  const frame = frameElement()
  return frame !== null && !frame.hasAttribute('data-sidebar-collapsed')
}

function hasHorizontalScroller(start) {
  for (let element = start; element !== null; element = element.parentElement) {
    if (element.scrollWidth <= element.clientWidth + 2) continue
    const overflowX = getComputedStyle(element).overflowX
    if (overflowX === 'auto' || overflowX === 'scroll') return true
  }
  return false
}

export function installSwipeSidebars(ctx) {
  if (typeof document === 'undefined' || typeof document.addEventListener !== 'function') return () => {}
  let gesture = null
  let suppressClick = null
  const reset = () => { gesture = null }

  const onTouchStart = (event) => {
    if (event.touches.length !== 1 || gesture !== null) return
    const layout = service(ctx, 'layout')
    if (!layout || layout.panelInfo.getSnapshot().activePanelId !== null) return
    const target = asElement(event.target)
    if (target === null) return
    const region = gestureRegion(target)
    if (region === null) return
    const ignored = region === 'conversation' ? IGNORE_SELECTOR : PANEL_IGNORE_SELECTOR
    if (target.closest(ignored) !== null || hasHorizontalScroller(target)) return
    const touch = event.changedTouches[0]
    gesture = { id: touch.identifier, x: touch.clientX, y: touch.clientY, region, startedAt: performance.now() }
  }

  const onTouchMove = (event) => {
    if (gesture === null) return
    if (event.touches.length !== 1) { reset(); return }
    const touch = Array.from(event.touches).find(item => item.identifier === gesture.id)
    if (!touch) return
    const dx = touch.clientX - gesture.x
    const dy = touch.clientY - gesture.y
    // A vertical gesture belongs to the page, even if its final dx grows later.
    if (Math.abs(dy) > 18 && Math.abs(dy) > Math.abs(dx) * 1.2) reset()
  }

  const onTouchEnd = (event) => {
    if (gesture === null) return
    const touch = Array.from(event.changedTouches).find(item => item.identifier === gesture.id)
    if (!touch) return
    const current = gesture
    reset()
    const dx = touch.clientX - current.x
    const dy = touch.clientY - current.y
    const elapsed = performance.now() - current.startedAt
    const threshold = Math.min(80, Math.max(56, window.innerWidth * 0.16))
    if (elapsed > 1200 || Math.abs(dx) < threshold) return
    if (Math.abs(dx) < Math.abs(dy) * 1.5 || Math.abs(dy) > 72) return
    if (!claimTouchEvent(event)) return

    let changed = false
    const layout = service(ctx, 'layout')
    const sidebarRight = service(ctx, 'sidebarRight')
    const rightReady = sidebarRight && sidebarRight.mounted.getSnapshot() !== undefined
    if (dx > 0) {
      // On wide viewports the conversation remains visible beside an open
      // panel. Closing the visible panel must win over opening the opposite
      // one, regardless of whether the swipe started in the panel or chat.
      if (rightReady && sidebarRight.isExpanded()) {
        sidebarRight.toggleExpanded()
        changed = true
      } else if (current.region === 'conversation' && layout && !sidebarIsOpen()) {
        layout.toggleSidebar()
        changed = true
      }
    } else {
      if (layout && sidebarIsOpen()) {
        layout.toggleSidebar()
        changed = true
      } else if (current.region === 'conversation' && rightReady && !sidebarRight.isExpanded()) {
        sidebarRight.toggleExpanded()
        changed = true
      }
    }
    if (changed) {
      suppressClick = { until: performance.now() + 400, x: touch.clientX, y: touch.clientY }
    }
  }

  const onClick = (event) => {
    if (suppressClick === null) return
    if (performance.now() > suppressClick.until) { suppressClick = null; return }
    if (Math.hypot(event.clientX - suppressClick.x, event.clientY - suppressClick.y) > 24) return
    event.preventDefault()
    event.stopPropagation()
    suppressClick = null
  }

  const options = { capture: true, passive: true }
  document.addEventListener('touchstart', onTouchStart, options)
  document.addEventListener('touchmove', onTouchMove, options)
  document.addEventListener('touchend', onTouchEnd, options)
  document.addEventListener('touchcancel', reset, options)
  document.addEventListener('click', onClick, true)
  return () => {
    document.removeEventListener('touchstart', onTouchStart, options)
    document.removeEventListener('touchmove', onTouchMove, options)
    document.removeEventListener('touchend', onTouchEnd, options)
    document.removeEventListener('touchcancel', reset, options)
    document.removeEventListener('click', onClick, true)
    gesture = null
    suppressClick = null
  }
}
