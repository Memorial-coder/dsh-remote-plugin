/**
 * host/hotreload.js — 「立即热重载」(2026-12-19):
 * 自更新完成后的「重启门」(kb/34.7)要求用户重启 DSH 才能让新 host 半生效。
 * 本模块借鉴 dsh-unlag 的 press 实现,调 DSH 内置 hmr 服务的 reconcileProfile()
 * 在不重启 DSH 的前提下整体重组 profile:从磁盘重读插件模块并重新激活
 * (host+client 两半都换新),客户端 bundle rev 随之更新。
 * 安全要点(全部来自 unlag 实证过的坑,node_modules/dsh-unlag/index.js):
 *   - reconcileProfile 会 dispose 并替换我们自己这个模块实例 → 入队必须经
 *     transactionContext(hmr).exit(...) 逃离本插件即将销毁的上下文,并把
 *     runExclusive 的 promise 挂上 catch 防 unhandledRejection;
 *   - 先应答后重组:HTTP 响应立即返回,重组在 hmr 队列里后台跑完;成败由
 *     客户端重载页面后的重启门自行判定(门消失=成功,门仍在=失败可重试/重启);
 *   - required 集合 = 当前 running 的 Loader 条目剔除自身——self 换装是有意
 *     行为,不应判为失败(unlag 同款口径)。
 */
import { readFileSync } from 'node:fs'
import { AsyncLocalStorage } from 'node:async_hooks'
import path from 'node:path'
import { PKG_ROOT } from './const.js'
import { isLocalCall, sendJson } from './auth.js'

// apply() 时绑定的 cordis 上下文;热重载后新实例会再次绑定(dsh-identity 的
// rememberWebServer 同款模式,unlag 重组后同一动作会重放)。
let hostCtx = null
export function rememberHostContext(ctx) { hostCtx = ctx }

function safeGet(ctx, service) {
  try { return ctx ? ctx.get(service) : null } catch { return null }
}

// Loader 条目与 fiber 状态(defensive;unlag 同款:读不到≠没在跑)
function loaderEntryStates(ctx) {
  try {
    const loader = safeGet(ctx, 'loader')
    if (!loader || typeof loader.entries !== 'function') return null
    const states = new Map()
    for (const entry of loader.entries()) {
      const id = entry && entry.options && entry.options.id
      if (typeof id === 'string' && id !== '') states.set(id, (entry.fiber && entry.fiber.state) || null)
    }
    return states
  } catch { return null }
}

function activeEntryIds(ctx) {
  const states = loaderEntryStates(ctx)
  if (!states) return []
  return [...states].filter(([, state]) => state === 2).map(([id]) => id)
}

// hmr 队列的 AsyncLocalStorage;经它 .exit() 入队,逃出本插件正在被销毁的上下文
function transactionContext(service) {
  try {
    if (service && service.executing && typeof service.executing.exit === 'function') return service.executing
    if (service) for (const value of Object.values(service)) {
      if (value instanceof AsyncLocalStorage) return value
    }
  } catch {}
  return null
}

export const hotReload = async (req, res, url) => {
  // 重组会重启整个插件集(本机所有插件短暂下线再上线),远程面板不能代触发
  // (M4 口径,与重启闸机/弹 UAC 同级)。
  if ((req.method || 'GET') !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
  if (!isLocalCall(req)) {
    sendJson(res, 403, { ok: false, error: '仅限在这台电脑上操作(远程面板不能执行此操作)' })
    return
  }
  const hmr = safeGet(hostCtx, 'hmr')
  if (!hmr || typeof hmr.reconcileProfile !== 'function' || typeof hmr.runExclusive !== 'function') {
    sendJson(res, 503, { ok: false, hotReloadSupported: false, error: '此 DSH 未提供热重载服务(hmr),请重启 DSH 完成更新' })
    return
  }
  // 重组后的健康基线:现在在跑的条目,剔除本插件族(self 换装是有意行为)。
  // 必须在入队前取——重组开始后本模块随时可能被 dispose,ctx 不可再用。
  const required = activeEntryIds(hostCtx).filter((id) => !/browserctl/i.test(id))
  const exit = transactionContext(hmr)
  const inside = async () => hmr.reconcileProfile(required)
  const request = exit ? exit.exit(() => hmr.runExclusive(inside)) : hmr.runExclusive(inside)
  // 后台跑,成败由门自判;catch 只防 unhandledRejection
  try { request.catch(() => {}) } catch {}
  // 立即应答;顺带回报磁盘上的新版本号(重组完成后跑的就是它)
  let diskVersion = ''
  try {
    diskVersion = String(JSON.parse(readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version || '')
  } catch {}
  sendJson(res, 200, { ok: true, started: true, diskVersion })
}
