/**
 * dsh-plugin-browserctl — host half(批次②b 路由表化后:装配 + 路由分发 + gate 反代 + win_push)。
 * /browserctl/api/* 的 34 条路由 handler 本体在 src/host/routes/*(纯搬运);
 * 主 handler 判定顺序与拆分前逐字节等价(审计成果 C-02/C-03、H-04):
 *   解析 URL → apiAuthorized 401 → 尾斜杠归一 → CSRF_PROTECTED 命中则 csrfBlocked 403
 *   → 查表分发 → 兜底 404。
 */
import { spawn } from 'node:child_process'
import { existsSync } from 'node:fs'
import path from 'node:path'

// ---- 批次②a/②b 模块化:实现见 src/host/*,本文件只做装配与安全判定 ----
import {
  CORE_DIR,
  CSRF_PROTECTED,
  GATE_PFX,
  GATE_WRITE_PATHS,
  OFFICIAL_API_BASE,
  SCRIPT_PATH,
  STATE_PATH,
  VERSION,
  adminHeaders,
} from './host/const.js'
import { versionsPayload } from './host/hostver.js'
import { tunnelState } from './host/tunnel-state.js'
import { pidAlive, readSecrets, readState, writeStateFields } from './host/state-io.js'
import { buildTunnel, gatePort } from './host/tunnel.js'
import { resolvePython } from './host/elevate.js'
import { apiAuthorized, csrfBlocked, sendJson } from './host/auth.js'
import { ROUTES } from './host/routes/index.js'
import { rememberWebServer } from './host/dsh-identity.js'
import { startTunnelSelfHeal } from './host/selfheal.js'
import { rememberHostContext } from './host/hotreload.js'
import { installWaitingPush } from './host/waiting-push.js'

export const inject = ['webServer']

export function apply(ctx, config = {}) {
  // 2026-12-20(A2):DSH 真正重启时保留隧道。旧实例的 exit guard 会等 30s,
  // 新实例 apply 立刻写 dsh_host_pid;guard 看到新 pid 就不执行 browserctl.py stop,
  // frpc/fwd 原地存活,新实例只重启 fwd 让它重新探测新的 DSH 端口——不再等 frps
  // 释放旧 KCP(约 33s)。热重载时 pid 不变,不会触发 gate-restart。
  let prevHostPid = 0
  let prevFwdPid = 0
  try {
    const prev = readState()
    prevHostPid = Number(prev.dsh_host_pid) || 0
    prevFwdPid = Number(prev.fwd_pid) || 0
  } catch {}
  try { writeStateFields({ dsh_host_pid: process.pid }) } catch {}
  if (prevHostPid && prevHostPid !== process.pid && prevFwdPid && pidAlive(prevFwdPid)) {
    setTimeout(() => {
      try {
        fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/gate-restart', {
          method: 'POST', headers: adminHeaders(), signal: AbortSignal.timeout(4000),
        }).catch(() => {})
      } catch {}
    }, 1500)
  }
  // 多 DSH 感知(2026-12-19):记住 webServer 并把「本 app 身份」(BC_DSH_PORT /
  // BC_DSH_ORIGIN / BC_DSH_CRED / BC_DSH_HOST_PID)种进 process.env——所有
  // browserctl.py spawn 路径统一继承,闸机据此只服务本 app,绝不回退全局扫描
  // 把手机带到别的 DSH(见 host/dsh-identity.js 与 browserctl.py probe 分块)。
  rememberWebServer(ctx.webServer)
  // 「立即热重载」(2026-12-19)用 ctx 调 hmr 服务;热重载重组后新实例会重新绑定
  rememberHostContext(ctx)
  // 照抄官方 open-in-app 插件的注册方式:直接 ctx.webServer.register(ctx.effect 包裹)。
  // 之前用 ctx.inject(['webServer'], ...) 的回调从未被调用,路由一直没注册上。
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/browserctl/api',  // 内核 prefix 匹配自动补 '/',带尾斜杠会变成双斜杠永不匹配
    handler: async (req, res) => {
        const url = new URL(req.url || '/', 'http://dsh.invalid')
        // C-02/C-03:未授权请求一律 401,不返回 TOTP 密钥/设备/黑名单等敏感数据。
        if (!apiAuthorized(req)) {
          sendJson(res, 401, { ok: false, error: '未授权:请通过面板访问(缺少有效会话)' })
          return
        }
        const route = url.pathname.replace(/\/+$/, '') || url.pathname  // 归一化尾斜杠
        // CSRF:状态变更路由拒绝跨站来源(无 Origin/Sec-Fetch 的本机工具/老内核放行)
        if (CSRF_PROTECTED.has(route) && csrfBlocked(req)) {
          sendJson(res, 403, { ok: false, error: '跨站请求被拒绝:状态变更仅接受同源调用' })
          return
        }
        // ②b 路由表分发(《大文件拆分计划》§3):34 条路由 handler 本体在 src/host/routes/*,
        // 逐字节纯搬运;此处判定顺序与拆分前的 if 链逐字节等价(审计成果 C-02/C-03、H-04):
        // 解析 URL → apiAuthorized 401 → 尾斜杠归一 → CSRF_PROTECTED 命中则 csrfBlocked 403
        // → 查表分发 → 兜底 404。
        // 注:拆分前 /update-apply 成功路径无 return,会落到链尾 404(sendJson 二次写头抛
        // ERR_HTTP_HEADERS_SENT,此时 200 响应已发出、仅剩日志噪音);查表语义下命中即终止,
        // 该噪音不再产生,响应字节不变。
        const routeHandler = ROUTES[route]
        if (routeHandler) {
          await routeHandler(req, res, url)
          return
        }
        sendJson(res, 404, { error: 'unknown route' })
      },
  }), 'dshremote: routes')
  // 本地 GUI(127.0.0.1 DSH)也把 /browserctl-gate/* 代理到本机闸机 3080,
  // 这样"踢下线/全部踢下线/黑名单/verify"等闸机端点在本机同样可用,无需走公网。
  ctx.effect(() => ctx.webServer.register({
    kind: 'prefix',
    path: '/browserctl-gate',
    handler: async (req, res) => {
      const url = new URL(req.url || '/', 'http://dsh.invalid')
      // CSRF:反代里的写端点拒绝跨站来源(POST/DELETE 全拦 + GET 型写操作;读端点放行)。
      // 本机 GUI 同源请求 Origin==Host 放行;远程面板带转发头在 csrfBlocked 里放行;
      // host 内部 upstream fetch 无 Origin/Sec-Fetch,不受影响。
      const gPath = url.pathname.slice(GATE_PFX.length)
      const gMethod = String(req.method || 'GET').toUpperCase()
      const gWrite = (gMethod !== 'GET' && gMethod !== 'HEAD') ||
        GATE_WRITE_PATHS.some(w => gPath === w || gPath.startsWith(w + '/'))
      if (gWrite && csrfBlocked(req)) {
        sendJson(res, 403, { ok: false, error: '跨站请求被拒绝:状态变更仅接受同源调用' })
        return
      }
      // H-04:插件反代会把请求伪装成 loopback 打到闸机。未授权请求先在这里拦掉,
      // 否则公网无 Cookie 的陌生请求也能借反代创建配对码/引导链接。
      if (!apiAuthorized(req)) {
        sendJson(res, 401, { ok: false, error: '未授权:请通过面板访问(缺少有效会话)' })
        return
      }
      const chunks = []
      let bodyTotal = 0
      let bodyTooLarge = false
      try {
        // 2026-12-04:反代 body 加 2MB 上限(与 readRawBody 同口径),防内存膨胀
        for await (const c of req) {
          bodyTotal += c.length
          if (bodyTotal > 2 * 1024 * 1024) { bodyTooLarge = true; break }
          chunks.push(c)
        }
      } catch {}
      if (bodyTooLarge) {
        sendJson(res, 413, { ok: false, error: '请求体超过 2MB 上限' })
        return
      }
      const body = Buffer.concat(chunks)
      // 只给「真正本机」的请求带管理令牌:经 nginx / 闸机转发进来的请求必然带
      // X-Real-IP 或 X-Forwarded-For。否则远程设备即使持有有效 bc-gate Cookie,
      // 也能借这个反代拿到管理员特权(生成不限次数的引导链接)。
      const isLocalCall = !req.headers['x-real-ip'] && !req.headers['x-forwarded-for']
      let upstream
      try {
        upstream = await fetch('http://127.0.0.1:' + gatePort() + '' + url.pathname + url.search, {
          method: req.method || 'GET',
          headers: {
            'content-type': req.headers['content-type'] || 'application/json',
            cookie: req.headers['cookie'] || '',
            ...(isLocalCall ? adminHeaders() : {}),
          },
          body: body.length ? body : undefined,
          signal: AbortSignal.timeout(10000),
        })
      } catch (e) {
        sendJson(res, 502, { ok: false, error: '闸机不可达(未启动?)' })
        return
      }
      const text = await upstream.text()
      const headers = { 'cache-control': 'no-store' }
      const ct = upstream.headers.get('content-type')
      if (ct) headers['content-type'] = ct
      const setCookies = upstream.headers.getSetCookie ? upstream.headers.getSetCookie() : []
      // 2026-12-04 修复:多枚 Set-Cookie 必须以数组一次设齐。setHeader 对同名头是覆盖
      // 不是追加,循环赋值只留最后一枚——闸机 /verify、/pair/claim、cookie 滑动续期
      // 会一次回多枚票,丢票即「接口 200 但后续 403」(kb/06 #54 同族)。
      if (setCookies.length) headers['set-cookie'] = setCookies
      res.writeHead(upstream.status, headers)
      res.end(text)
    },
  }), 'dshremote: gate proxy')
  // 版本采集与上报(2026-12-14,工单诊断「版本信息」三件套):DSH 启动 + 每 6h,把
  // {plugin, edition, hostApp, hostAppVersion, dsh} 上报两处:
  //   ① 本机闸机 POST /<GATE_PFX>/versions(管理令牌)——闸机写 state.client_versions,
  //     面板根页注入 <meta name=bc-versions>,App 诊断桥/网页端从此可读宿主版本;
  //   ② 官方模式已登录时 POST 官网 /api/client/versions(Bearer server_token)——
  //     服务端按用户记录,管理后台版本统计 + 工单诊断包 server.versions 的数据源。
  // 失败一律静默(遥测绝不影响主功能);探测本身在 hostver.js 里 try/catch 全兜。
  ctx.effect(() => {
    let timer = null
    let interval = null
    let stopped = false
    const push = async () => {
      if (stopped) return
      try {
        const body = JSON.stringify(versionsPayload(VERSION))
        try {
          await fetch('http://127.0.0.1:' + gatePort() + GATE_PFX + '/versions', {
            method: 'POST',
            headers: { 'content-type': 'application/json', ...adminHeaders() },
            body,
            signal: AbortSignal.timeout(5000),
          })
        } catch { /* 闸机没跑/被占用:下个周期再试 */ }
        try {
          const sec = readSecrets()
          if (sec.server_mode === 'official' && sec.server_token) {
            await fetch(OFFICIAL_API_BASE + '/api/client/versions', {
              method: 'POST',
              headers: { 'content-type': 'application/json', authorization: 'Bearer ' + sec.server_token },
              body,
              signal: AbortSignal.timeout(8000),
            })
          }
        } catch { /* 官网不可达:静默 */ }
      } catch { /* versionsPayload 不应抛,双保险 */ }
    }
    try {
      timer = setTimeout(() => {
        void push()
        interval = setInterval(push, 6 * 3600 * 1000)
        if (interval && interval.unref) interval.unref()
      }, 8000)
      if (timer.unref) timer.unref()
    } catch { /* ignore */ }
    return () => {
      stopped = true
      if (timer) clearTimeout(timer)
      if (interval) clearInterval(interval)
    }
  }, 'dshremote: client versions telemetry')
  // 隧道后台自愈(2026-12-19):心跳 401/403 连败(服务端回收端口/密钥失效)→ 自动
  // stop→claim 新端口→start;DSH 重启后自动恢复「上次在跑」的隧道。幂等 + 冷却 +
  // 与 ensure 路由共用并发互斥,绝不重复建隧道、绝不违背用户的停止意愿。
  ctx.effect(() => startTunnelSelfHeal(), 'dshremote: tunnel self-heal')
  // Windows 推送驻留:插件加载时拉起 win_push.py(长轮询本机闸机 push-poll,
  // 把安全事件/测试推送弹成 Windows 通知中心通知)。闸机没跑时它自己退避轮询,
  // 无需额外管理;随 DSH 进程退出而结束(detached:false,不脱离作业对象)。
  // 单实例由 win_push.py 内部锁文件守卫,重复 spawn 无害。
  if (process.platform === 'win32') {
    ctx.effect(() => {
      const script = path.join(CORE_DIR, 'win_push.py')
      if (!existsSync(script)) return undefined
      const py = resolvePython()
      if (py.missing) {
        ctx.logger.warn('dshremote: 未找到 Python,跳过 Windows 推送驻留(隧道功能不受影响)')
        return undefined
      }
      try {
        const child = spawn(py.cmd, [...py.pre, script], {
          cwd: CORE_DIR,
          env: { ...process.env, BC_FWD_PORT: String(gatePort()) },
          stdio: 'ignore',
          windowsHide: true, // 防 CMD 窗口弹出(win_push 是控制台程序,不隐藏会闪黑框)
        })
        child.on('error', () => {}) // python 不存在等,静默(推送驻留属尽力而为)
        return () => { try { child.kill() } catch {} }
      } catch {
        return undefined
      }
    }, 'dshremote: win push')
  }
  // DSH 启动自动建隧道:启动 DeepSeek 后约 4s 在后台拉起隧道,不用每次手动点「开始控制」。
  // 触发条件:官方模式已登录,或本机之前有端口历史(自建服务器/曾建过隧道)。
  // 不阻塞 DSH 启动;失败静默(用户仍可手动点「开始控制」重试)。走 buildTunnel 幂等逻辑,
  // 每个 DSH 会话首次建隧道必然 claim 全新随机端口;与「关闭整个 DSH 才释放」闭环。
  // DSH Web 可能还没就绪(detect_port 会 SystemExit)→ 最多重试 10 次、间隔 5s(约 50s),
  // 覆盖 DSH 冷启动窗口;每次失败都打日志,便于排查为什么重启后不自启。
  ctx.effect(() => {
    let timer = null
    try {
      const sec = readSecrets()
      const st = readState()
      // 触发条件:官方模式已登录,或本机之前有端口历史(自建服务器/曾建过隧道)。
      const ready = (sec.server_mode === 'official' && sec.server_token) || Number(sec.frp_remote_port) > 0 || Number(st.remote_port) > 0
      if (!ready) return undefined
      timer = setTimeout(() => {
        if (tunnelState.ensureRunning) return
        tunnelState.ensureRunning = (async () => {
          try {
            for (let attempt = 1; attempt <= 10; attempt++) {
              try {
                const r = await buildTunnel()
                if (r && r.forwarder) {
                  ctx.logger.info('dshremote: 自动建隧道成功(第 %d 次尝试,forwarder=%s)', attempt, r.forwarder)
                  return r
                }
                ctx.logger.warn('dshremote: 自动建隧道 forwarder 未就绪(第 %d 次尝试)', attempt)
              } catch (e) {
                ctx.logger.warn('dshremote: 自动建隧道失败(第 %d 次尝试):%s', attempt, String((e && e.message) || e))
              }
              if (attempt < 10) await new Promise(res => setTimeout(res, 5000))
            }
          } catch (e) {
            ctx.logger.error('dshremote: 启动自动建隧道异常:', e)
          } finally {
            tunnelState.ensureRunning = null
          }
        })()
      }, 4000)
    } catch (e) { /* ignore */ }
    return () => { if (timer) clearTimeout(timer) }
  }, 'dshremote: auto-start tunnel on DSH launch')
  // DSH 退出释放钩子(2026-12-03 根因重写,勿回退成「直接 stop」):
  // ⚠️ 背景:按一次 GUI 刷新按钮,unlag 会**重载文件有变化的插件**——旧实例 dispose、
  // 新实例注册,本 cleanup 恰在此时执行。旧实现把它当成「DSH 正在退出」,直接
  // release-port + browserctl.py stop → **每刷新一次,健康隧道就被杀一次**。
  // 2026-12-03 全天实测:12 次 frpc 注册、10 个不同端口,每次死亡都与一次
  // 「manual reload → host half ready」一一对应(unlag-reload.log / desktop-next.log),
  // 用户看到的就是「修好了,一刷新/一重开又坏了」。
  // 现在:cleanup 只安排一个分离的 12s 延迟检查——届时 host 进程还活着 = 只是插件
  // 热重载,什么都不做;进程已死 = DSH 真在退出,才跑 browserctl.py stop。
  // 判别不了(tasklist 失败等)→ 宁可漏停,绝不误杀(服务端空闲回收 3min 兜底;
  // 端口租约由下一次 claim 先 release 旧端口,不会泄漏给别人)。
  ctx.effect(() => {
    return () => {
      try {
        const py = resolvePython()
        if (py.missing) return
        const guard = [
          'import json, os, subprocess, sys, time',
          'pid = ' + Number(process.pid),
          'state_path = ' + JSON.stringify(String(STATE_PATH)),
          'time.sleep(30)',
          'alive = False',
          'try:',
          '    if os.name == "nt":',
          '        out = subprocess.run(["tasklist", "/FI", "PID eq %d" % pid], capture_output=True, text=True, timeout=20).stdout',
          '        alive = (str(pid) in (out or ""))',
          '    else:',
          '        os.kill(pid, 0)',
          '        alive = True',
          'except Exception:',
          '    alive = True   # 判别不了 → 宁可漏停,绝不误杀',
          'try:',
          '    with open(state_path, encoding="utf-8") as f:',
          '        st = json.load(f)',
          '    if int(st.get("dsh_host_pid") or 0) not in (0, pid):',
          '        sys.exit(0)   # 新 DSH 实例已接管,保留隧道/frpc',
          'except Exception:',
          '    pass',
          'if alive:',
          '    sys.exit(0)',
          'subprocess.Popen([sys.executable, ' + JSON.stringify(String(SCRIPT_PATH)) + ', "stop"],',
          '    cwd=' + JSON.stringify(String(path.dirname(SCRIPT_PATH))) + ',',
          '    creationflags=(0x00000008 | 0x00000200 | 0x01000000 | 0x08000000) if os.name == "nt" else 0)',
        ].join('\n')
        const stopper = spawn(py.cmd, [...py.pre, '-c', guard], {
          cwd: path.dirname(SCRIPT_PATH),
          stdio: 'ignore',
          detached: true,
          windowsHide: true,
          // DETACHED | NEW_PROCESS_GROUP | BREAKAWAY | NO_WINDOW:guard 必须能活过
          // host 进程死亡(真退出时它要在 12s 后替我们收尾)
          creationflags: process.platform === 'win32'
            ? (0x00000008 | 0x00000200 | 0x01000000 | 0x08000000)
            : 0,
        })
        stopper.on('error', () => {})
        stopper.unref()
      } catch (e) { /* ignore */ }
    }
  }, 'dshremote: release tunnel on DSH exit')
  // 审批/提问等待时只读提醒手机；旁路调用原 next，不参与认领或作答。
  installWaitingPush(ctx)
  ctx.logger.info('dshremote: host half ready')
}

// ---- 对外导出面;tryReuseLease 额外透出仅用于首次申请端口的回归测试 ----
export { name, resolveCoreRoot, coreNotFoundError } from './host/const.js'
export { decodeLogLine, decodeLogBuffer, tunnelReady, tryReuseLease } from './host/tunnel.js'
export { PY_NOT_FOUND } from './host/elevate.js'
export { tailLogText, diagRedact } from './host/gate-readers.js'
export { resolvePython }
