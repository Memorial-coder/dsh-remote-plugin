/**
 * host/routes/lifecycle.js — 生命周期路由(批次②b 自 src/index.js apply() 的 if 链
 * 逐字节纯搬运):ensure / status / stop / elevate / qr / link。
 * handler 签名 (req, res, url):url 由主 handler 解析后传入(原 if 链共享同一 url)。
 */
import { OFFICIAL_API_BASE, adminHeaders, LOCAL_ONLY_DENY, VERSION } from '../const.js'
import { tunnelState } from '../tunnel-state.js'
import { readSecrets, readState } from '../state-io.js'
import { buildTunnel, describeRunFailure, gatePort, portOpen, runBrowserctl, runBrowserctlAsync, stopTimeoutMs, tunnelGuard, tunnelReady } from '../tunnel.js'
import { runElevated, runAntivirusFix } from '../elevate.js'
import { isLocalCall, qrSvg, sendJson } from '../auth.js'
import { effectivePanelUrl, secretLink, toUidUrl } from '../gate-readers.js'
import { dshBindingInfo } from '../dsh-identity.js'
import { hotReloadStatus } from '../hotreload.js'

// 重启检测(2026-12-20):进程启动时间只算一次;DSH 主进程重启后 host 子进程
// 的 pid / startedAt 都会变,客户端据此识破「关窗口到托盘」的假重启。
const HOST_STARTED_AT = Math.round(Date.now() - process.uptime() * 1000)

// ---- 生命周期互斥(2026-12-20 审计 P1-3) -----------------------------------
const DEFAULT_STOP_JOIN_TIMEOUT_MS = 180 * 1000

function stopJoinTimeoutMs() {
  const n = Number(process.env.BC_STOP_JOIN_TIMEOUT_MS)
  return Number.isFinite(n) && n > 0 ? Math.floor(n) : DEFAULT_STOP_JOIN_TIMEOUT_MS
}

function waitForBusy(promise) {
  if (!promise) return Promise.resolve(true)
  return new Promise((resolve) => {
    let settled = false
    const timer = setTimeout(() => {
      if (settled) return
      settled = true
      resolve(false)
    }, stopJoinTimeoutMs())
    Promise.resolve(promise).then(
      () => { if (!settled) { settled = true; clearTimeout(timer); resolve(true) } },
      () => { if (!settled) { settled = true; clearTimeout(timer); resolve(true) } },
    )
  })
}

async function waitForStopIdle() {
  for (let i = 0; i < 4; i++) {
    const gate = tunnelState.stopRunning
    if (!gate) return true
    if (!(await waitForBusy(gate))) return false
    if (tunnelState.stopRunning === gate) return true
  }
  return false
}

async function waitForStartIdle() {
  for (let i = 0; i < 4; i++) {
    const gate = tunnelState.ensureRunning || tunnelState.repairRunning
    if (!gate) return true
    if (!(await waitForBusy(gate))) return false
    if (tunnelState.ensureRunning === gate || tunnelState.repairRunning === gate) return true
  }
  return false
}

const ensure = async (req, res, url) => {
          // 幂等启动(逻辑见 buildTunnel):本会话隧道在跑 → 直接返回,不拆隧道不换端口;
          // 只有隧道没在跑 / DSH 刚启动首次 ensure 才重建。关插件面板绝不会重启隧道。
          if (tunnelState.stopRunning) {
            const idle = await waitForStopIdle()
            if (!idle) {
              sendJson(res, 409, { ok: false, pending: false,
                                   error: '隧道正在停止,请稍后重试',
                                   link: secretLink(), tunnel: tunnelReady().tunnel })
              return
            }
          }
          if (tunnelState.repairRunning || tunnelState.ensureRunning) {
            sendJson(res, 200, { ok: true, pending: true, forwarder: await portOpen(gatePort()),
                                 link: secretLink(), tunnel: tunnelReady().tunnel })
            return
          }
          tunnelState.lastEnsureError = ''
          const inFlight = (async () => {
            try {
              const r = await buildTunnel()
              // 起不来(找不到 Python / 脚本缺失 / 闸机 15s 没就绪 / frp 隧道未连通)时用 503,
              // 前端才会走错误分支把原因显示出来。tunnel 一并回给前端(未就绪时含 tunnel_error 原文)。
              const code = r && r.ok === false ? 503 : 200
              tunnelState.lastEnsureError = r && r.ok === false ? String(r.error || '') : ''
              sendJson(res, code, { ...r, link: secretLink(), tunnel: (r && r.tunnel) || tunnelReady().tunnel })
            } catch (e) {
              console.error('[browserctl] ensure 异常:', e)
              tunnelState.lastEnsureError = '启动失败:' + String((e && e.message) || e)
              sendJson(res, 503, { ok: false, error: tunnelState.lastEnsureError, tunnel: tunnelReady().tunnel })
            } finally {
              tunnelState.ensureRunning = null
            }
          })()
          tunnelState.ensureRunning = inFlight
          return
}

const status = async (req, res, url) => {
          const fwd = await portOpen(gatePort())
          // 闸机没起来时把上次 ensure 的失败原因一并给出,前端才能显示真正的原因
          // tunnel:二维码可用性(frpc 是否连通),前端据此决定是否显示"隧道未建立"而不是空二维码
          const ready = tunnelReady()
          // 多 DSH 感知(2026-12-19):本插件闸机绑定的是哪个 app(诊断/工单排查用,
          // 不含凭据,只有端口与 origin 形态)。
          const dsh = dshBindingInfo()
          sendJson(res, 200, { forwarder: fwd, link: secretLink(),
                               startError: fwd && ready.ok ? '' : tunnelState.lastEnsureError,
                               dsh: { pinned: !!dsh.pinned, port: dsh.port, origin: dsh.origin },
                               // 重启门(kb/34.7):host 半自报内存版本,client 侧比对判错配
                               // 2026-12-20:pid/startedAt 用于识破假重启;features 让新
                               // client 知道这个 host 是否具备热重载/重启 DSH 能力;
                               // hotReload 是最近一次热重载的结果(轮询用)。
                               host: {
                                 version: VERSION,
                                 pid: process.pid,
                                 startedAt: HOST_STARTED_AT,
                                 features: { hotReload: true, dshRestart: true },
                                 hotReload: hotReloadStatus(),
                               },
                               tunnel: {
                                 ok: ready.ok,
                                 error: ready.ok ? '' : String(ready.error || ''),
                                 port: ready.tunnel.port,
                                 // pending = 闸机正在自愈(启动中/重拉中):前端据此自动重试
                                 // 二维码,用户不必再点一次「开始控制」(2026-11-07 用户反馈)
                                 pending: !ready.ok && !!ready.tunnel.pending,
                               } })
          return
}

const stop = async (req, res, url) => {
          // P1-3:同一时刻只允许一个 stop;重复请求直接拒绝,避免两次 release 交错。
          if (tunnelState.stopRunning) {
            sendJson(res, 409, { ok: false, pending: true, error: '隧道正在停止,请稍后重试' })
            return
          }
          let settle = null
          const gate = new Promise((resolve) => { settle = resolve })
          // 闸门先同步落位,再 await:ensure/repair 看到 stopRunning 才会等待,
          // 不存在「检查完还没置位」的竞态窗口。
          tunnelState.stopRunning = gate
          try {
            // 与 ensure/repair 互斥:等启动类操作结束再停止。它们若一直不结束就明确
            // 拒绝——绝不能在对方 claim 之后并发 release,那会删掉刚领到的新端口。
            if (tunnelState.ensureRunning || tunnelState.repairRunning) {
              const idle = await waitForStartIdle()
              if (!idle) {
                sendJson(res, 409, { ok: false, pending: true,
                                     error: '隧道正在启动/修复,未能停止;请等启动完成后再试' })
                return
              }
            }
            // ① 先等本机停止真正完成:runBrowserctlAsync 等到 browserctl.py stop 退出
            //    (cmd_stop 内部已清杀 fwd/frpc/watchdog 并落 state)。超时/非零退出都
            //    明确 5xx,绝不继续 release(本机可能还在跑,release 会制造 502)。
            const stopRes = await runBrowserctlAsync(['stop'], stopTimeoutMs())
            if (stopRes.timedOut || stopRes.error || stopRes.started === false || stopRes.ok === false) {
              const timedOut = !!stopRes.timedOut
              sendJson(res, timedOut ? 504 : 500, {
                ok: false,
                started: false,
                stopped: false,
                timedOut,
                error: describeRunFailure(stopRes),
              })
              return
            }
            tunnelState.sessionTunnel = false
            // ② 本机确认停完,才释放服务端端口;release 失败必须明确 5xx,不报假成功。
            let sec = {}
            try { sec = readSecrets() } catch { sec = {} }
            const official = sec.server_mode === 'official' && !!sec.server_token
            let released = false
            if (official) {
              let detail = ''
              try {
                const r = await fetch(OFFICIAL_API_BASE + '/api/release-port', {
                  method: 'POST',
                  headers: { authorization: 'Bearer ' + sec.server_token },
                  signal: AbortSignal.timeout(5000),
                })
                let j = {}
                try { j = await r.json() } catch { j = {} }
                if (!r.ok) {
                  detail = 'HTTP ' + r.status + (j && j.error ? (': ' + j.error) : '')
                } else if (!j || j.ok !== true) {
                  detail = '响应未确认成功' + (j && j.error ? (': ' + j.error) : '')
                } else {
                  released = true
                }
              } catch (e) {
                detail = String((e && e.message) || e)
              }
              if (!released) {
                sendJson(res, 502, {
                  ok: false,
                  started: true,
                  stopped: true,
                  released: false,
                  error: '本机隧道已停止,但释放服务端端口失败:' + detail
                    + '(端口租约可能仍被占用,下次建立时会由 claim 覆盖)',
                })
                return
              }
            }
            sendJson(res, 200, { ok: true, started: true, stopped: true, released })
          } finally {
            if (tunnelState.stopRunning === gate) tunnelState.stopRunning = null
            if (settle) settle()
          }
}

const elevate = async (req, res, url) => {
          // M4(2026-12-10 测试报告):UAC 对话框只能在物理本机确认,远程触发等于
          // 对宿主弹 UAC(可被反复触发成轰炸)——仅限本机调用。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 提权启动/停止:只有「点按钮」才会走到这里(前端在启动失败后给出按钮),
          // 不会自动弹 UAC。start 时按普通启动同一套门禁(官方模式要先登录),
          // 否则用户绕过登录直接提权起隧道,公网入口拿不到端口。
          const action = (url.searchParams.get('action') || 'start').toLowerCase()
          if (action !== 'start' && action !== 'stop') {
            sendJson(res, 400, { ok: false, error: 'action 只能是 start 或 stop' })
            return
          }
          const r = await runElevated(action)
          // 提权进程是分离的:这里只回「UAC 结果」,是否真的起来由前端轮询 /status 判断。
          sendJson(res, r.ok ? 200 : (r.canceled ? 409 : 500), {
            ...r,
            action,
            forwarder: await portOpen(gatePort()),
            tunnel: tunnelReady().tunnel,
          })
          return
}

const qr = async (req, res, url) => {
          // 引导链接(默认 24h 过期,gate 侧 HMAC 校验);不再下发永久静态密钥。
          // 门禁:frp 隧道未连通时直接 503,绝不把扫了会 502 的二维码发给用户。
          if (!(await tunnelGuard(res))) return
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/link?ttl=86400', {
              method: 'GET',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            if (!j.ok) {
              sendJson(res, 503, { error: j.error || '闸机未就绪' })
              return
            }
            const uidUrl = toUidUrl(j.url)
            const svg = await qrSvg(uidUrl)
            sendJson(res, 200, { url: uidUrl, svg, ttl: j.ttl, exp: j.exp, panel: effectivePanelUrl() })
          } catch (e) {
            sendJson(res, 503, { error: '无法连接浏览器控制闸机:' + String((e && e.message) || e) + ' (先点"开始控制"启动隧道)' })
          }
          return
}

const link = async (req, res, url) => {
          // iOS / 无 App 设备引导链接:按需 ttl(闸机侧 clamp 到 [60s, 7d])。
          // 同一闸机端点,额外附带二维码 SVG,让手机相机直接扫(比复制链接方便)。
          if (!(await tunnelGuard(res))) return
          let ttl = 86400
          const rawTtl = parseInt(url.searchParams.get('ttl') || '', 10)
          if (!Number.isNaN(rawTtl)) ttl = Math.max(60, Math.min(604800, rawTtl))
          let uses = 1
          const rawUses = parseInt(url.searchParams.get('uses') || '', 10)
          if (!Number.isNaN(rawUses)) uses = Math.max(0, Math.min(99, rawUses))
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/link?ttl=' + ttl + '&uses=' + uses, {
              method: 'GET',
              headers: adminHeaders(),
              signal: AbortSignal.timeout(4000),
            })
            const j = await r.json()
            if (!j.ok) {
              sendJson(res, 503, { error: j.error || '闸机未就绪' })
              return
            }
            let svg = ''
            const uidUrl = toUidUrl(j.url)
            try { svg = await qrSvg(uidUrl) } catch (e) { svg = '' }
            sendJson(res, 200, { url: uidUrl, svg, ttl: j.ttl, exp: j.exp, uses: j.uses, panel: effectivePanelUrl() })
          } catch (e) {
            sendJson(res, 503, { error: '无法连接浏览器控制闸机:' + String((e && e.message) || e) + ' (先点"开始控制"启动隧道)' })
          }
          return
}

const fixAv = async (req, res, url) => {
          // M4(2026-12-10 测试报告):与 elevate 同理,弹 UAC 的操作仅限本机。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 「修复杀软拦截」:以管理员身份跑 kit 里的 fix-antivirus.ps1(解除 MOTW、
          // 给本目录加 Defender/管家排除项、验证 frpc.exe 能跑)。UAC 由 Windows 弹,
          // 用户点「是」后脚本在隐藏窗口执行,输出落 browserctl_antivirus.log 尾部回给面板。
          // 取消(409)/超时(500)都明确返回,绝不假装成功。
          const r = await runAntivirusFix()
          sendJson(res, r.ok ? 200 : (r.canceled ? 409 : 500), r)
          return
}

const repairTunnel = async (req, res, url) => {
          // 就地修隧道(2026-12-03 用户反馈「报错按钮太乱」+ 端口反复跳):
          // 不 stop、不 claim 新端口,直接 `browserctl.py start`。cmd_start 幂等——
          // fwd 活着就复用;frpc 注册端口与 secrets.frp_remote_port 不一致时由
          // ensure_tunnel 杀掉重拉(端口不变);看门狗缺了就补。
          // 覆盖「隧道端口不一致 / frpc 进程退出」的绝大多数场景(~10-60s,公网端口
          // 不变,手机收藏的链接继续有效);只有服务端租约真丢了(token 失效/端口被
          // 收回)才需要客户端退回完整 stop+claim 重建。
          // 老版本 host 没有这条路由 → 客户端 fetch 404 后自动走完整重建,向后兼容。
          // P1-3:repair 也是 start,必须与 stop/ensure 共用互斥 —— stop 窗口内先等
          // 它结束;已有 ensure/repair 在跑则直接拒绝(重复 start 会互相踩进程)。
          if (tunnelState.stopRunning) {
            const idle = await waitForStopIdle()
            if (!idle) {
              sendJson(res, 409, { ok: false, pending: true, error: '隧道正在停止,请稍后重试',
                                   tunnel: tunnelReady().tunnel })
              return
            }
          }
          if (tunnelState.ensureRunning || tunnelState.repairRunning) {
            sendJson(res, 409, { ok: false, pending: true, error: '隧道正在启动/修复中,请稍后重试',
                                 tunnel: tunnelReady().tunnel })
            return
          }
          // 没有可复用的旧租约时，直接走已有互斥的 ensure，不先白等一轮就地修复。
          const sec = readSecrets()
          if (sec.server_mode === 'official' && sec.server_token
              && (!(Number(sec.frp_remote_port) > 0) || readState().lease_lost === 1)) {
            return ensure(req, res, url)
          }
          let settle = null
          const gate = new Promise((resolve) => { settle = resolve })
          tunnelState.repairRunning = gate
          try {
            const result = runBrowserctl(['start'])
            if (result.started === false) {
              sendJson(res, 503, { ok: false, error: result.error || '无法启动 browserctl.py', tunnel: tunnelReady().tunnel })
              return
            }
            // start 是分离进程:在这里轮询到「闸机端口通 + 隧道就绪」为止(单循环 100s 上限,
            // 覆盖冷启动 45s+frpc 注册;不判死中间态——cmd_start 自己会走完)。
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
            const ok = !!(fwd && tunnel.ok)
            sendJson(res, ok ? 200 : 503, {
              ok,
              forwarder: fwd,
              error: ok ? '' : (tunnel.error || (fwd ? 'frp 隧道未就绪' : '本机闸机未就绪')),
              tunnel: tunnel.tunnel,
            })
            return
          } finally {
            if (tunnelState.repairRunning === gate) tunnelState.repairRunning = null
            if (settle) settle()
          }
}

export const ROUTES = {
  '/browserctl/api/ensure': ensure,
  '/browserctl/api/status': status,
  '/browserctl/api/stop': stop,
  '/browserctl/api/elevate': elevate,
  '/browserctl/api/fix-av': fixAv,
  '/browserctl/api/repair-tunnel': repairTunnel,
  '/browserctl/api/qr': qr,
  '/browserctl/api/link': link,
}
