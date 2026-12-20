// 剪贴板统一封装(2026-12-20):navigator.clipboard 在非安全上下文/旧 WebView 中
// 可能不存在或被拒绝。直接 `navigator.clipboard?.writeText(...).then(...)` 会短路,
// 按钮永远不显示「已复制」。这里保留现代 API,同时提供 textarea + execCommand 兜底。
export async function copyText(text) {
  const value = String(text == null ? '' : text)
  if (!value) return false
  try {
    if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch { /* 继续走 execCommand 兜底 */ }
  try {
    const ta = document.createElement('textarea')
    ta.value = value
    ta.setAttribute('readonly', '')
    ta.style.cssText = 'position:fixed;left:-9999px;top:0;opacity:0'
    document.body.appendChild(ta)
    const active = document.activeElement
    ta.select()
    const ok = document.execCommand('copy')
    try { ta.remove() } catch {}
    try { if (active && active.focus) active.focus() } catch {}
    return !!ok
  } catch {
    return false
  }
}
