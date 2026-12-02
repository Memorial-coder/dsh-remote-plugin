/**
 * host/tunnel-state.js — 隧道会话状态(批次②a 自 src/index.js L97-106 收敛)。
 * 《大文件拆分计划》§3 允许的唯一重构:原来 src/index.js 顶层的三个模块级可变
 * let(sessionTunnel / ensureRunning / lastEnsureError)由 tunnel / routes / index
 * 多方读写,ESM 的 import 绑定只读,故收敛为下面的单一导出对象;
 * 读写语义不变,仅访问形式从裸变量改为 tunnelState.<字段>。
 */
export const tunnelState = {
  // 本 DSH 会话是否已建过隧道。首次 ensure(DSH 刚启动)必须重建:claim 全新随机端口,
  // 并清掉上次会话残留的分离 frpc/fwd(崩溃退出时 dispose 钩子不会跑)。会话内再次
  // ensure 只要隧道在跑就幂等返回 —— 开关插件面板绝不拆正在运行的隧道。
  sessionTunnel: false,
  // ensure 并发互斥:快速连点「开始控制」时只让一个真正执行,其余返回 pending
  ensureRunning: null,
  // 上一次 ensure 的失败原因。ensure 是后台跑的(前端拿到的是 pending),
  // 前端随后轮询 /browserctl/api/status;失败时若不在 status 里透出来,
  // 面板就会永远停在"隧道正在建立",用户完全看不到原因(同学实测反馈)。
  lastEnsureError: '',
}
