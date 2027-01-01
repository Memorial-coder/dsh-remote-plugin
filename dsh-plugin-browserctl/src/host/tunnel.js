/**
 * host/tunnel.js — 隧道生命周期(批次②a 自 src/index.js L407-547/755-772/853-924/
 * 1086-1240 纯搬运):tunnelReady(含 frpc 日志自愈)/tunnelGuard/buildTunnel/
 * waitTunnelReady/portOpen/gatePort/runBrowserctl(Async)/startLogFd/startLogTail/
 * lastSuccessPort + 日志逐行转码 decodeLog*(GBK/UTF-8 混排自愈)。
 * sessionTunnel 读写收敛为 host/tunnel-state.js 的 tunnelState(唯一允许的重构)。
 */
import { spawn } from 'node:child_process'
import net from 'node:net'
import { closeSync, existsSync, openSync, readFileSync, readSync, statSync, truncateSync } from 'node:fs'
import path from 'node:path'
import {
  FRPC_LOG,
  OFFICIAL_API_BASE,
  ROOT,
  SCRIPT_PATH,
  START_LOG,
  START_LOG_MAX,
  coreNotFoundError,
} from './const.js'
import { pidAlive, readSecrets, readSecretsForWrite, readState, writeSecrets, writeStateFields } from './state-io.js'
import { PY_NOT_FOUND, resolvePython } from './elevate.js'
import { sendJson } from './auth.js'
import { tunnelState, SELF_HEAL_COOLDOWN_MS } from './tunnel-state.js'
import { ensureDshIdentityEnv } from './dsh-identity.js'

// ---- 生命周期超时(2026-12-20 审计 P1-3/P1-4) ------------------------------
// stop 要等 cmd_stop 完整走完(taskkill 每个进程 15s 上限 + PowerShell CIM 30s 上限 +
// _ctl_lock 最长 30s),旧代码 8s 就往下走,把「还在清杀」当成「已经停完」。
// 现在超时即失败(不再写新端口/不 start),同时给足正常清理窗口。
const DEFAULT_STOP_TIMEOUT_MS = 60 * 1000

/** stop 子进程的等待上限;测试用 BC_STOP_TIMEOUT_MS 缩短(生产不设置)。 */
function stopTimeoutMs() {
  const n = Number(process.env.BC_STOP_TIMEOUT_MS)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_STOP_TIMEOUT_MS
}

// ---- 测试注入点 ------------------------------------------------------------
// 生命周期回归测试需要 mock spawn(不启动真实 browserctl.py)与 Python 解析
// (测试机可能没装 Python)。生产路径永远用下面两个真实实现;除测试外没有任何
// 调用方会碰 runtime。
const runtime = { spawn, resolvePython }

/** 仅供 test/tunnel-stop-regression.mjs 使用:替换 spawn / resolvePython。 */
function __setTunnelRuntimeForTest(patch) {
  if (patch && typeof patch.spawn === 'function') runtime.spawn = patch.spawn
  if (patch && typeof patch.resolvePython === 'function') runtime.resolvePython = patch.resolvePython
}

/** 仅供测试使用:恢复真实 spawn / resolvePython。 */
function __resetTunnelRuntimeForTest() {
  runtime.spawn = spawn
  runtime.resolvePython = resolvePython
}

// ---- 隧道就绪门禁 ----------------------------------------------------------
// 二维码只有在内网转发 + frp 隧道真正连通后才有意义:否则用户扫到的链接打开就是 502
// (公网入口在,但背后 frpc 没连上)。闸机(新版 browserctl.py)在 state 里落
// tunnel_ok / tunnel_error / tunnel_ts / frpc_pid,这里据此在**生成二维码之前**拦截。
// tunnel_ok 的判定依据是 frpc 日志出现 `start proxy success`(远端端口已注册到 frps),
// 不是「进程活着」—— 所以有 tunnel_ok 时以它为准,frpc_pid 只做辅助展示。
// 兼容旧闸机(state 无 tunnel_ok):按 remote_port > 0 && frpc_pid 存活判定;
// 两个字段都没有 → 允许(保持旧行为,绝不因为升级插件把老环境一刀切拒掉)。

// 日志文件编码自愈(2026-11-09 用户实测导出仍有方块):
// 中文 Windows 上 Python 子进程默认按 ANSI/GBK 写日志(browserctl_fwd/start/watch.log 实测全是 GBK),
// 而 frpc.exe(Go)写 UTF-8 —— 同一份诊断导出里两种编码混着。Buffer.toString('utf8') 遇 GBK 字节
// 会把失效序列替换成 U+FFFD,任何查看器都渲染成 □(记事本也救不了)。对策:按行解码,先 utf8 严格
// (fatal),失败退 GBK,再失败才让 utf8 宽松兜底出 U+FFFD。GBK 多字节对的尾字节 ≥0x40,不可能是
// \n(0x0A),所以按 \n 切行不会劈开一个 GBK/UTF-8 编码单元。TextDecoder('gbk') 依赖 ICU,
// Node/Electron 默认全量 ICU;个别精简构建拿不到时跳过 GBK 档(退回旧行为)。
const DIAG_UTF8_STRICT = new TextDecoder('utf-8', { fatal: true })
let DIAG_GBK_DECODER = null
try { DIAG_GBK_DECODER = new TextDecoder('gbk') } catch { DIAG_GBK_DECODER = null }

/** 单行字节 → 文本:utf8 严格 → GBK → utf8 宽松(兜底 U+FFFD)。 */
function decodeLogLine(lineBuf) {
  try { return DIAG_UTF8_STRICT.decode(lineBuf) } catch { /* 试下一档 */ }
  if (DIAG_GBK_DECODER) {
    try { return DIAG_GBK_DECODER.decode(lineBuf) } catch { /* 试兜底档 */ }
  }
  return lineBuf.toString('utf8')
}

/** 日志字节流按 \n 切行逐行转码(换行原样保留)。 */
function decodeLogBuffer(buf) {
  let out = ''
  let i = 0
  const n = buf.length
  while (i < n) {
    let j = buf.indexOf(0x0a, i)
    if (j < 0) j = n
    out += decodeLogLine(buf.subarray(i, j < n ? j + 1 : n))
    i = j < n ? j + 1 : n
  }
  return out
}

/** 读文本文件尾部(最多 maxBytes)。读不到返回 ''。
 *  P10 处置(2026-12-11):曾试加 1.5s mtime 缓存,但「同长度覆写落在同一 mtime 刻度」
 *  时会吐旧端口内容,而本函数的读数直接喂给 tunnelReady 的就绪判定
 *  (lastSuccessPort===want)——缓存省一次 64KB 读,却给就绪主路径引入误判风险,
 *  回归测试也抓到 flake。收益小风险大,放弃缓存,保持直读。 */
function readTextTail(file, maxBytes = 262144) {
  try {
    const info = statSync(file)
    if (!info.isFile() || info.size <= 0) return ''
    const start = Math.max(0, info.size - maxBytes)
    const len = info.size - start
    const fd = openSync(file, 'r')
    try {
      const buf = Buffer.alloc(len)
      readSync(fd, buf, 0, len, start)
      return decodeLogBuffer(buf)
    } finally {
      closeSync(fd)
    }
  } catch {
    return ''
  }
}

const FRPC_START_MARK = 'start frpc service for config file'

// frpc 每次启动都写这一行;就绪/端口判定只能看「本次启动之后」的日志,
// 否则上次 frpc 的 start proxy success 会冒充本次成功。2026-12-20 独立版实测:
// 14:04:07 的新 frpc 还在凭 already exists 重试,14:03:42 的旧成功行却让闸机
// 在 14:04:22 就写了 tunnel_ok=true,比真正成功早 19 秒 → 公网 ECONNREFUSED。
function logSinceLastStart(text) {
  const s = String(text || '')
  const i = s.lastIndexOf(FRPC_START_MARK)
  return i >= 0 ? s.slice(i) : s
}

/** 日志里最后一条 `start proxy success` 对应的远端端口;取不到返回 0。 */
function lastSuccessPort(text) {
  let port = 0
  for (const line of logSinceLastStart(text).split('\n')) {
    if (!line.includes('start proxy success')) continue
    const m = line.match(/dsh_web_(\d+)/)
    if (m) port = parseInt(m[1], 10) || 0
  }
  return port
}

/** 当前 frpc 是否正卡在 frps 的「proxy already exists」重试窗口里。 */
function frpcWaitingRelease() {
  try {
    const st = readState()
    const pid = Number(st.frpc_pid) || 0
    if (pid <= 0 || !pidAlive(pid)) return false
    const seg = logSinceLastStart(readTextTail(FRPC_LOG))
    return /already exists/.test(seg) && lastSuccessPort(seg) === 0
  } catch {
    return false
  }
}

/** 这些措辞都是「闸机正在自愈」的瞬时态:面板应当自动重试,而不是直接报错让人再点一次。 */
const TRANSIENT_TUNNEL_RE = /正在启动|正在重拉|等待端口注册|正在按新端口重启|正在重建/

/** 隧道是否就绪。返回 {ok:true,tunnel:{...}} 或 {ok:false, error:'可读原因', tunnel:{pending}}。导出供测试。 */
function tunnelReady() {
  const st = readState()
  const pid = Number(st.frpc_pid) || 0
  const want = Number(st.remote_port) || 0
  const tunnel = {
    ok: false,
    error: '',
    port: want,
    pid,
    ts: Number(st.tunnel_ts) || 0,
    pending: false,
  }
  // lease_lost(2026-12-19):闸机心跳连续 401/403(服务端已回收端口/密钥失效)时,
  // 闸机写 state.lease_lost=1 —— 此时 frpc 可能还连着、日志仍是 start proxy success,
  // 只看本地证据会「假就绪」,用户扫码拿到的全是 502「端口已释放」。这里优先拦下:
  // 文案可自愈 + pending=true 让二维码自动轮询;后台自愈定时器(host/selfheal.js)
  // 会 stop→claim 新端口→start,全程用户无感。旧闸机 state 无此字段,行为不变。
  if (st.lease_lost === 1 && readSecrets().server_mode !== 'selfhost') {
    const leaseErr = String(st.tunnel_error || '服务端已回收端口或连接密钥失效:正在自动重建隧道')
    tunnel.ok = false
    tunnel.error = leaseErr
    tunnel.pending = !!tunnelState.ensureRunning || !tunnelState.lastSelfHealAt
      || Date.now() - tunnelState.lastSelfHealAt >= SELF_HEAL_COOLDOWN_MS
    if (!tunnel.pending) {
      tunnel.error = tunnelState.lastEnsureError || '端口未能自动恢复，请重建隧道。'
      return { ok: false, error: tunnel.error, tunnel }
    }
    return { ok: false, error: leaseErr, tunnel }
  }
  const hasFlag = Object.prototype.hasOwnProperty.call(st, 'tunnel_ok')
  // 远端端口相同并不能证明 frpc 仍指向本副本。避让端口后，在新映射生效前禁止出码。
  if (pid > 0 && Number(st.frpc_local_port) > 0 && Number(st.fwd_port) > 0
      && Number(st.frpc_local_port) !== Number(st.fwd_port) && pidAlive(pid)) {
    const error = '本机转发端口已变化，隧道尚未切换到当前闸机。'
    return { ok: false, error, tunnel: { ...tunnel, error, pending: pidAlive(st.watchdog_pid) } }
  }
  // 自愈:state 说隧道没就绪,但 frpc 进程活着、且日志里最后一条 start proxy success
  // 正是当前端口 → 隧道其实在服务。典型来源:claim 换端口后的竞态、看门狗刚重拉完、
  // 上次判定被重复 frpc 的 "already exists" 带偏(state 指向失败的那份进程)。
  // 闸机看门狗要 5 秒一拍才会纠正,这 5 秒里面板已经白屏报错、用户只能"再点一次";
  // 所以插件这边先按日志自查一次,顺手把 state 修正回来。
  if ((!hasFlag || st.tunnel_ok !== true) && pid > 0 && pidAlive(pid)) {
    if (want > 0 && lastSuccessPort(readTextTail(FRPC_LOG)) === want) {
      try {
        // M6:字段级写,不回写整快照(避免盖掉闸机刚落的其它字段)
        writeStateFields({ tunnel_ok: true, tunnel_error: '', tunnel_ts: Date.now() / 1000 })
      } catch {}
      return { ok: true, tunnel: { ...tunnel, ok: true } }
    }
  }
  if (hasFlag) {
    if (st.tunnel_ok === true) {
      // 陈旧就绪复核(2026-12-02 用户现场):state.tunnel_ok 是**上一次**成功的快照,
      // frpc 被安全软件杀掉 / start 半途被打断时它不会自己变回 false。
      // 实测:DSH 冷启动 fwd 绑端口花了 31s,旧探活窗口提前判死 → start 在
      // ensure_forwarder 就退出,frpc 与看门狗都没拉起,而 state 里还留着昨天的
      // tunnel_ok=true、remote_port=15391(frpc 日志最后成功的是 20799)。
      // 面板横幅据此显示「隧道就绪」→「开始控制」按钮被隐藏,二维码却报
      // 「端口不一致,请点开始控制」→ 死锁,只能手动重启 DSH。
      // 判据只认「实证性陈旧」,没有证据时仍以 flag 为准(兼容老闸机/精简 state):
      //   ① 日志最后一条 start proxy success 的端口 ≠ remote_port(旧端口残留);
      //   ② state 记了 frpc_pid 但进程已死。
      // ①② 任一成立 → 未就绪;若看门狗/frpc 还有活着的(自愈链在跑)给 pending=true,
      // 前端自动重试;全死 → pending=false,直接把错误和「重建隧道」按钮摆出来。
      const watchdogPid = Number(st.watchdog_pid) || 0
      const watchdogUp = watchdogPid > 0 && pidAlive(watchdogPid)
      const frpcUp = pid > 0 && pidAlive(pid)
      const logText = readTextTail(FRPC_LOG)
      const logPort = want > 0 ? lastSuccessPort(logText) : 0
      // 明确看到新的启动标记，就不能再沿用上次的 true。旧版没有标记时保持兼容。
      if (want > 0 && frpcUp && !logPort && logText.includes(FRPC_START_MARK)
          && !/already exists/.test(logSinceLastStart(logText))) {
        const error = '正在等待当前隧道注册端口，请稍候。'
        return { ok: false, error, tunnel: { ...tunnel, error, pending: true } }
      }
      // state.tunnel_ok 可能是旧快照(1.1.28 之前的闸机误判把 true 写早了):
      // 本次 frpc 启动后还没有 success,且它在 already exists 重试 → 不是就绪,
      // 旧 state 的 true 也不能当证据。给 pending 让二维码轮询等待,而不是出码。
      const waitingRelease = logPort === 0 && frpcUp && /already exists/.test(logSinceLastStart(logText))
      if (waitingRelease) {
        const error = '隧道正在重建:旧连接正在释放(约 30 秒),请稍候;不要重复重启'
        return { ok: false, error, tunnel: { ...tunnel, ok: false, error, pending: true } }
      }
      const portMismatch = logPort > 0 && want > 0 && logPort !== want
      const frpcStale = pid > 0 && !frpcUp
      if (portMismatch || frpcStale) {
        const error = portMismatch
          ? ('隧道端口不一致(本机 frpc 注册的是 ' + logPort + ',服务器分配的应是 ' + want + '):'
             + (watchdogUp || frpcUp ? '看门狗正在按新端口重建,请稍候' : '点「重建隧道」重新拉起 frpc'))
          : ('隧道进程已退出(frpc pid=' + pid + '):'
             + (watchdogUp ? '看门狗正在重拉,请稍候' : '点「重建隧道」重新拉起 frpc'))
        const pending = watchdogUp || frpcUp
        return { ok: false, error, tunnel: { ...tunnel, ok: false, error, pending } }
      }
      return { ok: true, tunnel: { ...tunnel, ok: true } }
    }
    const reason = String(st.tunnel_error || '').trim()
    const error = reason || '隧道尚未建立(frpc 未连接),请稍候或重新点「开始控制」'
    // pending = 闸机正在自愈(启动中/重拉中/端口切换中),前端据此自动重试而不是让人再点
    const pending = (pid > 0 && pidAlive(pid)) || TRANSIENT_TUNNEL_RE.test(error)
    return { ok: false, error, tunnel: { ...tunnel, error, pending } }
  }
  // 旧闸机兼容分支:没有 tunnel_ok 字段
  if (want > 0 || pid > 0) {
    if (want > 0 && pidAlive(pid)) return { ok: true, tunnel: { ...tunnel, ok: true } }
    const error = '隧道尚未建立(frpc 进程未运行),请先点「开始控制」'
    return { ok: false, error, tunnel: { ...tunnel, error } }
  }
  return { ok: true, tunnel: { ...tunnel, ok: true } }
}

/** 二维码类路由的统一门禁:未就绪直接 503 + 可读原因,绝不把扫了会 502 的码发出去。
 *  2026-11-29:state 说就绪后再实探一次闸机端口——state 可能是陈旧的(闸机刚被外部
 *  杀掉/端口被抢走),旧逻辑直接放行,二维码路由里的 fetch 才失败,错误文案还是
 *  「先点开始控制」,和 /api/status 的 forwarder(同一 portOpen 判据)互相矛盾。
 *  现在门禁与 /api/status 同口径:端口实连不上就拦下,pending=false 明确告诉前端
 *  「没有任何东西在自愈」,不要自动重试,直接交回「开始控制」按钮。 */
async function tunnelGuard(res) {
  const ready = tunnelReady()
  if (ready.ok) {
    if (await portOpen(gatePort())) return true
    sendJson(res, 503, {
      ok: false,
      error: '闸机未运行:先点"开始控制"启动隧道(或运行 browserctl.py start)',
      tunnel: { ...ready.tunnel, ok: false, pending: false },
    })
    return false
  }
  sendJson(res, 503, { ok: false, error: '隧道未建立：' + (ready.error || '请先点「开始控制」'),
                       tunnel: ready.tunnel })
  return false
}

function startLogFd() {
  try {
    // 超过上限先清空,别让日志无限涨
    if (existsSync(START_LOG) && statSync(START_LOG).size > START_LOG_MAX) {
      truncateSync(START_LOG, 0)
    }
    return openSync(START_LOG, 'a')
  } catch { return null }
}

/** 读启动日志尾部,给面板显示失败原因用。最多取最后 n 行。 */
function startLogTail(n = 25) {
  try {
    const txt = decodeLogBuffer(readFileSync(START_LOG))
    const lines = txt.split(/\r?\n/).filter(l => l.trim())
    return lines.slice(-n).join('\n')
  } catch { return '' }
}

// 探活窗口放行(2026-12-03):这台机器 fwd 冷启动实测要 45-60s,闸机默认 45s 探活
// 边线失败 → cmd_start 跳过 ensure_tunnel(只拉看门狗)→ frpc 没人重拉。插件侧统一
// 注入 BC_FWD_PROBE_SEC=75,让 start 一次等够,别在「即将就绪」时判死。
// ⚠️ 模块级函数:runBrowserctl 与 runBrowserctlAsync 两个 spawn 都要用——
// 2026-12-03 事故:首版把 const childEnv 写在 runBrowserctl 里、Async 里也引用,
// ReferenceError「childEnv is not defined」让所有 ensure 启动直接失败。
function spawnEnv() {
  // 多 DSH 感知(2026-12-19):spawn 前把「本 app 身份」种进 process.env(见
  // dsh-identity.js)。幂等;getOrigin 就绪前重复调用,成功后零开销。
  ensureDshIdentityEnv()
  // 探活窗口 Linux 也适用(冷启动 fwd 慢同样会被 45s 默认窗口误判)。
  return { ...process.env, BC_FWD_PROBE_SEC: '75' }
}

function runBrowserctl(args) {
  const script = SCRIPT_PATH
  if (!existsSync(script)) {
    return { started: false, error: ROOT ? ('browserctl.py 不存在: ' + script) : coreNotFoundError() }
  }
  const py = runtime.resolvePython()
  if (py.missing) return { started: false, error: PY_NOT_FOUND }
  const creationflags = process.platform === 'win32'
    ? (0x00000008 | 0x00000200 | 0x01000000 | 0x08000000) // DETACHED_PROCESS | CREATE_NEW_PROCESS_GROUP | CREATE_BREAKAWAY_FROM_JOB | CREATE_NO_WINDOW
    : 0
  const fd = startLogFd()
  // 不注入 PYTHONUTF8/PYTHONIOENCODING(2026-11-09 已撤):强制 UTF-8 后,闸机父进程
  // 按 UTF-8 解码 tasklist/netstat 等 GBK 输出,_readerthread 直接 UnicodeDecodeError、
  // 输出整段丢失(自愈路径失灵)。日志乱码由 decodeLogBuffer 按行转码兜底,足够且无副作用。
  const child = runtime.spawn(py.cmd, [...py.pre, script, ...args], {
    cwd: path.dirname(script),
    // 有 fd 就把子进程输出落盘(失败原因可回读);拿不到 fd 才退回忽略
    stdio: fd === null ? 'ignore' : ['ignore', fd, fd],
    detached: true,
    creationflags,
    env: spawnEnv(),
  })
  if (fd !== null) { try { closeSync(fd) } catch {} }
  // 必须有 error 监听:ChildProcess 的 'error' 事件无人监听会抛成未捕获异常,
  // 可能连带把 DSH 主进程搞崩(旧代码在这里是裸 spawn)。
  child.on('error', () => {})
  child.unref()
  return { started: true }
}

/**
 * 超时兜底:尽量杀掉整棵子进程树。
 * Windows: taskkill /PID <pid> /T /F(与闸机 cmd_stop 同口径,能带走 fwd/frpc/watchdog);
 * Unix: detached spawn 让子进程成为进程组组长,对 -pid 发 SIGKILL 结束整组。
 * 失败时退回单进程 child.kill(),绝不让超时分支直接吞掉。
 */
function killProcessTree(child) {
  const pid = Number(child && child.pid)
  if (!(pid > 0)) {
    try { child.kill() } catch {}
    return
  }
  if (process.platform === 'win32') {
    try {
      const killer = runtime.spawn('taskkill', ['/PID', String(pid), '/T', '/F'],
        { stdio: 'ignore', windowsHide: true })
      if (killer) {
        killer.on('error', () => {})
        if (typeof killer.unref === 'function') killer.unref()
      }
      return
    } catch { /* 回退单进程 kill */ }
  } else {
    try { process.kill(-pid, 'SIGKILL'); return } catch { /* 回退单进程 kill */ }
  }
  try { child.kill() } catch {}
}

/** stop 失败原因的统一文案(构建错误返回 / API 返回共用)。 */
function describeRunFailure(r, action) {
  const what = action || 'browserctl.py stop'
  if (!r) return what + ' 失败:未知错误'
  if (r.timedOut) {
    return what + ' 超时(' + (Number(r.timeoutMs) || 0) + 'ms),已终止进程树;'
      + '未继续申请端口或启动,请稍后重试'
  }
  if (r.error) return what + ' 失败:' + String(r.error)
  if (r.exitCode !== undefined && r.exitCode !== null) {
    return what + ' 失败:退出码 ' + r.exitCode
  }
  if (r.started === false) return what + ' 失败:未成功启动'
  return what + ' 失败'
}

// 异步版 runBrowserctl:等待子进程退出(或超时),不阻塞事件循环。
// 审计 P1-4:超时也必须返回**可识别失败**(timedOut + error),由调用方决定不能
// 继续写新端口/start;旧实现只回 {started:false,timedOut:true},buildTunnel 只看
// error 字段 → 超时后照常 claim/start,旧 stop 的清杀动作会杀掉刚拉起的新进程。
function runBrowserctlAsync(args, timeoutMs = 8000) {
  return new Promise((resolve) => {
    const script = SCRIPT_PATH
    if (!existsSync(script)) {
      resolve({ started: false, ok: false, error: ROOT ? ('browserctl.py 不存在: ' + script) : coreNotFoundError() })
      return
    }
    const py = runtime.resolvePython()
    if (py.missing) { resolve({ started: false, ok: false, error: PY_NOT_FOUND }); return }
    const creationflags = process.platform === 'win32'
      ? (0x00000008 | 0x00000200 | 0x01000000 | 0x08000000)
      : 0
    let done = false
    let timer = null
    let stdoutTail = ''
    let stderrTail = ''
    const finish = (payload) => {
      if (done) return
      done = true
      if (timer) clearTimeout(timer)
      resolve(payload)
    }
    let child
    try {
      child = runtime.spawn(py.cmd, [...py.pre, script, ...args], {
        cwd: path.dirname(script),
        // 同 runBrowserctl:不注入 PYTHONUTF8(见其注释,2026-11-09 已撤);探活窗口同注入。
        // 捕获输出:stop 抢 _ctl_lock 超时时 cmd_stop 会打印原因,旧实现
        // stdio:'ignore' 只能给用户看「退出码 1」,面板无从判断是启动尚未结束。
        stdio: ['ignore', 'pipe', 'pipe'],
        detached: true,
        creationflags,
        env: spawnEnv(),
      })
    } catch (e) {
      finish({ started: false, ok: false, error: String((e && e.message) || e) })
      return
    }
    const collect = (stream, which) => {
      if (!stream || typeof stream.on !== 'function') return
      stream.on('data', (chunk) => {
        const text = String(chunk)
        if (which === 'out') stdoutTail = (stdoutTail + text).slice(-2000)
        else stderrTail = (stderrTail + text).slice(-2000)
      })
    }
    collect(child.stdout, 'out')
    collect(child.stderr, 'err')
    timer = setTimeout(() => {
      if (done) return
      done = true
      killProcessTree(child)
      const detail = String(stderrTail || stdoutTail || '').trim().split(/\r?\n/).slice(-4).join(' | ')
      resolve({
        started: false,
        ok: false,
        timedOut: true,
        timeoutMs,
        error: 'browserctl.py ' + String((args && args[0]) || '') + ' 超时(' + timeoutMs + 'ms),'
          + '已终止进程树' + (detail ? (' — ' + detail) : ''),
      })
    }, timeoutMs)
    child.on('exit', (code, signal) => {
      // 只有正常退出码 0 才算成功;被信号杀掉/非零退出都明确失败(不再假成功)。
      const detail = String(stderrTail || stdoutTail || '').trim().split(/\r?\n/).slice(-6).join(' | ')
      finish({
        started: true,
        ok: code === 0,
        exitCode: code === undefined ? null : code,
        signal: signal || null,
        ...(code === 0 ? {} : { error: '退出码 ' + code + (signal ? (' / 信号 ' + signal) : '') + (detail ? (' — ' + detail) : '') }),
      })
    })
    child.on('error', (e) => {
      finish({ started: false, ok: false, error: String((e && e.message) || e) })
    })
  })
}

/** 闸机实际端口(自动避让后可能不是 3080):从 state 读,读不到退回 3080。 */
function gatePort() {
  try { return Number(readState().fwd_port) || 3080 } catch { return 3080 }
}

function portOpen(port) {
  return new Promise((resolve) => {
    const s = net.connect({ port, host: '127.0.0.1', timeout: 1500 })
    s.on('connect', () => { s.destroy(); resolve(true) })
    s.on('error', () => resolve(false))
    s.on('timeout', () => { s.destroy(); resolve(false) })
  })
}

// 等隧道就绪:轮询 state 直到 tunnel_ok === true,或到 deadline。
// 兼容旧闸机(state 没有 tunnel_ok 字段)时给 4s 宽限(让新闸机把字段落盘,避免
// 在 start 还没写 state 的窗口里误判成旧闸机),之后按旧行为放行,绝不拦死老用户。
function waitTunnelReady(deadline) {
  return new Promise((resolve) => {
    const startedAt = Date.now()
    const tick = () => {
      const st = readState()
      const hasFlag = Object.prototype.hasOwnProperty.call(st, 'tunnel_ok')
      if (hasFlag) {
        if (st.tunnel_ok === true) { resolve(tunnelReady()); return }
      } else if (Date.now() - startedAt >= 4000) {
        // 旧闸机(升级前写入的 state):按旧行为判定
        resolve(tunnelReady())
        return
      }
      if (Date.now() >= deadline) { resolve(tunnelReady()); return }
      setTimeout(tick, 400)
    }
    tick()
  })
}

// ── 公网租约探针(2026-12-03)────────────────────────────────────────────
// 判「服务器注册表是否还指向本端口」:nginx /p/<port>/ 按端口查注册表后转发闸机。
// 实测校准:活端口=401(闸机 2FA 认证墙);frpc 已死/已下线=502;注册表外的端口=403(空体)。
// 返回 'alive' | 'broken' | 'unknown'(网络抽风时宁可复用也不乱换端口)。
async function publicLeaseProbe(port) {
  const p = Number(port) || 0
  if (!(p > 0)) return 'broken'
  let origin = 'https://remote.ymzcc.com'
  try { origin = new URL(OFFICIAL_API_BASE).origin } catch { /* 用默认官方域名 */ }
  try {
    const r = await fetch(origin + '/p/' + p + '/', {
      signal: AbortSignal.timeout(10000),
      redirect: 'manual',
      headers: { 'user-agent': 'browserctl-lease-probe' },
    })
    if (r.status === 403) {
      // 闸机自己的拒绝页有 HTML 体;注册表/池外拒绝是空体(实测校准)
      const body = await r.text()
      return body.length > 0 ? 'alive' : 'broken'
    }
    if (r.body) await r.body.cancel().catch(() => {})
    if (r.status === 200 || r.status === 401) return 'alive'
    // 限流、上游维护或网关超时不代表原端口已被回收，不因此拆掉正在工作的隧道。
    return r.status === 502 ? 'broken' : 'unknown'
  } catch {
    return 'unknown'
  }
}

// ── 原端口复用(2026-12-03,治「每次重建换端口」)──────────────────────────
// stop → start(不 claim)→ 等就绪 → 公网探针。租约还有效=端口完全不变
// (公网链接/手机收藏稳定,也没有「新旧端口不一致」的中间态);探针判定租约
// 已丢(502/403)→ 返回 null,由调用方走 claim 全新端口的既有流程。
async function tryReuseLease() {
  // 首次官方登录只有 server_token,还没有服务器分配的 frp_remote_port。
  // 此时 start 必然报「尚未分配专属端口」,旧逻辑却会白等 100s 才落到 claim-port,
  // 让用户误以为「第一次申请端口特别慢」。没有旧租约就没有复用对象,立即交给
  // buildTunnel 走首次 claim;有端口的老用户仍走原来的复用+公网探针流程。
  const sec = readSecretsForWrite()
  if (!(Number(sec.frp_remote_port) > 0) || readState().lease_lost === 1) return null
  const result = runBrowserctl(['start'])
  if (result.started === false) return null
  const deadline = Date.now() + 100000
  let fwd = false
  let tunnel = tunnelReady()
  while (Date.now() < deadline) {
    fwd = await portOpen(gatePort())
    if (fwd) {
      tunnel = tunnelReady()
      if (tunnel.ok) break
    }
    await new Promise(r => setTimeout(r, 600))
  }
  if (!fwd || !tunnel.ok) return null
  const probe = await publicLeaseProbe(tunnel.tunnel.port)
  checkClaimAccount(sec)
  const current = tunnelReady()
  if (!current.ok || current.tunnel.port !== tunnel.tunnel.port) {
    return { ok: false, started: true, forwarder: fwd, pending: true,
      error: current.error || '线路状态已改变，请刷新后重试。', tunnel: current.tunnel }
  }
  if (probe === 'broken') return null
  tunnelState.sessionTunnel = true
  return { ok: true, started: true, forwarder: true, tunnel: tunnel.tunnel, reusedLease: true }
}

// stop、网络请求期间用户可能已经退出或切换账号。旧操作不得替新账号写端口或启动。
function checkClaimAccount(expected, uid) {
  const current = readSecretsForWrite()
  if (current.server_mode !== expected.server_mode || current.server_uid !== expected.server_uid
      || current.server_token !== expected.server_token || current.frp_remote_port !== expected.frp_remote_port
      || (uid && current.server_uid && uid !== current.server_uid)) {
    throw new Error('账号或线路配置已改变，已取消本次连接，请刷新后重试。')
  }
  return current
}

// 幂等建隧道(/browserctl/api/ensure 路由与「DSH 启动自动建隧道」共用)。
// 本会话已建过隧道且闸机在跑(3080 通)→ 直接返回,绝不拆正在运行的隧道、绝不换端口。
// 否则重建:官方模式**先试原端口复用**(租约还在就不换端口)→ 失败才停旧 → **等 stop
// 真正结束** → claim 全新随机端口 → 持久化 → 启动。claim 失败会 throw,由调用方处理。
// options.stopTimeoutMs 仅测试用(缩短 stop 等待,不改变生产默认)。
async function buildTunnel(options = {}) {
  // 核心目录没找到时立刻给明确原因(发布包漏带 browserctl.py / 从仓库根之外启动),
  // 不要走到后面 spawn 才失败。
  if (!ROOT) return { ok: false, started: false, forwarder: false, error: coreNotFoundError() }
  // 审计 P1-3:stop 的窗口内绝不启动。路由 ensure 会先等 stopRunning;这里是兜底,
  // 覆盖 selfheal / DSH 启动自动建隧道等绕过路由互斥的调用方。
  if (tunnelState.stopRunning) {
    return { ok: false, started: false, forwarder: false,
             error: '隧道正在停止(/stop 进行中),已取消本次启动;请稍后重试' }
  }
  if (tunnelState.repairRunning) {
    return { ok: false, started: false, forwarder: false,
             error: '隧道正在就地修复(repair-tunnel 进行中),已取消本次启动;请稍后重试' }
  }
  const stopWaitMs = Number(options && options.stopTimeoutMs) > 0
    ? Number(options.stopTimeoutMs)
    : stopTimeoutMs()
  const sec = readSecretsForWrite()
  const official = sec.server_mode === 'official' && !!sec.server_token
  const needsClaim = official && (!(Number(sec.frp_remote_port) > 0) || readState().lease_lost === 1)
  if (!needsClaim && tunnelState.sessionTunnel) {
    const fwd = await portOpen(gatePort())
    if (fwd) {
      const ready = tunnelReady()
      // 闸机在跑但隧道掉了(例如 frpc 被安全软件杀掉):不在这里回 ok,继续走重建流程自愈
      if (ready.ok) return { ok: true, alreadyRunning: true, forwarder: true, tunnel: ready.tunnel }
    }
  }
  // 当前 frpc 还卡在 frps 的 already exists 重试窗口:旧 KCP 连接约 30s 后才释放。
  // 此时再 stop/claim/start 会杀掉正在重试的 frpc,把 33 秒窗口从头开始。
  if (!needsClaim && frpcWaitingRelease()) {
    return { ok: false, started: true, forwarder: await portOpen(gatePort()), pending: true,
             error: '隧道正在重建:旧连接正在释放(约 30 秒),请稍候;不要重复重启' }
  }
  if (official) {
    // ① 原端口复用(2026-12-03):租约还有效时绝不换端口——公网链接/手机收藏全部稳定,
    //    也消灭「重建期间端口不一致」的整段中间态(用户报:截图总拍在换端口中途)。
    //    只有公网探针判定租约真丢了(502/403)才落到 ② 的 claim 全新端口流程。
    const reused = needsClaim ? null : await tryReuseLease()
    if (reused) return reused
    checkClaimAccount(sec)
    // ② 官方模式:先停旧隧道并等它真正结束,再申请新端口。
    // 旧实现 stop 与 claim 并行,8s 超时又被静默忽略:stop 还没清杀完,插件已经写新端口
    // 并 start,旧 stop 的收尾 taskkill 可能把刚拉起的 fwd/frpc 杀掉,表现为「端口已换、
    // 隧道没起来」。串行后 stop 失败直接中止,不写 secrets/state、不发 claim、不 start。
    // 注意:绝不能在这里再并发发一个 /api/release-port —— claim-port 服务端内部已先释放
    // 旧端口再分配全新端口(原子完成,见 dsh-remote-server/src/app.js)。若 release 请求晚于
    // claim 到达服务端,会把刚 claim 到的新端口又从用户记录里删掉 → registry.json 缺该端口
    // → nginx 边缘验签失败,公网打不开;且该端口被放回端口池可能被他人占走。
    // 这正是 73e53d4 并行化后「有时能启动、有时开启隧道不成功、要重启 DSH 才好」的根因。
    const stopRes = await runBrowserctlAsync(['stop'], 12000)
    if (stopRes.timedOut || stopRes.error || stopRes.started === false) {
      throw new Error('停止旧隧道失败,已取消本次端口申请与启动:' + String(stopRes.error || '超时'))
    }
    checkClaimAccount(sec)
    const claimRes = await fetch(OFFICIAL_API_BASE + '/api/claim-port', {
      method: 'POST',
      headers: { authorization: 'Bearer ' + sec.server_token },
      signal: AbortSignal.timeout(8000),
    }).then(async r => ({ ok: r.ok, status: r.status, j: await r.json().catch(() => ({})) }))
      .catch(e => ({ ok: false, status: 0, j: { error: String((e && e.message) || e) } }))
    const j = claimRes.j || {}
    if (!claimRes.ok || !j.ok || !(Number(j.remotePort) > 0)) {
      throw new Error('无法获取端口:' + (j.error || ('HTTP ' + claimRes.status)))
    }
    // 持久化新端口与 linkSecret(此时 stop 已结束,旧 frpc 死透,新隧道才能绑新端口)
    const sec2 = checkClaimAccount(sec, j.uid)
    sec2.frp_remote_port = Number(j.remotePort)
    if (j.linkSecret) sec2.server_link_secret = j.linkSecret
    writeSecrets(sec2)
    // 服务器已确认新租约，旧的 lease_lost 不得继续挡住新线路；注册成功前仍不出码。
    writeStateFields({
      remote_port: Number(j.remotePort), lease_lost: 0,
      tunnel_ok: false, tunnel_error: '正在启动隧道，等待端口注册', tunnel_ts: Date.now() / 1000,
      ...(j.linkSecret ? { link_secret: j.linkSecret } : {}),
    })
  }
  // 新启动的等待窗口从此处起算，不能被上一次复用和停止旧进程的耗时吃掉。
  const startedAt = Date.now()
  const result = runBrowserctl(['start'])
  // 防呆(2026-11-07):上面的 stop 可能刚把 elevated_leftovers 标记写进 state(上次以管理员
  // 身份启动的提权进程普通权限杀不掉);cmd_start 会先自动弹 UAC 请求管理员权限清理再起闸机,
  // 这段时间要等用户点「是」,所以检测到残留时把「等闸机/等隧道」时限放宽,免得点慢了误报失败。
  // 必须在 start 之前读(而不是 buildTunnel 开头读)——标记是这次 stop 才写进去的。
  const hasLeftovers = (() => {
    try {
      const s = readState()
      return Array.isArray(s.elevated_leftovers) && s.elevated_leftovers.length > 0
    } catch { return false }
  })()
  const fwdDeadlineMs = hasLeftovers ? 90000 : 75000
  const tunnelDeadlineMs = hasLeftovers ? 120000 : 100000
  // 解释器/脚本压根没起来(如找不到 Python)时立刻返回,不空等 15s;
  // 并且把 ok 置 false,让前端能弹出具体原因,而不是"点了没反应"。
  if (result.started === false) {
    return { ok: false, ...result, forwarder: false }
  }
  // 轮询等待闸机就绪(正常 ~15s;有提权残留要等 UAC 时放宽到 ~45s),避免固定等待
  // 在冷启动/端口释放/锁等待/管理员清理时误报失败。
  // 2026-12-03:普通冷启动放宽到 60s——实测杀软扫描 + 首次 import 时闸机绑端口要
  // 45s,40s 会让 ensure 先回 503。⚠️ 官方模式下 ensure 失败重试的代价比普通失败
  // 大得多:每一轮 ensure 都会 stop 掉上一轮刚拉起的 fwd/frpc 并重新 claim 端口,
  // 重试 = 杀掉即将就绪的隧道从头再来。所以这里宁可等足,也不要提前判死。
  let fwd = false
  const deadline = Date.now() + fwdDeadlineMs
  while (Date.now() < deadline) {
    fwd = await portOpen(gatePort())
    if (fwd) break
    await new Promise(r => setTimeout(r, 400))
  }
  if (!fwd) {
    // 时限到还没起来 = 真的失败了(最常见:Defender 拦 frpc.exe → WinError 5),
    // 以前这里照样回 ok:true,面板就永远停在"隧道正在建立",用户完全无从排查。
    const tail = startLogTail(25)
    return {
      ok: false,
      started: true,
      forwarder: false,
      error: '本机闸机(127.0.0.1:' + gatePort() + ')启动失败。\n'
        + '最常见原因:Windows Defender / 安全软件把 frpc.exe 判为 PUA 拒绝执行(WinError 5 拒绝访问)。\n'
        + '处理:在 kit 目录双击 fix-antivirus.bat(推荐;或右键 fix-antivirus.ps1 →「使用 PowerShell 运行」),详见 INSTALL.md「常见问题」第 1 条。\n'
        + '详见 browserctl_start.log 与 browserctl_fwd.log。'
        + (tail ? '\n\n— 启动日志尾部 —\n' + tail : ''),
      logTail: tail,
    }
  }
  // 3080 通了只说明闸机(fwd)在跑,不代表 frp 隧道已连通:
  // browserctl.py start 现在会自己等最多 15s 到 frpc 日志出现 `start proxy success`,
  // 但插件是 detached 启动拿不到 stdout,所以必须回读 state 再判一次 tunnel_ok。
  // 冷启动时 start 内部可能已消耗 ~15s,这里给到总共约 26s(15s fwd + 余量);有提权残留放宽到 60s。
  const tunnel = await waitTunnelReady(startedAt + tunnelDeadlineMs)
  if (!tunnel.ok) {
    const tail = startLogTail(20)
    return {
      ok: false,
      started: true,
      forwarder: true,
      tunnel: tunnel.tunnel,
      error: 'frp 隧道未连通(公网入口暂时打不开,二维码已隐藏)。\n'
        + (tunnel.error || '隧道尚未建立(frpc 未连接)') + '\n'
        + '处理:确认本机能访问 frps(端口/UDP 未被安全软件拦截),然后重新点「开始控制」;'
        + '仍失败请查看 kit 目录下 browserctl_frpc.log 与 browserctl_start.log。'
        + (tail ? '\n\n— 启动日志尾部 —\n' + tail : ''),
      logTail: tail,
    }
  }
  tunnelState.sessionTunnel = true
  return { ok: true, ...result, forwarder: true, tunnel: tunnel.tunnel }
}

export { decodeLogLine, decodeLogBuffer, tunnelReady, tunnelGuard, startLogFd, startLogTail, gatePort, portOpen, waitTunnelReady, tryReuseLease, buildTunnel, runBrowserctl, runBrowserctlAsync, stopTimeoutMs, describeRunFailure, __setTunnelRuntimeForTest, __resetTunnelRuntimeForTest }
