/**
 * host/tunnel-state.js — 隧道会话状态(批次②a 自 src/index.js L97-106 收敛)。
 * 《大文件拆分计划》§3 允许的唯一重构:原来 src/index.js 顶层的三个模块级可变
 * let(sessionTunnel / ensureRunning / lastEnsureError)由 tunnel / routes / index
 * 多方读写,ESM 的 import 绑定只读,故收敛为下面的单一导出对象;
 * 读写语义不变,仅访问形式从裸变量改为 tunnelState.<字段>。
 */
export const SELF_HEAL_COOLDOWN_MS = 10 * 60 * 1000

export const tunnelState = {
  lastSelfHealAt: 0,
  // 本 DSH 会话是否已建过隧道。首次 ensure(DSH 刚启动)必须重建:claim 全新随机端口,
  // 并清掉上次会话残留的分离 frpc/fwd(崩溃退出时 dispose 钩子不会跑)。会话内再次
  // ensure 只要隧道在跑就幂等返回 —— 开关插件面板绝不拆正在运行的隧道。
  sessionTunnel: false,
  // ensure 并发互斥:快速连点「开始控制」时只让一个真正执行,其余返回 pending
  ensureRunning: null,
  // /stop 正在执行(本机 browserctl.py stop + 服务端 release-port 的整个窗口)。
  // 审计 P1-3:stop 与 ensure/repair 必须共用这一互斥状态 —— 否则 ensure 刚 claim
  // 到新端口,晚到的 stop release 会按服务端当前 user.remotePort 把新端口删掉,
  // registry 缺端口 → 公网 502。ensure/repair 启动前等待它,buildTunnel 检测到就
  // 拒绝启动(含 selfheal/index 等绕过路由的调用方)。
  stopRunning: null,
  // repair-tunnel 正在执行(就地 browserctl.py start + 最长 100s 轮询)。
  // 审计 P1-3:stop 要等它结束,ensure 检测到就返回 pending,避免 start 与 stop 交叉。
  repairRunning: null,
  // 上一次 ensure 的失败原因。ensure 是后台跑的(前端拿到的是 pending),
  // 前端随后轮询 /browserctl/api/status;失败时若不在 status 里透出来,
  // 面板就会永远停在"隧道正在建立",用户完全看不到原因(同学实测反馈)。
  lastEnsureError: '',
}
