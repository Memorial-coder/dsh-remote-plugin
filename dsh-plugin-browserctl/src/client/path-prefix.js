/**
 * client/path-prefix.js — 通用「面板路径前缀」适配器（2026-12-20，P2-9/10/11 修复）
 *
 * 问题：DSH 面板常被放在反向代理前缀之后（`/p/<端口>/`、`/dsh-remote/p/<uid>/`）。
 * 插件把地址写成**根绝对路径**时（例：iframe `src="/guizang-design/"`、前端
 * `fetch('/aurabot/api/...')`、图标 `img.src="/api/all-usage/icon"`），浏览器会解析到
 * 域根、绕过前缀，请求落到边缘网关兜底页（「Remote HTTPS Gateway」）或 404 ——
 * 插件看起来坏了，实际是地址丢了前缀。
 *
 * 做法（不依赖任何具体插件）：面板不在根路径时，统一打这几类补丁——
 *   ① 请求：`fetch`（string/URL/Request）、`XMLHttpRequest.open`、`EventSource`、
 *      `navigator.sendBeacon`、`WebSocket`、`Worker`/`SharedWorker`、`window.open`；
 *   ② DOM 属性：`Element.prototype.setAttribute(NS)` + iframe/img/script/link/a/
 *      source/video/object/input 的 src/href/poster/data 设置器；
 *   ③ 兜底：安装时扫描已有节点 + `MutationObserver` 扫描后插入的 `[src^="/"]`/
 *      `[href^="/"]`（含 Shadow Root 内的新增节点）。
 *
 * 统一归一化：string、URL、Request 都走同一套规则——根绝对路径、同源绝对 URL
 * （`location.origin + '/api'`、`new URL(...).href`）改写进面板前缀；跨源、data/blob、
 * 协议相对、官网体系 `/dsh-remote/`、以及 DSH 自身的相对 `api/...` 一律保持原样。
 * 前缀识别只有一份实现（`const.js` 的 `panelPathPrefix()`，带 `(?=\/|$)` 边界），
 * 无尾斜杠的 `/p/18573` 不会再被双写成 `/p/18573/p/18573`。
 *
 * 与闸机 `shared/remote-url-adapter.js` 的关系：闸机在 `<head>` 里注入统一适配器并置
 * `window.__bcRemoteUrlV1`；本文件检测到该标记时整段跳过，避免双重包装（闸机的版本
 * 还负责本机预览端点，插件不重复实现）。没有闸机适配器时（本机/旧闸机/第三方宿主）
 * 才由本文件兜底。根路径直开时整段不启用，行为与旧版逐字节一致。
 *
 * 生命周期：`installPathPrefixAdapter()` 返回可清理的 cleanup，必须在 `ctx.effect`
 * 中调用；只有全部通道安装成功才置 `installed`，任一通道抛错会回滚已打的补丁，
 * 下次调用可干净重试。
 */

import { panelPathPrefix } from './const.js'

const ABSOLUTE_URL_RE = /^(?:https?|wss?):\/\//i
const SKIP_URL_RE = /^(?:data|blob|javascript|mailto|tel|about):/i

// 哪些元素上的哪些 URL 属性需要改。只认已知元素，避免误伤 <base href> 等会改变
// 整页相对地址解析的节点。
const SRC_TAGS = new Set(['iframe', 'frame', 'img', 'script', 'source', 'video', 'audio', 'input', 'embed', 'track'])
const HREF_TAGS = new Set(['a', 'link', 'area'])
const POSTER_TAGS = new Set(['video'])
const DATA_TAGS = new Set(['object'])
const ACTION_TAGS = new Set(['form'])
const FORMACTION_TAGS = new Set(['button', 'input'])
const ATTR_TAGS = {
  src: SRC_TAGS,
  href: HREF_TAGS,
  poster: POSTER_TAGS,
  data: DATA_TAGS,
  action: ACTION_TAGS,
  formaction: FORMACTION_TAGS,
}

// 静态资源元素 → 需要包装的属性。属性设置器不一定经过 JS 的 setAttribute
// （原生反射在 C++ 层完成），所以 setter 与 setAttribute 两条路都要包。
const ELEMENT_URL_PROPS = {
  HTMLIFrameElement: 'src',
  HTMLImageElement: 'src',
  HTMLScriptElement: 'src',
  HTMLSourceElement: 'src',
  HTMLLinkElement: 'href',
  HTMLAnchorElement: 'href',
  HTMLVideoElement: 'poster',
  HTMLObjectElement: 'data',
  HTMLInputElement: 'src',
}

const SCAN_SELECTOR = '[src^="/"],[href^="/"],[poster^="/"],[data^="/"],[action^="/"],[formaction^="/"]'

let installed = false
let prefix = ''
let activeCleanup = null
const OWNER_KEY = '__bcPathPrefixOwner'

function noop() {}

function tagNameOf(el) {
  try {
    return el && el.tagName ? String(el.tagName).toLowerCase() : ''
  } catch {
    return ''
  }
}

function shouldRewriteAttribute(el, name) {
  const tags = ATTR_TAGS[name]
  if (!tags) return false
  return tags.has(tagNameOf(el))
}

/** 当前面板的路径前缀（含尾斜杠）；根路径直开时返回空串。 */
export function panelPrefix() {
  return prefix || panelPathPrefix()
}

/**
 * 把根绝对路径 / 同源绝对 URL / URL / Request 重写到面板前缀下；
 * 不属于本站内路径的原样返回（类型也保持不变）。
 */
export function rewritePanelUrl(value) {
  const base = prefix || panelPathPrefix()
  if (!base) return value
  if (typeof value === 'string') return rewriteString(value, base)
  if (typeof URL !== 'undefined' && value instanceof URL) return rewriteUrlValue(value, base)
  if (typeof Request !== 'undefined' && value instanceof Request) return rewriteRequestValue(value, base)
  return value
}

function sameOrigin(url) {
  try {
    if (url.protocol === 'http:' || url.protocol === 'https:') return url.origin === location.origin
    // WebSocket 允许页面从 https 升级到 wss，按 host（含端口）判断同源。
    if (url.protocol === 'ws:' || url.protocol === 'wss:') return url.host === location.host
  } catch { /* location 不可用时按跨源处理 */ }
  return false
}

/**
 * 纯路径前缀化：已带前缀（含无尾斜杠的精确前缀、任意面板前缀形态）/
 * `/dsh-remote/` 体系路径 / 非根绝对路径一律不动，避免双写。
 */
function prefixPath(pathname, base) {
  if (!pathname || pathname.charAt(0) !== '/' || pathname.charAt(1) === '/') return pathname
  if (pathname === base || pathname === base.slice(0, -1)) return pathname
  if (pathname.indexOf(base) === 0) return pathname
  if (pathname === '/dsh-remote' || pathname.indexOf('/dsh-remote/') === 0) return pathname
  // 其它端口/uid 的面板前缀同样视为「已带前缀」，防 `/p/18573/api` → `/p/16627/p/18573/api`
  if (panelPathPrefix(pathname)) return pathname
  return base + pathname.slice(1)
}

function rewriteUrlInPlace(url, base) {
  if (!sameOrigin(url)) return false
  const next = prefixPath(url.pathname, base)
  if (next === url.pathname) return false
  url.pathname = next
  return true
}

function rewriteString(raw, base) {
  if (!raw || SKIP_URL_RE.test(raw)) return raw
  if (raw.charAt(0) === '/') {
    if (raw.charAt(1) === '/') return raw // 协议相对 URL
    const cut = raw.search(/[?#]/)
    const path = cut === -1 ? raw : raw.slice(0, cut)
    const tail = cut === -1 ? '' : raw.slice(cut)
    const next = prefixPath(path, base)
    return next === path ? raw : next + tail
  }
  // 相对 `api/...`、`../x`、`#hash` 不碰：DSH 自身的相对请求必须原样。
  if (!ABSOLUTE_URL_RE.test(raw)) return raw
  let url
  try { url = new URL(raw) } catch { return raw }
  return rewriteUrlInPlace(url, base) ? url.href : raw
}

function rewriteUrlValue(input, base) {
  try {
    const copy = new URL(input.href)
    return rewriteUrlInPlace(copy, base) ? copy : input
  } catch {
    return input
  }
}

function rewriteRequestValue(input, base) {
  try {
    const next = rewriteString(input.url, base)
    if (next === input.url) return input
    return new Request(next, input) // 复制 method/headers/body（body 已消费时抛错→原样）
  } catch {
    return input
  }
}

// ---------- 安装 / 清理 ----------

function patchSetAttribute(restores) {
  const proto = window.Element && window.Element.prototype
  if (!proto || typeof proto.setAttribute !== 'function') return
  const nativeSet = proto.setAttribute
  if (nativeSet.__bcPathPrefix) return
  const wrapped = function (name, value) {
    const key = String(name || '').toLowerCase()
    if (ATTR_TAGS[key] && shouldRewriteAttribute(this, key)) value = rewritePanelUrl(value)
    return nativeSet.call(this, name, value)
  }
  wrapped.__bcPathPrefix = true
  proto.setAttribute = wrapped
  restores.push(() => {
    if (proto.setAttribute !== wrapped) return
    try { proto.setAttribute = nativeSet } catch {
      try { Object.defineProperty(proto, 'setAttribute', { value: nativeSet, writable: true, configurable: true }) } catch { /* 尽力恢复 */ }
    }
  })

  const nativeSetNS = proto.setAttributeNS
  if (typeof nativeSetNS !== 'function' || nativeSetNS.__bcPathPrefix) return
  const wrappedNS = function (ns, name, value) {
    const key = String(name || '').toLowerCase()
    if (ATTR_TAGS[key] && shouldRewriteAttribute(this, key)) value = rewritePanelUrl(value)
    return nativeSetNS.call(this, ns, name, value)
  }
  wrappedNS.__bcPathPrefix = true
  proto.setAttributeNS = wrappedNS
  restores.push(() => {
    if (proto.setAttributeNS !== wrappedNS) return
    try { proto.setAttributeNS = nativeSetNS } catch {
      try { Object.defineProperty(proto, 'setAttributeNS', { value: nativeSetNS, writable: true, configurable: true }) } catch { /* 尽力恢复 */ }
    }
  })
}

function patchAccessor(Ctor, prop, restores) {
  if (!Ctor || !Ctor.prototype) return
  let owner = Ctor.prototype
  let desc = null
  while (owner && owner !== Object.prototype) {
    const d = Object.getOwnPropertyDescriptor(owner, prop)
    if (d) { desc = d; break }
    owner = Object.getPrototypeOf(owner)
  }
  if (!desc || typeof desc.set !== 'function' || desc.set.__bcPathPrefix || desc.configurable === false) return
  const setter = desc.set
  const wrapped = function (value) {
    return setter.call(this, rewritePanelUrl(value))
  }
  wrapped.__bcPathPrefix = true
  Object.defineProperty(owner, prop, Object.assign({}, desc, { set: wrapped }))
  restores.push(() => {
    const cur = Object.getOwnPropertyDescriptor(owner, prop)
    if (cur && cur.set === wrapped) {
      try { Object.defineProperty(owner, prop, desc) } catch { /* 尽力恢复 */ }
    }
  })
}

function patchMethod(target, key, makeWrapper, restores) {
  if (!target) return
  const original = target[key]
  if (typeof original !== 'function' || original.__bcPathPrefix) return
  const wrapper = makeWrapper(original)
  wrapper.__bcPathPrefix = true
  target[key] = wrapper
  restores.push(() => {
    if (target[key] !== wrapper) return
    try { target[key] = original } catch {
      try { Object.defineProperty(target, key, { value: original, writable: true, configurable: true }) } catch { /* 尽力恢复 */ }
    }
  })
}

function patchConstructor(name, restores) {
  const Native = window[name]
  if (typeof Native !== 'function' || Native.__bcPathPrefix) return
  const Wrapped = function (url) {
    const args = Array.prototype.slice.call(arguments)
    if (args.length > 0) args[0] = rewritePanelUrl(args[0])
    return new (Function.prototype.bind.apply(Native, [null].concat(args)))()
  }
  Wrapped.prototype = Native.prototype
  for (const key of Object.getOwnPropertyNames(Native)) {
    if (key === 'prototype' || key === 'length' || key === 'name' || key === 'arguments' || key === 'caller') continue
    try { Object.defineProperty(Wrapped, key, Object.getOwnPropertyDescriptor(Native, key)) } catch { /* 个别静态属性不可复制 */ }
  }
  Wrapped.__bcPathPrefix = true
  window[name] = Wrapped
  restores.push(() => {
    if (window[name] === Wrapped) window[name] = Native
  })
}

function patchSendBeacon(restores) {
  const nav = typeof navigator !== 'undefined' ? navigator : null
  if (!nav || typeof nav.sendBeacon !== 'function' || nav.sendBeacon.__bcPathPrefix) return
  const nativeBeacon = nav.sendBeacon
  const wrapped = function (url, data) {
    return nativeBeacon.call(nav, rewritePanelUrl(url), data)
  }
  wrapped.__bcPathPrefix = true
  nav.sendBeacon = wrapped
  restores.push(() => {
    if (nav.sendBeacon === wrapped) nav.sendBeacon = nativeBeacon
  })
}

function scanElement(el) {
  try {
    const attrs = el && el.attributes
    if (!attrs) return
    const names = []
    for (let i = 0; i < attrs.length; i += 1) {
      const name = String((attrs[i] && attrs[i].name) || '').toLowerCase()
      if (ATTR_TAGS[name] && names.indexOf(name) === -1) names.push(name)
    }
    for (const name of names) {
      if (!shouldRewriteAttribute(el, name)) continue
      const before = el.getAttribute(name)
      if (before == null) continue
      const after = rewritePanelUrl(before)
      if (after !== before) el.setAttribute(name, after)
    }
  } catch { /* 单个节点失败不影响其它节点 */ }
}

function scanRoot(root) {
  if (!root) return
  if (root.nodeType === 1) scanElement(root)
  if (typeof root.querySelectorAll !== 'function') return
  try {
    const list = root.querySelectorAll(SCAN_SELECTOR)
    for (let i = 0; i < list.length; i += 1) scanElement(list[i])
  } catch { /* 选择器失败时退化为只扫根节点 */ }
}

function scanDocument() {
  if (typeof document === 'undefined' || !document) return
  scanRoot(document.documentElement || document)
}

function onMutations(records) {
  for (const record of records) {
    const nodes = record && record.addedNodes
    if (!nodes) continue
    for (let i = 0; i < nodes.length; i += 1) scanRoot(nodes[i])
  }
}

function observeRoot(root, observers) {
  if (!root || typeof MutationObserver !== 'function') return
  const observer = new MutationObserver(onMutations)
  observer.observe(root, { childList: true, subtree: true })
  observers.push(observer)
}

/**
 * 安装适配器（幂等：重复调用不会重复包装）。返回 cleanup（始终是函数，
 * 未启用时是空操作）；只有全部通道成功才置 installed，失败会回滚已打补丁。
 */
export function installPathPrefixAdapter() {
  if (typeof window === 'undefined') return noop
  if (installed) return activeCleanup || noop
  // 闸机已在 <head> 注入统一适配器：直接复用它，绝不双重包装。
  if (window.__bcRemoteUrlV1) {
    try { if (window[OWNER_KEY] && window[OWNER_KEY].cleanup) window[OWNER_KEY].cleanup() } catch {}
    return noop
  }
  // unlag 热重载时新 bundle 可能先 apply、旧 bundle 后 dispose。用 window 级
  // owner 取代模块级 isolated 状态：新实例先清掉旧实例的补丁，旧 cleanup 后到
  // 发现自己已不是 owner 就空操作，避免它把新实例的 fetch/XHR 补丁恢复成原生。
  try { if (window[OWNER_KEY] && window[OWNER_KEY].cleanup) window[OWNER_KEY].cleanup() } catch {}
  const base = panelPathPrefix()
  if (!base) return noop

  const restores = []
  const observers = []
  prefix = base

  try {
    patchSetAttribute(restores)
    for (const name of Object.keys(ELEMENT_URL_PROPS)) {
      const Ctor = window[name]
      if (Ctor) patchAccessor(Ctor, ELEMENT_URL_PROPS[name], restores)
    }

    patchMethod(window, 'fetch', (orig) => function (input, init) {
      return orig.call(this, rewritePanelUrl(input), init)
    }, restores)
    patchMethod(window.XMLHttpRequest && window.XMLHttpRequest.prototype, 'open',
      (orig) => function (method, url) {
        const args = Array.prototype.slice.call(arguments)
        if (args.length > 1) args[1] = rewritePanelUrl(args[1])
        return orig.apply(this, args)
      }, restores)
    patchConstructor('EventSource', restores)
    patchConstructor('WebSocket', restores)
    patchConstructor('Worker', restores)
    patchConstructor('SharedWorker', restores)
    patchSendBeacon(restores)
    patchMethod(window, 'open', (orig) => function (url) {
      const args = Array.prototype.slice.call(arguments)
      if (args.length > 0 && (typeof args[0] === 'string' || (typeof URL !== 'undefined' && args[0] instanceof URL))) {
        args[0] = rewritePanelUrl(args[0])
      }
      return orig.apply(this, args)
    }, restores)

    // Shadow DOM：attachShadow 时给新的 shadow root 也挂 observer。
    const elementProto = window.Element && window.Element.prototype
    if (elementProto && typeof elementProto.attachShadow === 'function' && !elementProto.attachShadow.__bcPathPrefix) {
      const nativeAttach = elementProto.attachShadow
      const wrappedAttach = function (init) {
        const root = nativeAttach.call(this, init)
        try { observeRoot(root, observers) } catch { /* observer 失败不阻断 */ }
        return root
      }
      wrappedAttach.__bcPathPrefix = true
      elementProto.attachShadow = wrappedAttach
      restores.push(() => {
        if (elementProto.attachShadow === wrappedAttach) elementProto.attachShadow = nativeAttach
      })
    }

    // 后插入节点：只观察 childList/subtree，属性改写走上面两条通道。
    if (typeof document !== 'undefined' && document) {
      observeRoot(document.documentElement || document, observers)
      scanDocument()
      if (document.readyState !== 'complete' && typeof document.addEventListener === 'function') {
        const onReady = () => { scanDocument() }
        document.addEventListener('DOMContentLoaded', onReady, { once: true })
        restores.push(() => {
          if (typeof document.removeEventListener === 'function') document.removeEventListener('DOMContentLoaded', onReady)
        })
      }
    }
  } catch {
    for (let i = restores.length - 1; i >= 0; i -= 1) {
      try { restores[i]() } catch { /* 回滚尽力而为 */ }
    }
    for (const observer of observers) {
      try { observer.disconnect() } catch { /* 回滚尽力而为 */ }
    }
    prefix = ''
    return noop
  }

  installed = true
  const owner = { cleanup: null }
  const cleanup = function () {
    if (typeof window !== 'undefined' && window[OWNER_KEY] && window[OWNER_KEY] !== owner) return
    if (!installed) return
    installed = false
    prefix = ''
    for (let i = restores.length - 1; i >= 0; i -= 1) {
      try { restores[i]() } catch { /* 清理尽力而为 */ }
    }
    for (const observer of observers) {
      try { observer.disconnect() } catch { /* 清理尽力而为 */ }
    }
    restores.length = 0
    observers.length = 0
    if (activeCleanup === cleanup) activeCleanup = null
    try { if (window[OWNER_KEY] === owner) delete window[OWNER_KEY] } catch {}
  }
  owner.cleanup = cleanup
  try { window[OWNER_KEY] = owner } catch {}
  activeCleanup = cleanup
  return cleanup
}
