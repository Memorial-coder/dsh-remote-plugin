/**
 * host/routes/plugin.js — 插件自身路由(批次②b 自 src/index.js apply() 的 if 链
 * 逐字节纯搬运):sysinfo / config / update-check / update-apply / ticket/*。
 * updateCheckCache / updateApplying 两个模块级 let 随路由自 src/index.js 迁入
 * (原 L158-159 / L229,只被本文件两条路由读写,符合拆分计划§3「单模块内部 let 不跨模块」)。
 */
import { spawn } from 'node:child_process'
import net from 'node:net'
import os from 'node:os'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import path from 'node:path'
import {
  BLACKLIST_PATH,
  CORE_DIR,
  DEVICES_PATH,
  EVENTS_PATH,
  EXTRACT_PY,
  GITHUB_ADD_CMD,
  LOCAL_ONLY_DENY,
  OFFICIAL_API_BASE,
  PKG_ROOT,
  ROOT,
  SESSIONS_PATH,
  VERSION,
  adminHeaders,
  name,
} from '../const.js'
import { pidAlive, readSecrets, readSecretsForWrite, readState, writeSecrets } from '../state-io.js'
import { tunnelState } from '../tunnel-state.js'
import { gatePort, runBrowserctl, runBrowserctlAsync, stopTimeoutMs } from '../tunnel.js'
import { PY_NOT_FOUND, resolvePython } from '../elevate.js'
import { apiAuthorized, csrfBlocked, isLocalCall, readRawBody, sendJson } from '../auth.js'
import { TICKET_DIAG_LOG_SPECS, diagRedact, exportDir, tailLogText } from '../gate-readers.js'
import { hostVersionLines, readHostVersions } from '../hostver.js'
import { dshBindingInfo } from '../dsh-identity.js'
import { hotReload } from '../hotreload.js'
import {
  cmpVersion,
  copyTreeInto,
  detectInstallForm,
  fetchLatestRelease,
  findPackageRoot,
  looksLikeZip,
  runProcessAsync,
  validatePackageRoot,
  verifyUpdateDownload,
} from '../update.js'

// 检查结果 60s 内存缓存:面板每次打开自动查一次,官方接口不必每次真打(原 src/index.js L158-159)
let updateCheckCache = null

let updateApplying = false  // 原 src/index.js L229,随 /update-apply 路由迁入
// 一键自更新的进度快照(2026-12-17 用户反馈「更新看不见进度」):POST 仍是唯一
// 结果来源,这里只喂面板轮询的百分比/阶段;GET /update-apply/status 原样回读。
// phase: idle|stopping|downloading|unpacking|copying|done|error;pct 0-100(-1=未知)。
let applyProgress = { phase: 'idle', pct: 0, done: 0, total: 0, error: '', at: 0 }
// 导入更新的上传体上限(2026-12-19):真包 6~7MB,64MB 与闸机 MAX_RESPONSE_BYTES 同量级;
// 超限基本是选错文件,尽早 413。
const IMPORT_MAX_BYTES = 64 * 1024 * 1024

/** 更新前记下隧道是否在跑。 */
function tunnelWasRunning() {
  try { return readState().tunnel_ok === true } catch { return false }
}

/** 两个文件字节完全相同(用于判断更新是否真的需要停 frpc / 重启闸机)。 */
function sameFile(a, b) {
  try {
    const x = readFileSync(a)
    const y = readFileSync(b)
    return x.length === y.length && x.equals(y)
  } catch { return false }
}

/** 当前平台实际用的 frpc 文件名(与 browserctl.py 的 _pick_frpc_binary 同口径):
 *  Windows=frpc.exe;Linux x64=frpc-linux-amd64,arm64=frpc-linux-arm64;其它=frpc。 */
function activeFrpcName() {
  if (process.platform === 'win32') return 'frpc.exe'
  if (process.platform === 'linux') {
    const a = process.arch === 'x64' ? 'amd64' : (process.arch === 'arm64' ? 'arm64' : '')
    if (a) return 'frpc-linux-' + a
  }
  return 'frpc'
}

/** 对比解包目录与当前安装目录:只有本平台 frpc 变化才需要停隧道,
 *  只有 browserctl.py 变化才需要重启 fwd 闸机。 */
function planUpdate(pkgRoot) {
  const frpcName = activeFrpcName()
  return {
    frpcChanged: !sameFile(path.join(pkgRoot, frpcName), path.join(PKG_ROOT, frpcName)),
    gateChanged: !sameFile(path.join(pkgRoot, 'browserctl.py'), path.join(PKG_ROOT, 'browserctl.py')),
  }
}

/** 只重启 fwd(闸机),不碰 frpc:frpc 的 localPort 一直是 FWD_PORT,
 *  fwd 重新绑同一端口后隧道立即恢复,不需要 frps 释放旧 proxy。 */
async function restartGateOnly() {
  try {
    const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/gate-restart', {
      method: 'POST',
      headers: adminHeaders(),
      signal: AbortSignal.timeout(4000),
    })
    return { restarted: true, status: r.status, error: '' }
  } catch (e) {
    // gate-restart 的应答可能先于进程退出;拿不到应答按已触发处理,由看门狗拉起。
    return { restarted: false, error: String((e && e.message) || e) }
  }
}

/** 更新收尾:frpc 变了才重启隧道;否则只热重启 fwd;JS-only 更新什么都不动。 */
async function applyUpdateAfterCopy({ wasRunning, frpcChanged, gateChanged }) {
  if (frpcChanged) {
    if (!wasRunning) return { action: 'none', tunnelRestarting: false, gateRestarting: false }
    try {
      const r = runBrowserctl(['start'])
      return { action: 'tunnel', tunnelRestarting: !!(r && r.started),
               tunnelRestartError: String((r && r.error) || '') }
    } catch (e) {
      return { action: 'tunnel', tunnelRestarting: false, tunnelRestartError: String((e && e.message) || e) }
    }
  }
  if (gateChanged) {
    const g = await restartGateOnly()
    return { action: 'gate', tunnelRestarting: false, gateRestarting: g.restarted,
             gateRestartError: g.error || '' }
  }
  return { action: 'hot-reload', tunnelRestarting: false, gateRestarting: false }
}

// 更新失败时的隧道恢复(审计 P2-4):覆盖失败会把已停的隧道留在停止态。
function restoreTunnelAfterFailedUpdate() {
  try {
    const r = runBrowserctl(['start'])
    if (r && r.started === false) {
      console.error('[browserctl] 更新失败后恢复隧道未启动:', r.error || 'unknown')
    }
  } catch (e) {
    console.error('[browserctl] 更新失败后恢复隧道异常:', e)
  }
}

// 向上查找“有效 git 仓库根”。只认带 HEAD 的 .git 目录(或 worktree 的 .git 文件),
// 避免用户主目录里只有 info/exclude 的残留 .git 垃圾目录把更新永久挡在 403。
function findGitAncestor(startDir) {
  let d = startDir
  for (let i = 0; d && i < 8; i++) {
    const marker = path.join(d, '.git')
    if (existsSync(marker)) {
      try {
        if (statSync(marker).isFile() || existsSync(path.join(marker, 'HEAD'))) return d
      } catch { /* 忽略坏 marker */ }
    }
    const parent = path.dirname(d)
    if (parent === d) break
    d = parent
  }
  return null
}

const sysinfo = async (req, res, url) => {
          // 遥测:闸机要求会话验证,host 代理带管理令牌;闸机侧自带 10s 缓存
          try {
            const r = await fetch('http://127.0.0.1:' + gatePort() + '/browserctl-gate/sysinfo', {
              headers: adminHeaders(),
              signal: AbortSignal.timeout(20000),
            })
            const j = await r.json().catch(() => ({}))
            sendJson(res, r.status, j && j.ok ? j : { ok: false, error: (j && j.error) || ('闸机返回 ' + r.status) })
          } catch (e) {
            sendJson(res, 503, { ok: false, error: '闸机未运行或不可达: ' + String(e) })
          }
          return
}

function serverHost(raw) {
  const host = String(raw || '').trim().replace(/^https?:\/\//i, '').replace(/\/+$/, '')
  // 端口单独填写，不能把路径或用户信息拼进配对地址。
  if (!host || /[\s/@?#\\%"']/.test(host) || (host.includes(':') && !/^\[[\da-f:]+\]$/i.test(host))) return ''
  try { return new URL('https://' + host).hostname } catch { return '' }
}

function configPort(raw, fallback) {
  const text = String(raw || '').trim()
  if (!text) return fallback
  return /^\d+$/.test(text) && Number(text) >= 1 && Number(text) <= 65535 ? Number(text) : NaN
}

const config = async (req, res, url) => {
          if (req.method === 'POST' || req.method === 'PUT') {
            // 宿主级写操作(审计 P0-2,2026-12-20):改 server_mode / 自建 frps 地址与
            // token / 账号模式属于宿主连接配置,远程已配对面板持有效 bc-gate Cookie
            // 同样能过 apiAuthorized,这里按 M4 口径只放行本机。GET 读配置不受影响。
            if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
            // 写入连接配置。注意:DSH webServer 会排空请求体,参数一律从 query 读(历史大坑)。
            const mode = (url.searchParams.get('mode') || 'official').trim()
            try {
              if (!['official', 'selfhost'].includes(mode)) {
                sendJson(res, 400, { ok: false, error: '请选择官方或自建服务器。' }); return
              }
              // 先读完请求再获取最新配置，避免上传期间发生的登录或切换被旧快照覆盖。
              let body = {}
              if (mode === 'selfhost') {
                try { body = JSON.parse((await readRawBody(req)).toString('utf-8') || '{}') }
                catch { sendJson(res, 400, { ok: false, error: '无法读取线路配置，请重试。' }); return }
              }
              const sec = readSecretsForWrite()
              const previous = { ...sec }
              if (mode === 'selfhost') {
                const host = serverHost(url.searchParams.get('host'))
                const port = configPort(url.searchParams.get('port'), 17000)
                const remotePort = configPort(url.searchParams.get('remotePort'), 0)
                if (!host) { sendJson(res, 400, { ok: false, error: '服务器地址只填域名或 IP，端口请单独填写。' }); return }
                if (!Number.isFinite(port) || !Number.isFinite(remotePort) || port === remotePort) {
                  sendJson(res, 400, { ok: false, error: '端口应为 1 到 65535 的整数，远程端口不能与 frps 端口相同。' }); return
                }
                const token = String(body?.frp_token || url.searchParams.get('token') || '').trim()
                const sameHost = sec.server_mode === 'selfhost' && host === serverHost(sec.ssh_host)
                if (!token && !(sameHost && sec.frp_token && sec.frp_token !== sec.frp_token_official)) {
                  sendJson(res, 400, { ok: false, error: '首次配置或更换自建服务器时，请填写该服务器的 FRP token。' }); return
                }
                if (sec.server_mode === 'official' && sec.frp_token) sec.frp_token_official = sec.frp_token
                if (!sameHost) delete sec.frp_server_host
                sec.server_mode = 'selfhost'
                sec.ssh_host = host
                sec.frp_server_port = port
                if (remotePort) sec.frp_remote_port = remotePort
                else delete sec.frp_remote_port
                if (token) sec.frp_token = token
              } else {
                // 切回官方后重新申请端口，不沿用自建服务器的端口、主机或 token。
                if (sec.server_mode === 'selfhost') {
                  if (sec.frp_token_official) sec.frp_token = sec.frp_token_official
                  else delete sec.frp_token
                  delete sec.frp_remote_port
                }
                sec.server_mode = 'official'
                if (!sec.server_uid) delete sec.frp_remote_port
                delete sec.ssh_host
                delete sec.frp_server_host
                delete sec.frp_server_port
              }
              const st = readState()
              const changed = ['server_mode', 'ssh_host', 'frp_server_host', 'frp_server_port', 'frp_remote_port', 'frp_token']
                .some(key => previous[key] !== sec[key])
              if (changed && (tunnelState.ensureRunning || tunnelState.repairRunning || tunnelState.stopRunning
                  || pidAlive(st.frpc_pid) || pidAlive(st.watchdog_pid) || pidAlive(st.fwd_pid))) {
                sendJson(res, 409, { ok: false, error: '当前线路仍在使用，请先停止控制，再修改线路。' }); return
              }
              writeSecrets(sec)
              // 任何响应都不返回 token 明文
              sendJson(res, 200, {
                ok: true, mode: sec.server_mode,
                account: sec.server_uid ? { email: sec.server_email, uid: sec.server_uid, remotePort: Number(sec.frp_remote_port) || null } : null,
              })
            } catch (e) {
              sendJson(res, 500, { ok: false, error: String(e) })
            }
            return
          }
          // 读取当前连接配置。官方模式绝不返回 host/port/token 任何值;自建模式 token 只给 hasToken。
          const sec = readSecrets()
          // 面板据此决定要不要给「以管理员身份启动」「修复杀软拦截」按钮:
          // 只有 Windows 有 UAC;修复按钮还要求 kit 目录里真有 fix-antivirus.ps1。
          const canElevate = process.platform === 'win32'
          const canFixAv = canElevate && existsSync(path.join(ROOT || '', 'fix-antivirus.ps1'))
          if (sec.server_mode === 'selfhost') {
            sendJson(res, 200, {
              mode: 'selfhost',
              host: sec.ssh_host || '',
              port: Number(sec.frp_server_port) || 17000,
              remotePort: Number(sec.frp_remote_port) || 0,
              hasToken: !!sec.frp_token,
              version: VERSION,
              hostEnv: readHostVersions(),
              canElevate,
              canFixAv,
            })
          } else {
            sendJson(res, 200, {
              mode: 'official',
              account: sec.server_uid ? { email: sec.server_email || '', uid: sec.server_uid, remotePort: Number(sec.frp_remote_port) || null } : null,
              version: VERSION,
              hostEnv: readHostVersions(),
              canElevate,
              canFixAv,
            })
          }
          return
}

const updateCheck = async (req, res, url) => {
          // 「检查更新」(2026-11-21 重构):版本源 = 官网 /api/plugin/version(每小时自动跟
          // GitHub Release),官网接口失效兜底 GitHub API;旧静态 version.json 不再读取。
          // (2026-11-04 修复保留)缺 version 字段时回退到当前版本,绝不会再显示光秃秃的 "v"。
          let rel = null
          if (updateCheckCache && Date.now() - updateCheckCache.at < 60000) {
            rel = updateCheckCache.rel
          } else {
            rel = await fetchLatestRelease()
            updateCheckCache = rel ? { at: Date.now(), rel } : null
          }
          if (!rel) {
            sendJson(res, 200, { ok: false, error: '无法连接更新服务器(官网与 GitHub 均失败)' })
            return
          }
          const latest = String(rel.latest || '').trim() || VERSION
          // 顺带拉 App 发布信息(供面板「新版本提醒」横幅与「关于」展示)。
          // 与插件清单同源(remote.ymzcc.com/dsh-remote),自托管也走同一前缀;
          // download_url 若是相对路径,补成完整 URL。
          let app = null
          try {
            const origin = new URL(OFFICIAL_API_BASE).origin
            const appUrl = OFFICIAL_API_BASE + '/api/app/version'
            const ctrl2 = new AbortController()
            const timer2 = setTimeout(() => ctrl2.abort(), 5000)
            let r2
            try {
              r2 = await fetch(appUrl, { signal: ctrl2.signal, cache: 'no-store' })
            } finally {
              clearTimeout(timer2)
            }
            if (r2.ok) {
              const aj = await r2.json()
              let du = String(aj.download_url || '')
              if (du && du.startsWith('/')) du = origin + du
              app = {
                enabled: !!aj.enabled,
                latest: String(aj.latest_version_name || ''),
                downloadUrl: du,
                notes: String(aj.release_notes || ''),
              }
            }
          } catch {}
          sendJson(res, 200, {
            ok: true,
            current: VERSION,
            latest,
            hasUpdate: cmpVersion(latest, VERSION) > 0,
            downloadUrl: rel.downloadUrl || '',
            notes: Array.isArray(rel.notes) ? rel.notes : [],
            // 插件强更线（2026-12-21，弹窗公告批次二）：官网 plugin-config 的
            // min_supported_version_code 透传（GitHub 兜底源为 0=不强制）。
            // client 按 x*10000+y*100+z 折算自身版本，低于此线打开面板强弹更新窗。
            minSupportedCode: Number(rel.minCode) || 0,
            app,
            // 安装形态(local=解压目录/link,package=npm/github)+ 本次结果来源,供前端分形态给更新指引
            install: detectInstallForm(),
            // DSH profile 名(host 进程环境变量):「关于」页据此把安装命令补全成
            // dsh plugin add … --profile <name>,第三方照抄不会再报缺 --profile。
            profile: String(process.env.DSH_PROFILE || '').trim(),
            source: rel.source || '',
          })
          return
}

const updateApply = async (req, res, url) => {
          // 宿主级写操作(审计 P0-2):停隧道 + 下载并覆盖插件代码,远程面板不得代触发。
          // 必须排在所有状态判断之前——远程请求一律 403,不因「正在更新」等分支改变语义。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 一键自更新(POST,CSRF 保护清单内):停隧道 → 下载官网 zip → 大小校验 → Python
          // 安全解包 → 覆盖插件目录(运行态绝不覆盖) → 回 restartRequired。
          // 仅「本地目录」安装形态;测试副本/包安装/git 仓库目录一律拒绝(理由见各自文案)。
          // 2026-12-20:更新会先停隧道并覆盖运行文件,远程面板触发等于自己断自己的链路,
          // 统一收口到本机(与 gate-restart / elevate 同口径)。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          if (updateApplying) {
            sendJson(res, 409, { ok: false, error: '已有一次更新在进行中,请稍候' })
            return
          }
          // 入口先归零:上次任务的进度快照不再外泄(409 分支不能动它——那是正在跑的任务)
          applyProgress = { phase: 'idle', pct: 0, done: 0, total: 0, error: '', at: Date.now() }
          if (/-test$/.test(name)) {
            sendJson(res, 403, { ok: false, error: '测试副本不支持一键自更新:覆盖工作区会丢开发态,请用发布工具同步正式版' })
            return
          }
          const updForm = detectInstallForm()
          if (updForm.form !== 'local') {
            // 防呆(2026-12-19):DSH CLI 的 --profile 是必填项,裸命令第三方照抄必报
            // required option '--profile <name>' not specified。host 进程里就有
            // DSH_PROFILE 环境变量,能拿到就直接给完整命令。
            const profile = String(process.env.DSH_PROFILE || '').trim()
            sendJson(res, 400, { ok: false, error: '当前是包安装(node_modules),请用命令行更新:'
              + (profile ? GITHUB_ADD_CMD + ' --profile ' + profile : GITHUB_ADD_CMD) })
            return
          }
          // 祖先链上任何一级是 git 仓库都拒:镜像 checkout 被覆盖会弄脏工作区,破坏同步/发版流程
          let gitRoot = null
          for (let d = updForm.dir, i = 0; d && i < 8; i++) {
            if (existsSync(path.join(d, '.git'))) { gitRoot = d; break }
            const parent = path.dirname(d)
            if (parent === d) break
            d = parent
          }
          if (gitRoot) {
            sendJson(res, 403, { ok: false, error: '插件目录位于 git 仓库内,自更新会弄脏工作区;请在仓库 git pull,或把 zip 解压到独立目录安装' })
            return
          }
          updateApplying = true
          let stoppedForUpdate = false
          const updTunnelRunning = tunnelWasRunning()
          // 进度阶段:下载 5-95,解包 96,覆盖 98,完成 100。
          // 2026-12-20:先下载/解包/对比,只有 frpc.exe 真的变化才停隧道。
          applyProgress = { phase: 'downloading', pct: 2, done: 0, total: 0, error: '', at: Date.now() }
          // 失败出口统一收口:既回 JSON 也把进度快照标成 error,面板轮询能看到终态
          const fail = (code, obj) => {
            applyProgress = { phase: 'error', pct: applyProgress.pct, done: applyProgress.done,
                              total: applyProgress.total, error: String(obj.error || ''), at: Date.now() }
            sendJson(res, code, obj)
          }
          try {
            const rel = await fetchLatestRelease()
            if (!rel) {
              // P5(2026-12-10 测试报告):失败分支状态码语义化——上游/网络类 502,
              // 包校验类 422,本地执行类 500;client 只看 j.ok,行为不变。
              fail(502, { ok: false, error: '无法获取最新版本(官网与 GitHub 均失败)' })
            return
          }
            if (cmpVersion(rel.latest, VERSION) <= 0) {
            applyProgress = { phase: 'idle', pct: 0, done: 0, total: 0, error: '', at: Date.now() }
            sendJson(res, 200, { ok: true, upToDate: true, current: VERSION, latest: rel.latest })
            return
          }
          if (!rel.downloadUrl || !/\.zip(?:\?|$)/i.test(rel.downloadUrl)) {
            fail(502, { ok: false, error: '更新源没有可用的 zip 直链' })
            return
          }
            // ① 下载(内存缓冲 6~7MB;大小与官网登记值不符即弃)
            const tmpDir = path.join(os.tmpdir(), 'dshremote-update-' + Date.now())
            mkdirSync(tmpDir, { recursive: true })
            const zipPath = path.join(tmpDir, 'update.zip')
            let buf = null
            try {
              const ctrl = new AbortController()
              const timer = setTimeout(() => ctrl.abort(), 90000)
              try {
                const r = await fetch(rel.downloadUrl, { signal: ctrl.signal, cache: 'no-store' })
                if (!r.ok) throw new Error('HTTP ' + r.status)
                // 进度(2026-12-17):分块读流喂 applyProgress,面板轮询实时画百分比。
                // total 取 Content-Length,缺席时退官网登记的 zipSize;两者都没有按未知处理。
                const dlTotal = Number(r.headers.get('content-length')) || rel.zipSize || 0
                applyProgress.total = dlTotal
                const chunks = []
                let dlDone = 0
                for await (const chunk of r.body) {
                  chunks.push(chunk)
                  dlDone += chunk.length
                  applyProgress.done = dlDone
                  applyProgress.pct = dlTotal > 0
                    ? Math.min(95, 5 + Math.floor((dlDone * 90) / dlTotal))
                    : 50
                }
                buf = Buffer.concat(chunks)
                applyProgress.pct = 96
              } finally {
                clearTimeout(timer)
              }
            } catch (e) {
              fail(502, { ok: false, error: '下载安装包失败:' + String((e && e.message) || e) })
              return
            }
            const integrity = verifyUpdateDownload(buf, rel)
            if (!integrity.ok) {
              fail(422, { ok: false, error: integrity.error })
              return
            }
            writeFileSync(zipPath, buf)
            applyProgress.phase = 'unpacking'
            // ③ Python 安全解包(随包解释器,零 npm 依赖)
            const py = resolvePython()
            if (py.missing) {
              fail(500, { ok: false, error: PY_NOT_FOUND })
              return
            }
            const extDir = path.join(tmpDir, 'pkg')
            mkdirSync(extDir, { recursive: true })
            const scriptPath = path.join(tmpDir, '_extract.py')
            writeFileSync(scriptPath, EXTRACT_PY, 'utf8')
            const xr = await runProcessAsync(py.cmd, [...py.pre, scriptPath, zipPath, extDir], 60000)
            if (xr.status !== 0 || xr.out.indexOf('EXTRACTED') === -1) {
              fail(500, { ok: false, error: '解包失败,临时目录已保留供手动处理:' + tmpDir, detail: xr.out.slice(-400) })
              return
            }
            // ④ 校验包根:版本必须与目标一致,关键文件必须在
            const pkgRoot = findPackageRoot(extDir, 0)
            if (!pkgRoot) {
              fail(422, { ok: false, error: '安装包里找不到插件包根(package.json + browserctl.py),已中止' })
              return
            }
            let pkgVer = ''
            try {
              pkgVer = String(JSON.parse(readFileSync(path.join(pkgRoot, 'package.json'), 'utf8')).version || '')
            } catch {}
            if (pkgVer !== rel.latest) {
              fail(422, { ok: false, error: '包内版本(' + (pkgVer || '未知') + ')与目标版本(' + rel.latest + ')不一致,已中止' })
              return
            }
            for (const f of ['lib/index.js', 'lib/client.js', 'browserctl.py', 'cordis.patch.yml']) {
              if (!existsSync(path.join(pkgRoot, f))) {
                fail(422, { ok: false, error: '安装包缺关键文件 ' + f + ',已中止' })
                return
              }
            }
            // ⑤ 对比文件:只有 frpc.exe 变化才需要停隧道;browserctl.py 变化只重启 fwd。
            const plan = planUpdate(pkgRoot)
            if (plan.frpcChanged && updTunnelRunning) {
              applyProgress.phase = 'stopping'
              const stopRes = await runBrowserctlAsync(['stop'], stopTimeoutMs())
              if (stopRes.timedOut || stopRes.error || stopRes.started === false || stopRes.ok === false) {
                fail(502, { ok: false, error: '更新前停止隧道失败,未覆盖任何文件:'
                  + (stopRes.error || (stopRes.timedOut ? 'stop 超时' : 'stop 未成功')) })
                return
              }
              await new Promise((r) => setTimeout(r, 1000))
              stoppedForUpdate = true
            }
            // ⑥ 覆盖(运行态白名单绝不覆盖;frpc.exe 未变就跳过,避免停隧道)
            const result = { copied: 0, skipped: [], unchanged: [], errors: [] }
            applyProgress.phase = 'copying'
            applyProgress.pct = 98
            const copyOk = await copyTreeInto(pkgRoot, PKG_ROOT, result,
              plan.frpcChanged ? null : new Set([activeFrpcName()]))
            if (!copyOk || (result.copied === 0 && result.errors.length > 0)) {
              if (stoppedForUpdate) restoreTunnelAfterFailedUpdate()
              fail(500, {
                ok: false,
                error: '文件覆盖未完成(已回滚):'
                  + (result.errors.map((e) => e.file).join(', ') || '没有文件被复制'),
                copied: result.copied,
              })
              return
            }
            const fatal = result.errors.filter((e) => !/^frpc\.exe$/i.test(e.file))
            rmSync(tmpDir, { recursive: true, force: true })
            if (fatal.length) {
              if (stoppedForUpdate) restoreTunnelAfterFailedUpdate()
              fail(500, {
                ok: false,
                error: '部分文件覆盖失败(被占用):' + fatal.map((e) => e.file).join(', ') + '。请关闭占用程序后重试',
                copied: result.copied,
              })
              return
            }
            applyProgress = { phase: 'done', pct: 100, done: applyProgress.done,
                              total: applyProgress.total, error: '', at: Date.now() }
            // 2026-12-20:普通更新不碰 frpc;只有 frpc.exe 变了才 start 新隧道,
            // 只有 browserctl.py 变了才 gate-restart(短 gap,不等于 33s)。
            const after = await applyUpdateAfterCopy({
              wasRunning: updTunnelRunning,
              frpcChanged: plan.frpcChanged,
              gateChanged: plan.gateChanged,
            })
            sendJson(res, 200, {
              ok: true,
              updatedVersion: rel.latest,
              filesCopied: result.copied,
              skippedRuntime: result.skipped.length,
              unchangedFiles: result.unchanged.length,
              frpcChanged: plan.frpcChanged,
              gateChanged: plan.gateChanged,
              ...(result.errors.length ? { warning: 'frpc.exe 被占用未更新(旧版可继续用,重启 DSH 后可再试)' } : {}),
              ...(after.tunnelRestarting ? { tunnelRestarting: true } : {}),
              ...(after.tunnelRestartError ? { tunnelRestartError: after.tunnelRestartError } : {}),
              ...(after.gateRestarting ? { gateRestarting: true } : {}),
              ...(after.gateRestartError ? { gateRestartError: after.gateRestartError } : {}),
              applyAction: after.action,
              restartRequired: true,
            })
        } catch (e) {
            // 2026-12-04:补 catch——try 内任一步抛错(盘满/权限/文件占用)也必须回 JSON,
            // 否则请求悬挂到客户端超时,DSH 侧还吞一条 unhandled rejection。
          if (stoppedForUpdate) restoreTunnelAfterFailedUpdate()
          fail(500, { ok: false, error: '自更新失败:' + ((e && e.message) || String(e)) })
        } finally {
            updateApplying = false
          }
}

const updateApplyStatus = async (req, res, url) => {
          // 一键自更新/导入更新共用的进度轮询(只读,不进 CSRF 清单):POST 启动后面板每
          // 600ms 拉一拍画百分比;applying=true 表示任务在跑(面板关了再开可据此续上进度)。
          sendJson(res, 200, { ok: true, applying: updateApplying, ...applyProgress })
          return
}

const updateImport = async (req, res, url) => {
          // 宿主级写操作(审计 P0-2):上传 zip 覆盖安装插件代码,远程面板不得代触发。
          // 与 update-apply 同口径:本机判据先于方法/测试副本/进行中等所有分支。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 导入插件包更新(2026-12-19,POST,CSRF 保护清单内):给「无法在线更新/不会手动
          // 覆盖目录」用户的兜底通道——面板在「关于→检查更新」处选已下载的官方 zip,把
          // 文件体直传 host,复用一键自更新的解包/校验/覆盖管线完成安装。
          // 与 update-apply 的差异:zip 来自上传而非下载(不要求能连更新源);安装形态放行
          // local + package(npm/github 用户原生更新走 GitHub,国内常被卡,恰是最需要这条
          // 通道的人群);其余守卫(测试副本/git 仓库/运行态白名单)与一键更新一致。
          if ((req.method || 'GET') !== 'POST') { sendJson(res, 405, { ok: false, error: 'POST only' }); return }
          // 2026-12-20:与 update-apply 同口径,更新会停隧道/覆盖运行文件,只允许本机触发。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          if (/-test$/.test(name)) {
            sendJson(res, 403, { ok: false, error: '测试副本不支持导入更新:覆盖工作区会丢开发态,请用发布工具同步正式版' })
            return
          }
          if (updateApplying) {
            sendJson(res, 409, { ok: false, error: '已有一次更新在进行中,请稍候' })
            return
          }
          applyProgress = { phase: 'idle', pct: 0, done: 0, total: 0, error: '', at: Date.now() }
          // 安装形态与 git 仓库守卫:纯 fs 检查,放在收文件之前,快速失败不打无谓的上传
          const impForm = detectInstallForm()
          const gitRoot = findGitAncestor(impForm.dir)
          if (gitRoot) {
            sendJson(res, 403, { ok: false, error: '插件目录位于 git 仓库内,导入更新会弄脏工作区;请在仓库 git pull,或把 zip 解压到独立目录安装' })
            return
          }
          // 先抢锁再读 64MB 上传体:两个慢速上传并发时也只能有一个进入覆盖阶段。
          updateApplying = true
          const abortBeforeImport = (code, obj) => {
            updateApplying = false
            sendJson(res, code, obj)
          }
          // 收文件体(原始字节;config/webpair 已实证 POST body 可达插件路由)。
          let buf = null
          try {
            buf = await readRawBody(req, IMPORT_MAX_BYTES)
          } catch (e) {
            const msg = String((e && e.message) || e)
            if (msg.indexOf('PAYLOAD_TOO_LARGE') === 0) {
              abortBeforeImport(413, { ok: false, error: '文件超过 ' + Math.round(IMPORT_MAX_BYTES / 1024 / 1024) + 'MB 上限,不是有效的插件包' })
            } else {
              abortBeforeImport(400, { ok: false, error: '读取上传内容失败:' + msg })
            }
            return
          }
          if (!buf || !buf.length) {
            abortBeforeImport(400, { ok: false, error: '没有收到文件内容,请重新选择 zip 安装包' })
            return
          }
          if (!looksLikeZip(buf)) {
            abortBeforeImport(422, { ok: false, error: '所选文件不是 zip 安装包(可能没下完或选错文件),请重新下载官方 zip' })
            return
          }
          let stoppedForUpdate = false
          const impTunnelRunning = tunnelWasRunning()
          // 失败出口统一收口:既回 JSON 也把进度快照标成 error,面板轮询能看到终态
          const fail = (code, obj) => {
            applyProgress = { phase: 'error', pct: applyProgress.pct, done: applyProgress.done,
                              total: applyProgress.total, error: String(obj.error || ''), at: Date.now() }
            sendJson(res, code, obj)
          }
          try {
            const tmpDir = path.join(os.tmpdir(), 'dshremote-import-' + Date.now())
            mkdirSync(tmpDir, { recursive: true })
            applyProgress = { phase: 'validating', pct: 20, done: 0, total: buf.length, error: '', at: Date.now() }
            const zipPath = path.join(tmpDir, 'import.zip')
            writeFileSync(zipPath, buf)
            // ① Python 安全解包(与一键更新同一条 EXTRACT_PY:逐条目防 zip-slip,全量读=逐条 CRC 校验)
            const py = resolvePython()
            if (py.missing) {
              fail(500, { ok: false, error: PY_NOT_FOUND })
              return
            }
            const extDir = path.join(tmpDir, 'pkg')
            mkdirSync(extDir, { recursive: true })
            const scriptPath = path.join(tmpDir, '_extract.py')
            writeFileSync(scriptPath, EXTRACT_PY, 'utf8')
            applyProgress.pct = 40
            const xr = await runProcessAsync(py.cmd, [...py.pre, scriptPath, zipPath, extDir], 60000)
            if (xr.status !== 0 || xr.out.indexOf('EXTRACTED') === -1) {
              fail(500, { ok: false, error: '解包失败,安装包可能已损坏,临时目录已保留供手动处理:' + tmpDir, detail: xr.out.slice(-400) })
              return
            }
            // ② 校验包根:版本可解析、不得比当前旧、关键文件齐(与一键更新同口径)
            applyProgress.pct = 70
            const v = validatePackageRoot(extDir, VERSION)
            if (!v.ok) {
              fail(422, { ok: false, error: v.error })
              return
            }
            // ③ 对比文件:只有 frpc.exe 变化才停隧道;browserctl.py 变化只重启 fwd
            const plan = planUpdate(v.pkgRoot)
            if (plan.frpcChanged && impTunnelRunning) {
              applyProgress.phase = 'stopping'
              applyProgress.pct = 80
              const stopRes = await runBrowserctlAsync(['stop'], stopTimeoutMs())
              if (stopRes.timedOut || stopRes.error || stopRes.started === false || stopRes.ok === false) {
                fail(502, { ok: false, error: '导入更新前停止隧道失败,未覆盖任何文件:'
                  + (stopRes.error || (stopRes.timedOut ? 'stop 超时' : 'stop 未成功')) })
                return
              }
              await new Promise((r) => setTimeout(r, 1000))
              stoppedForUpdate = true
            }
            // ④ 覆盖(运行态白名单绝不覆盖;frpc.exe 未变就跳过,避免停隧道)
            const result = { copied: 0, skipped: [], unchanged: [], errors: [] }
            applyProgress.phase = 'copying'
            applyProgress.pct = 98
            const copyOk = await copyTreeInto(v.pkgRoot, PKG_ROOT, result,
              plan.frpcChanged ? null : new Set([activeFrpcName()]))
            if (!copyOk || (result.copied === 0 && result.errors.length > 0)) {
              if (stoppedForUpdate) restoreTunnelAfterFailedUpdate()
              fail(500, {
                ok: false,
                error: '文件覆盖未完成(已回滚):'
                  + (result.errors.map((e) => e.file).join(', ') || '没有文件被复制'),
                copied: result.copied,
              })
              return
            }
            const fatal = result.errors.filter((e) => !/^frpc\.exe$/i.test(e.file))
            rmSync(tmpDir, { recursive: true, force: true })
            if (fatal.length) {
              if (stoppedForUpdate) restoreTunnelAfterFailedUpdate()
              fail(500, {
                ok: false,
                error: '部分文件覆盖失败(被占用):' + fatal.map((e) => e.file).join(', ') + '。请关闭占用程序后重试',
                copied: result.copied,
              })
              return
            }
            applyProgress = { phase: 'done', pct: 100, done: buf.length, total: buf.length, error: '', at: Date.now() }
            const warnings = []
            if (v.sameVersion) warnings.push('导入包与当前版本相同,已按修复方式重新安装')
            if (result.errors.length) warnings.push('frpc.exe 被占用未更新(旧版可继续用,重启 DSH 后可再试)')
            // 2026-12-20:与 update-apply 同款:frpc 变了才 restart 隧道,
            // browserctl.py 变了只 gate-restart,JS-only 更新不碰隧道。
            const after = await applyUpdateAfterCopy({
              wasRunning: impTunnelRunning,
              frpcChanged: plan.frpcChanged,
              gateChanged: plan.gateChanged,
            })
            sendJson(res, 200, {
              ok: true,
              updatedVersion: v.pkgVer,
              filesCopied: result.copied,
              skippedRuntime: result.skipped.length,
              unchangedFiles: result.unchanged.length,
              frpcChanged: plan.frpcChanged,
              gateChanged: plan.gateChanged,
              ...(v.sameVersion ? { sameVersion: true } : {}),
              ...(warnings.length ? { warning: warnings.join(';') } : {}),
              ...(after.tunnelRestarting ? { tunnelRestarting: true } : {}),
              ...(after.tunnelRestartError ? { tunnelRestartError: after.tunnelRestartError } : {}),
              ...(after.gateRestarting ? { gateRestarting: true } : {}),
              ...(after.gateRestartError ? { gateRestartError: after.gateRestartError } : {}),
              applyAction: after.action,
              restartRequired: true,
            })
          } catch (e) {
            // 与 update-apply 同款兜底:任一步抛错(盘满/权限/文件占用)也必须回 JSON
            if (stoppedForUpdate) restoreTunnelAfterFailedUpdate()
            fail(500, { ok: false, error: '导入更新失败:' + ((e && e.message) || String(e)) })
          } finally {
            updateApplying = false
          }
}

        // ---- 工单反馈:提交/附件走网页版,本机只保留「导出诊断日志」----
        // (2026-11-08 清理:旧 /api/ticket/list|create|detail|post|close|unread|upload|diag-logs
        //  代理路由已删除 —— client 半只调 export-diag,其余是前端不再调用的死路由)
const ticketExportDiag = async (req, res, url) => {
          // 宿主级写操作(审计 P0-2):会把本机运行态/日志写成 txt 并落到用户指定目录,
          // 远程面板不得代触发;仅本机可导出。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 「自己导出日志」:把本机诊断日志(已脱敏)拼成一份 txt 写到桌面/下载目录,
          // 前端拿到完整路径后引导用户去网页版工单页上传提交。纯本地操作,不需要官方登录。
          // 2026-11-09:支持 ?dir=<绝对路径>(另存到用户选的文件夹,必须已存在且是目录)
          // 与 ?withText=1(响应里带 content 全文,给「复制日志内容」用,已同样脱敏)。
          if ((req.method || 'GET') !== 'GET') { sendJson(res, 405, { ok: false, error: 'GET only' }); return }
          if (!apiAuthorized(req)) { sendJson(res, 401, { ok: false, error: '未授权:请通过面板访问' }); return }
          const dirParam = String(url.searchParams.get('dir') || '').trim()
          const withText = url.searchParams.get('withText') === '1'
          let targetDir = exportDir()
          if (dirParam) {
            let resolved = ''
            try { resolved = path.resolve(dirParam) } catch (e) { resolved = '' }
            let okDir = false
            try { okDir = !!resolved && existsSync(resolved) && statSync(resolved).isDirectory() } catch { okDir = false }
            if (!okDir) {
              sendJson(res, 400, { ok: false, error: '目录不存在或不是文件夹: ' + (resolved || dirParam) })
              return
            }
            targetDir = resolved
          }
          const st = readState()
          const sec = readSecrets()
          const pad = (n) => String(n).padStart(2, '0')
          const now = new Date()
          const y = now.getFullYear()
          const mo = pad(now.getMonth() + 1)
          const dd = pad(now.getDate())
          const hh = pad(now.getHours())
          const mi = pad(now.getMinutes())
          const ss = pad(now.getSeconds())
          const parts = []
          parts.push('DSH 远程助手 · 诊断日志导出')
          parts.push('导出时间: ' + y + '-' + mo + '-' + dd + ' ' + hh + ':' + mi + ':' + ss)
          parts.push('插件版本: ' + VERSION)
          // 2026-12-14:宿主环境版本三件套(官方/DSH.Next/其他软件 + 各自版本号)。
          for (const line of hostVersionLines()) parts.push(line)
          parts.push('连接模式: ' + String(sec.server_mode || 'unknown'))
          parts.push('闸机: running=' + (!!st.fwd_pid)
            + ' port=' + (Number(st.fwd_port) || 3080)
            + ' remotePort=' + (Number(st.remote_port) || 0)
            + ' tunnelOk=' + (st.tunnel_ok === true)
            + ' dshPort=' + (Number(st.dsh_port) || 0))
          if (st.last_error) parts.push('最近错误: ' + diagRedact(String(st.last_error)))
          parts.push('')
          // ---- 2026-11-15 扩展捕捉面：系统信息 / 推送开关 / 闸机事件 / 在线会话 / 黑名单 / 配对设备 ----
          // 之前只导 4 份日志尾部，「连不上/被踢/2FA 失败/收不到推送」类问题凭日志很难定位；
          // 闸机把这类关键事实都落了盘（events/sessions/blacklist/devices/notifications），这里一并带上。
          const fmtSec = (s) => {
            const n = Number(s)
            if (!n) return '-'
            try { return new Date(n * 1000).toLocaleString('sv-SE') } catch { return String(s) }
          }
          const readJsonFile = (file) => {
            try {
              const v = JSON.parse(readFileSync(file, 'utf8'))
              return v
            } catch { return null }
          }
          try {
            parts.push('---- 系统信息 ----')
            parts.push('主机名: ' + (os.hostname() || '-'))
            parts.push('系统: ' + os.type() + ' ' + os.release() + ' (' + os.arch() + ')')
            const cpus = os.cpus() || []
            parts.push('CPU: ' + ((cpus[0] && cpus[0].model) || '-') + ' ×' + cpus.length)
            parts.push('内存: 可用 ' + Math.round(os.freemem() / 1048576) + ' MB / 共 ' + Math.round(os.totalmem() / 1048576) + ' MB')
            parts.push('开机时长: ' + Math.round(os.uptime() / 3600) + ' 小时')
            parts.push('插件运行时: Node ' + process.version)
            if (Number(st.watchdog_last_respawn) > 0) parts.push('看门狗最近重拉: ' + fmtSec(st.watchdog_last_respawn))
            if (Number(st.tunnel_ts) > 0) parts.push('隧道状态更新: ' + fmtSec(st.tunnel_ts))
            if (st.push_enabled !== undefined) {
              parts.push('手机推送: 总开关' + (st.push_enabled ? '开' : '关') + '；系统事件推送' + (st.push_system ? '开' : '关'))
            }
            if (Number(st.elevated_leftovers) > 0) parts.push('提权残留进程: ' + st.elevated_leftovers + '（下次启动会弹 UAC 清理）')
            if (Number(st.gate_kick_seq) > 0) {
              parts.push('闸机踢出序号: ' + st.gate_kick_seq + (st.gate_kicked_devs ? '（' + diagRedact(String(st.gate_kicked_devs)) + '）' : ''))
            }
            parts.push('')
          } catch { /* 系统信息拿不到不阻塞日志导出 */ }
          // 公网入口 200 可能只是闸机引导页。另测宿主上报的回环端口，不使用旧 state 猜测。
          try {
            const fwdPort = Number(st.fwd_port) || 3080
            const remotePort = Number(st.remote_port) || 0
            const binding = dshBindingInfo()
            const dshPort = binding.port
            const probeTcp = (host, port, timeoutMs) => new Promise((resolve) => {
              let done = false
              const t0 = Date.now()
              const sock = net.connect({ host, port })
              const fin = (r) => {
                if (done) return
                done = true
                try { sock.destroy() } catch { /* 已断开 */ }
                resolve(r + '（' + (Date.now() - t0) + 'ms）')
              }
              sock.setTimeout(timeoutMs)
              sock.on('connect', () => fin('可达'))
              sock.on('timeout', () => fin('超时（' + timeoutMs + 'ms 无响应）'))
              sock.on('error', (e) => fin('失败（' + ((e && e.code) || (e && e.message) || 'error') + '）'))
            })
            const probeHttp = async (url, timeoutMs) => {
              const t0 = Date.now()
              try {
                const r = await fetch(url, { method: 'GET', redirect: 'manual', signal: AbortSignal.timeout(timeoutMs) })
                try { if (r.body) await r.body.cancel() } catch { /* 释放连接即可 */ }
                return 'HTTP ' + r.status + '（' + (Date.now() - t0) + 'ms）'
              } catch (e) {
                const code = (e && e.cause && e.cause.code) || (e && e.code) || ''
                const msg = (e && e.name) === 'TimeoutError' ? ('超时（' + timeoutMs + 'ms 无响应）') : (code || (e && e.message) || '失败')
                return '失败（' + msg + '，' + (Date.now() - t0) + 'ms）'
              }
            }
            parts.push('---- 连通性探测 ----')
            const probes = [
              probeTcp('127.0.0.1', fwdPort, 1500).then((r) => '本机闸机端口 ' + fwdPort + ': ' + r),
              binding.pinned && Number.isInteger(dshPort) && dshPort > 0 && dshPort <= 65535
                ? probeTcp('127.0.0.1', dshPort, 2000).then((r) => '宿主上报的 DSH 端口 ' + dshPort + '（TCP 直连）: ' + r)
                : Promise.resolve('宿主未上报 DSH 端口，未做 TCP 直连测试'),
              remotePort > 0
                ? probeHttp('https://remote.ymzcc.com/p/' + remotePort + '/', 6000).then((r) => '公网入口 /p/' + remotePort + '/: ' + r)
                : Promise.resolve('公网入口: 未分配公网端口'),
              probeHttp(OFFICIAL_API_BASE + '/api/health', 6000).then((r) => '官方服务器 /api/health: ' + r),
            ]
            const results = await Promise.all(probes)
            for (const line of results) parts.push(diagRedact(line))
            parts.push('')
          } catch { /* 探测失败不阻塞导出 */ }
          // 闸机事件日志（环形 ≤60 条：验证/踢出/2FA/封禁/配对）
          try {
            const evs = readJsonFile(EVENTS_PATH)
            const rows = Array.isArray(evs) ? evs.slice(-24) : []
            parts.push('---- 闸机事件（最近 ' + rows.length + (Array.isArray(evs) ? '/' + evs.length : '') + ' 条）----')
            if (!rows.length) parts.push('（无事件记录）')
            for (const ev of rows) {
              if (!ev || typeof ev !== 'object') continue
              parts.push(fmtSec(ev.t) + '  [' + String(ev.typ || '?').slice(0, 20) + ']  ' + diagRedact(String(ev.msg || '')))
            }
            parts.push('')
          } catch { }
          // 在线会话 / 最近活跃
          try {
            const sess = readJsonFile(SESSIONS_PATH)
            const rows = Array.isArray(sess) ? sess : []
            parts.push('---- 会话记录（' + rows.length + ' 条）----')
            if (!rows.length) parts.push('（当前无在线会话）')
            for (const s of rows.slice(-10)) {
              if (!s || typeof s !== 'object') continue
              parts.push(fmtSec(s.ts || s.since) + '  ' + diagRedact(String(s.name || s.devid || s.dev || '?')).slice(0, 60) + '  IP ' + diagRedact(String(s.ip || '-')))
            }
            parts.push('')
          } catch { }
          // IP 黑名单
          try {
            const bl = readJsonFile(BLACKLIST_PATH)
            const rows = Array.isArray(bl) ? bl : []
            parts.push('---- IP 黑名单（' + rows.length + ' 条）----')
            for (const b of rows.slice(-10)) {
              if (!b || typeof b !== 'object') continue
              parts.push(diagRedact(String(b.ip || '?')) + '  ' + diagRedact(String(b.reason || '')).slice(0, 80) + (b.until ? '  至 ' + fmtSec(b.until) : ''))
            }
            if (!rows.length) parts.push('（空）')
            parts.push('')
          } catch { }
          // 已配对设备（不含设备密钥）
          try {
            const dv = readJsonFile(DEVICES_PATH)
            const rows = Array.isArray(dv) ? dv.filter(x => x && typeof x === 'object') : []
            parts.push('---- 配对设备（' + rows.length + ' 台）----')
            if (!rows.length) parts.push('（无，重新扫码配对后出现）')
            for (const dvc of rows.slice(-10)) {
              parts.push((dvc.name || '未命名') + '  ' + String(dvc.kind || '-') + '  连接 ' + (Number(dvc.times) || 0) + ' 次  最近活跃 ' + fmtSec(dvc.last_seen) + (dvc.online ? '  [当前在线]' : ''))
            }
            parts.push('')
          } catch { }
          // 手机推送通知历史（最近 3 条标题，推送链路排障用）
          try {
            const nt = readJsonFile(path.join(CORE_DIR, 'browserctl_notifications.json'))
            const rows = Array.isArray(nt) ? nt.filter(x => x && typeof x === 'object') : []
            if (rows.length) {
              parts.push('---- 推送通知历史（共 ' + rows.length + ' 条，列最近 3 条）----')
              for (const n of rows.slice(-3)) {
                parts.push(fmtSec(n.t) + '  [' + String(n.kind || '?') + ']  ' + diagRedact(String(n.title || '')).slice(0, 60))
              }
              parts.push('')
            }
          } catch { }
          let logCount = 0
          for (const spec of TICKET_DIAG_LOG_SPECS) {
            const r = tailLogText(spec.file, spec.max)
            if (!r.text || !r.text.trim()) continue
            logCount++
            parts.push('==================== ' + spec.name + (r.truncated ? '（截尾）' : '') + ' ====================')
            parts.push(diagRedact(r.text))
            parts.push('')
          }
          if (!logCount) parts.push('（本机暂无可读取的运行日志:闸机可能还没启动过）')
          const content = parts.join('\n')
          const baseName = 'DSH诊断日志-' + y + mo + dd + '-' + hh + mi + ss + '.txt'
          // 同秒重名兜底:同名存在就顺延 -2..-9,避免把上一次的导出悄悄覆盖掉
          let name = baseName
          for (let i = 2; i <= 9; i++) {
            if (!existsSync(path.join(targetDir, name))) break
            name = baseName.replace(/\.txt$/, '-' + i + '.txt')
          }
          const full = path.join(targetDir, name)
          // Windows 记事本/部分编辑器对「无 BOM 的 UTF-8」按 ANSI(GBK) 猜编码,
          // 中文全部变方块(2026-11-09 用户实测截图)。落盘文件带 UTF-8 BOM,
          // 编辑器就能正确识别;剪贴板/JSON 回传的 content 保持不带 BOM。
          const fileContent = '\ufeff' + content
          try {
            writeFileSync(full, fileContent, 'utf8')
          } catch (e) {
            sendJson(res, 500, { ok: false, error: '写入失败: ' + String((e && e.message) || e) })
            return
          }
          const fileBytes = Buffer.byteLength(fileContent)
          sendJson(res, 200, withText
            ? { ok: true, name, path: full, bytes: fileBytes, content }
            : { ok: true, name, path: full, bytes: fileBytes })
          return
}

const ticketReveal = async (req, res, url) => {
          // 本机桌面操作(审计 P0-2):在资源管理器里定位文件,远程面板不得代触发。
          if (!isLocalCall(req)) { sendJson(res, 403, LOCAL_ONLY_DENY); return }
          // 「打开所在文件夹」:在资源管理器里定位刚导出的 txt。GET 带副作用,
          // 所以除 apiAuthorized 外再过一道 csrfBlocked(只接受同源/面板转发调用)。
          if ((req.method || 'GET') !== 'GET') { sendJson(res, 405, { ok: false, error: 'GET only' }); return }
          if (!apiAuthorized(req) || csrfBlocked(req)) {
            sendJson(res, 403, { ok: false, error: '未授权:请通过面板访问' })
            return
          }
          if (process.platform !== 'win32') {
            sendJson(res, 400, { ok: false, error: '仅支持 Windows' })
            return
          }
          const p = String(url.searchParams.get('path') || '').trim()
          let resolved = ''
          try { resolved = p ? path.resolve(p) : '' } catch { resolved = '' }
          if (!resolved || !existsSync(resolved)) {
            sendJson(res, 400, { ok: false, error: '文件不存在: ' + (resolved || p) })
            return
          }
          try {
            const child = spawn('explorer', ['/select,' + resolved], { detached: true, stdio: 'ignore' })
            child.on('error', () => {})
            child.unref()
          } catch (e) {
            sendJson(res, 500, { ok: false, error: '打开失败: ' + String((e && e.message) || e) })
            return
          }
          sendJson(res, 200, { ok: true })
          return
}

export const ROUTES = {
  '/browserctl/api/sysinfo': sysinfo,
  '/browserctl/api/config': config,
  '/browserctl/api/update-check': updateCheck,
  '/browserctl/api/update-apply': updateApply,
  '/browserctl/api/update-apply/status': updateApplyStatus,
  '/browserctl/api/update-import': updateImport,
  '/browserctl/api/hot-reload': hotReload,
  '/browserctl/api/ticket/export-diag': ticketExportDiag,
  '/browserctl/api/ticket/reveal': ticketReveal,
}
