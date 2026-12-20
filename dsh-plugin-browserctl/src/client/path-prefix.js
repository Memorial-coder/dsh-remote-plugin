/**
 * client/path-prefix.js — 通用「面板路径前缀」适配器（2026-12-20）
 *
 * 问题：DSH 面板常被放在反向代理前缀之后（`/p/<端口>/`、`/dsh-remote/p/<uid>/`）。
 * 插件把地址写成**根绝对路径**时（例：iframe `src="/guizang-design/"`、前端
 * `fetch('/aurabot/api/...')`），浏览器会解析到域根、绕过前缀，请求落到边缘网关
 * 兜底页（「Remote HTTPS Gateway」）或 404 —— 插件看起来坏了，实际是地址丢了前缀。
 *
 * 做法（不依赖任何具体插件）：面板不在根路径时，统一给三个面打补丁——
 *   ① iframe：`HTMLIFrameElement.prototype` 的 `src` 设置器 + `setAttribute`；
 *   ② 请求：`window.fetch`、`XMLHttpRequest.prototype.open`、`EventSource`、
 *      `navigator.sendBeacon`、`WebSocket`（只改以单个 `/` 开头的站内字符串）；
 *   ③ 兜底：扫描已存在的 iframe。
 * 带协议的绝对 URL（`https://…`）、协议相对（`//host/…`）、已带前缀的、以及官网
 * 体系路径（`/dsh-remote/…`）一律不动。根路径直开（本机 127.0.0.1）时整段不启用，
 * 行为与旧版逐字节一致。
 *
 * 边界：插件页面内部用根绝对路径的 **静态资源**（script/link/img 标签）不在此适配
 * 范围（它们通常随 iframe 地址走相对路径；确有需要应让插件用相对地址）。
 */

const PANEL_PREFIX_RE = /^\/(?:p\/\d+|dsh-remote\/p\/[a-z0-9]{8,32})\/?/i

let installed = false
let prefix = ''

/** 当前面板的路径前缀（含尾斜杠）；根路径直开时返回空串。 */
export function panelPrefix() {
  try {
    const m = PANEL_PREFIX_RE.exec(location.pathname)
    if (!m) return ''
    return m[0].endsWith('/') ? m[0] : m[0] + '/'
  } catch {
    return ''
  }
}

/** 把根绝对路径重写到面板前缀下；不属于本站内路径的原样返回。 */
export function rewritePanelUrl(value) {
  if (!prefix || typeof value !== 'string') return value
  if (!value.startsWith('/') || value.startsWith('//')) return value   // 绝对 URL / 协议相对
  if (value.startsWith(prefix)) return value                            // 已带前缀
  if (value.startsWith('/dsh-remote/')) return value                    // 官网体系路径不归本面板
  return prefix + value.slice(1)
}

/** fetch 入参统一改写：string / URL / Request 三种形态，跨源 URL 不碰。 */
function rewriteRequestInput(input) {
  if (!prefix) return input
  if (typeof input === 'string') return rewritePanelUrl(input)
  if (typeof URL !== 'undefined' && input instanceof URL) {
    if (input.origin !== location.origin) return input
    const next = rewritePanelUrl(input.pathname)
    if (next === input.pathname) return input
    try { const u = new URL(input.href); u.pathname = next; return u } catch { return input }
  }
  if (typeof Request !== 'undefined' && input instanceof Request) {
    try {
      const u = new URL(input.url)
      if (u.origin !== location.origin) return input
      const next = rewritePanelUrl(u.pathname)
      if (next === u.pathname) return input
      u.pathname = next
      return new Request(u.href, input)   // 复制 method/headers/body（未消费时）
    } catch { return input }
  }
  return input
}

/** 安装适配器（幂等：重复调用无副作用）。返回是否处于启用状态。 */
export function installPathPrefixAdapter() {
  if (typeof window === 'undefined') return false
  if (installed) return prefix !== ''
  installed = true
  prefix = panelPrefix()
  if (!prefix) return false
  try {
    // ---- ① iframe ----
    const proto = window.HTMLIFrameElement && HTMLIFrameElement.prototype
    if (proto) {
      const desc = Object.getOwnPropertyDescriptor(proto, 'src')
      if (desc && typeof desc.set === 'function' && !desc.set.__bcPathPrefix) {
        const setter = desc.set
        const wrapped = function (value) { return setter.call(this, rewritePanelUrl(value)) }
        wrapped.__bcPathPrefix = true
        Object.defineProperty(proto, 'src', { ...desc, set: wrapped })
      }
      const origSetAttribute = proto.setAttribute
      if (typeof origSetAttribute === 'function' && !origSetAttribute.__bcPathPrefix) {
        const wrappedAttr = function (name, value) {
          const n = String(name || '').toLowerCase()
          if (n === 'src') value = rewritePanelUrl(value)
          return origSetAttribute.call(this, name, value)
        }
        wrappedAttr.__bcPathPrefix = true
        proto.setAttribute = wrappedAttr
      }
    }

    // ---- ② 请求通道 ----
    if (typeof window.fetch === 'function' && !window.fetch.__bcPathPrefix) {
      const origFetch = window.fetch
      const wrappedFetch = function (input, init) {
        return origFetch.call(this, rewriteRequestInput(input), init)
      }
      wrappedFetch.__bcPathPrefix = true
      window.fetch = wrappedFetch
    }
    if (window.XMLHttpRequest && XMLHttpRequest.prototype.open
        && !XMLHttpRequest.prototype.open.__bcPathPrefix) {
      const origOpen = XMLHttpRequest.prototype.open
      const wrappedOpen = function (method, url, ...rest) {
        return origOpen.call(this, method, rewritePanelUrl(String(url)), ...rest)
      }
      wrappedOpen.__bcPathPrefix = true
      XMLHttpRequest.prototype.open = wrappedOpen
    }
    if (window.EventSource && !window.EventSource.__bcPathPrefix) {
      const OrigES = window.EventSource
      const WrappedES = function (url, cfg) { return new OrigES(rewritePanelUrl(String(url)), cfg) }
      WrappedES.prototype = OrigES.prototype
      WrappedES.__bcPathPrefix = true
      WrappedES.CONNECTING = 0; WrappedES.OPEN = 1; WrappedES.CLOSED = 2
      window.EventSource = WrappedES
    }
    if (window.WebSocket && !window.WebSocket.__bcPathPrefix) {
      const OrigWS = window.WebSocket
      const WrappedWS = function (url, protocols) {
        const u = (typeof url === 'string') ? rewritePanelUrl(url) : url
        return protocols === undefined ? new OrigWS(u) : new OrigWS(u, protocols)
      }
      WrappedWS.prototype = OrigWS.prototype
      WrappedWS.__bcPathPrefix = true
      WrappedWS.CONNECTING = 0; WrappedWS.OPEN = 1; WrappedWS.CLOSING = 2; WrappedWS.CLOSED = 3
      window.WebSocket = WrappedWS
    }
    if (typeof navigator !== 'undefined' && navigator.sendBeacon && !navigator.sendBeacon.__bcPathPrefix) {
      const origBeacon = navigator.sendBeacon.bind(navigator)
      const wrappedBeacon = function (url, data) { return origBeacon(rewritePanelUrl(String(url)), data) }
      wrappedBeacon.__bcPathPrefix = true
      navigator.sendBeacon = wrappedBeacon
    }

    // ---- ③ 已存在的 iframe 兜底 ----
    const sweep = () => {
      try {
        document.querySelectorAll('iframe[src^="/"]').forEach((f) => {
          const raw = f.getAttribute('src')
          const next = rewritePanelUrl(raw)
          if (next !== raw) f.setAttribute('src', next)
        })
      } catch { /* 忽略单点失败 */ }
    }
    sweep()
    if (document.readyState !== 'complete') {
      document.addEventListener('DOMContentLoaded', sweep, { once: true })
    }
    return true
  } catch {
    return false
  }
}
