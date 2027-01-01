/**
 * host/selfheal.js — 隧道后台自愈(2026-12-19,「更新后不重启 DSH 一直提示端口已释放」根治件)。
 *
 * 病灶:服务端在「端口离线 + 心跳停超宽限期」后回收端口(lease 回收,防端口池占满),
 * 而本机 frpc 可能仍活着、日志仍是 start proxy success —— 全链路没有任何一方会主动
 * 重新认领端口,面板二维码照样出,扫码全是 502「端口已释放」,唯一出口是重启 DSH。
 * 解法(三层,全部向后兼容):
 *   1) 闸机:心跳连续 401/403 → state.lease_lost=1(专用新字段,看门狗/旧插件不认识);
 *   2) 本模块:每 60s 自检 —— official 模式 + 闸机在跑 + lease_lost=1 → 复用 ensure
 *      的并发互斥(tunnelState.ensureRunning),走 buildTunnel 的 stop→claim 新端口→
 *      start 全流程,成功即清标记;失败有 10 分钟冷却,不会打爆服务端;
 *   3) tunnelReady():lease_lost=1 时拦下二维码(pending=true → 前端自动轮询)。
 * 另含 boot ensure:DSH 重启后 20s,若「上次隧道在跑」(state 残留 tunnel_ok=true 且
 * 非手动停止——闸机 stop 自 2026-12-19 起显式写 tunnel_ok=false)且闸机没起,自动
 * 拉起,链路无感恢复;用户主动停过/有提权残留(会弹 UAC)时绝不代拉。
 */
import { portOpen, gatePort, buildTunnel } from './tunnel.js'
import { readSecrets, readState } from './state-io.js'
import { tunnelState, SELF_HEAL_COOLDOWN_MS } from './tunnel-state.js'

const SELF_HEAL_INTERVAL_MS = 60 * 1000
const BOOT_ENSURE_DELAY_MS = 20 * 1000

/** official 模式且持有 server_token 才参与自愈;selfhost/未配置一律不碰。 */
function officialReady() {
  let sec = null
  try { sec = readSecrets() } catch { return null }
  if (!sec || sec.server_mode !== 'official' || !sec.server_token) return null
  return sec
}

/** 与 lifecycle ensure 路由同款并发互斥:标志在创建 promise 前同步落位,无竞态窗口。 */
function busy() {
  return !!(tunnelState.ensureRunning || tunnelState.stopRunning || tunnelState.repairRunning)
}

async function runEnsure() {
  if (busy()) return
  let settle
  const gate = new Promise((r) => { settle = r })
  tunnelState.ensureRunning = gate
  try {
    const result = await buildTunnel()
    tunnelState.lastEnsureError = result?.ok === false ? String(result.error || '') : ''
  } catch (error) { tunnelState.lastEnsureError = String(error?.message || error) }
  finally {
    if (tunnelState.ensureRunning === gate) tunnelState.ensureRunning = null
    settle()
  }
}

/** lease_lost 自愈:重建隧道(stop→claim 新端口→start),成功即清标记。 */
export async function selfHealTick() {
  if (busy() || !officialReady()) return
  const st = readState()
  if (st.lease_lost !== 1) return
  // 休眠/唤醒/停止是服务端编排的状态机,绝不代跑(会顶掉 stopping/sleeping/waking)。
  if (String(st.tunnel_mode || 'active') !== 'active') return
  // 闸机没在跑 = 用户主动停过,不代拉(点「开始控制」才起)。
  if (!(await portOpen(gatePort()))) return
  const current = readState()
  if (busy() || !officialReady() || current.lease_lost !== 1 || (current.tunnel_mode || 'active') !== 'active') return
  const now = Date.now()
  if (now - (tunnelState.lastSelfHealAt || 0) < SELF_HEAL_COOLDOWN_MS) return
  tunnelState.lastSelfHealAt = now
  await runEnsure()
}

/** DSH 重启后的开机恢复:只恢复「上次在跑」的隧道,绝不违背用户的停止意愿。 */
export async function bootEnsureTick() {
  if (!officialReady()) return
  const st = readState()
  if (!(Number(st.remote_port) > 0)) return
  // state 残留 tunnel_ok=true = 上次会话隧道在跑(闸机 stop 会显式写 false)。
  if (st.tunnel_ok !== true) return
  if (await portOpen(gatePort())) return
  // 有提权残留时不自动动:cmd_start 清残留会弹 UAC,开机弹窗太惊吓,交给用户点按钮。
  if (Array.isArray(st.elevated_leftovers) && st.elevated_leftovers.length) return
  if (readState().tunnel_ok !== true || !officialReady()) return
  await runEnsure()
}

let selfHealTimer = null
let bootTimer = null

/** 清理自愈定时器(interval + boot timeout);重复调用无害。 */
export function stopTunnelSelfHeal() {
  if (selfHealTimer) {
    clearInterval(selfHealTimer)
    selfHealTimer = null
  }
  if (bootTimer) {
    clearTimeout(bootTimer)
    bootTimer = null
  }
}

/**
 * 插件加载时调用:周期自愈 + 延迟开机恢复。幂等,重复调用只挂一份定时器;
 * 返回 cleanup 供 ctx.effect 在 dispose/热重载时调用——否则旧模块闭包里的
 * interval 会继续跑,旧实例与新实例的 tunnelState 不共享,可能同时 buildTunnel
 * (P2-5,2026-12-20 审计)。
 */
export function startTunnelSelfHeal() {
  if (selfHealTimer) return stopTunnelSelfHeal
  selfHealTimer = setInterval(() => { selfHealTick().catch(() => {}) }, SELF_HEAL_INTERVAL_MS)
  if (selfHealTimer.unref) selfHealTimer.unref()
  bootTimer = setTimeout(() => { bootEnsureTick().catch(() => {}) }, BOOT_ENSURE_DELAY_MS)
  if (bootTimer.unref) bootTimer.unref()
  return stopTunnelSelfHeal
}
