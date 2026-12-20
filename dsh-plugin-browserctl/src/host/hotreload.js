/**
 * host/hotreload.js — 「立即热重载」(2026-12-19,2026-12-20 补强):
 * 自更新完成后的「重启门」(kb/34.7)要求用户重启 DSH 才能让新 host 半生效。
 * 本模块借鉴 dsh-unlag 的 press 实现,调 DSH 内置 hmr 服务的 reconcileProfile()
 * 在不重启 DSH 的前提下整体重组 profile:从磁盘重读插件模块并重新激活
 * (host+client 两半都换新),客户端 bundle rev 随之更新。
 *
 * 2026-12-20 补强(对照 unlag 1.17.20):
 *   - nested transaction 自动重试(另一个刷新正持有 hmr 队列时,不能一次失败就判死);
 *   - 结果写回 globalThis(插件模块会被 reconcile 换掉,普通模块变量会丢),
 *     供 /api/status 的 host.hotReload 字段轮询;
 *   - warnings / pending / restartReason 原样回传:restartReason 非空 = 这次重组
 *     仍需要真正重启 DSH,客户端不能再假装修好了;
 *   - 失败写 DSH 日志,不再静默吞掉。
 *
 * 安全要点(全部来自 unlag 实证过的坑,node_modules/dsh-unlag/index.js):
 *   - reconcileProfile 会 dispose 并替换我们自己这个模块实例 → 入队必须经
 *     transactionContext(hmr).exit(...) 逃离本插件即将销毁的上下文,并把
 *     runExclusive 的 promise 挂上 catch 防 unhandledRejection;
 *   - 先应答后重组:HTTP 响应立即返回,重组在 hmr 队列里后台跑完;成败由
 *     客户端轮询 /api/status 的 host.hotReload 结果自行判定;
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

// 结果跨模块实例保存:reconcileProfile 成功后本模块会被 dispose/替换,
// 普通模块变量归零;globalThis 上的状态不会。
const STATE_KEY = Symbol.for('dsh-plugin-browserctl.hotreload')
function state() {
  return (globalThis[STATE_KEY] ??= {
    last: { status: 'idle', at: 0, error: '', warnings: [], pending: [], restartReason: '', diskVersion: '' },
  })
}

/** /api/status 用:返回最近一次热重载的结果(只读副本,避免调用方改内存)。 */
export function hotReloadStatus() {
  const s = state().last
  return {
    status: String(s.status || 'idle'),
    at: Number(s.at) || 0,
    error: String(s.error || ''),
    warnings: Array.isArray(s.warnings) ? s.warnings.slice() : [],
    pending: Array.isArray(s.pending) ? s.pending.slice() : [],
    restartReason: String(s.restartReason || ''),
    diskVersion: String(s.diskVersion || ''),
  }
}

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

/** unlag 同款契约:另一个刷新正持有事务时,hmr 会以这句话拒绝嵌套。 */
function isNestedTransaction(error) {
  return /\btransactions? cannot be nested\b/iu.test(String((error && error.message) || error))
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

/**
 * 入队一次 reconcileProfile;nested transaction 时按 unlag 口径重试(最多 9 次,
 * 每次 250ms 让另一个刷新先跑完),其余错误原样抛出。
 */
async function reconcileWithRetry(hmr, required) {
  for (let attempt = 0; ; attempt++) {
    const exit = transactionContext(hmr)
    const inside = async () => hmr.reconcileProfile(required)
    try {
      return await (exit ? exit.exit(() => hmr.runExclusive(inside)) : hmr.runExclusive(inside))
    } catch (error) {
      if (!isNestedTransaction(error) || attempt >= 9) throw error
      await sleep(250)
    }
  }
}

function readDiskVersion() {
  try {
    return String(JSON.parse(readFileSync(path.join(PKG_ROOT, 'package.json'), 'utf8')).version || '')
  } catch { return '' }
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
  const diskVersion = readDiskVersion()
  state().last = { status: 'running', at: Date.now(), error: '', warnings: [], pending: [], restartReason: '', diskVersion }

  const run = async () => {
    try {
      const result = await reconcileWithRetry(hmr, required)
      const warnings = Array.isArray(result && result.warnings)
        ? result.warnings.map((x) => String(x)).slice(0, 20) : []
      const pending = Array.isArray(result && result.pending)
        ? result.pending.map((p) => ({
            url: String((p && p.url) || '').slice(0, 500),
            reason: String((p && p.reason) || ''),
          })).slice(0, 20) : []
      const restartReason = String((result && result.restartReason) || '')
      state().last = {
        status: restartReason || pending.length ? 'needsRestart' : 'done',
        at: Date.now(), error: '', warnings, pending, restartReason, diskVersion,
      }
      try { console.error('[browserctl] hot reload ' + state().last.status + (restartReason ? ' (' + restartReason + ')' : '')) } catch {}
    } catch (error) {
      const msg = String((error && error.message) || error)
      state().last = { status: 'failed', at: Date.now(), error: msg.slice(0, 500), warnings: [], pending: [], restartReason: '', diskVersion }
      try { console.error('[browserctl] hot reload failed:', error) } catch {}
    }
  }
  // 后台跑,应答立即返回;失败由 status 的 host.hotReload 让客户端看见
  try { void run() } catch {}
  sendJson(res, 200, { ok: true, started: true, diskVersion })
}
