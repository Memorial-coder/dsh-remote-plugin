/**
 * host/dsh-identity.js — 多 DSH 感知(2026-12-19):让闸机只服务「本 app」。
 *
 * 事故(kb/2026-12-19 隔离环境扫码):一台机器同时跑原版(DeepSeek Harness)与
 * DSH NEXT,两边各装一份插件/闸机。闸机旧探测链 = state 缓存 → DSH_WEB_URL →
 * netstat 按进程名扫:缓存是装另一个 app 之前落下的旧值,netstat 枚举顺序又
 * 不稳定(实测同一台机器先后命中 52359/63963)——用户在原版里扫码,手机被
 * 带进 dsh next 的面板。镜像/工作区两份副本还因 state 缓存把 52359 钉死。
 *
 * 修法:插件宿主半「自报家门」,把身份种进 process.env;所有 browserctl.py
 * spawn 路径(runBrowserctl / runBrowserctlAsync / 提权重启 / 退出守卫)统一
 * 继承,闸机侧见 browserctl.py probe 分块:宿主在 ⇒ 只信宿主,绝不回退全局扫描。
 *   BC_DSH_PORT      本 app GUI 端口 —— webServer.getOrigin()(dsh-doc Service 契约,
 *                    形如 http://127.0.0.1:63963);listen 未就绪时抛错,下次 spawn 再试;
 *   BC_DSH_ORIGIN    同上带协议形态(诊断/日志用);
 *   BC_DSH_CRED      本 app 凭据 —— DSH_PROFILE_DIR(dsh-doc:profile 启动必设)上两级
 *                    = 数据根,<root>/.credentials.yaml;文件存在才注入,否则不注入
 *                    (闸机回退旧默认 ~/.dsh,与历史行为一致);
 *   BC_DSH_HOST_PID  本进程 PID(闸机的次级候选:本 PID 名下的 127.0.0.1 LISTENING)。
 * 逃生门:BC_DSH_PIN=0 时闸机退回旧探测链(排障用);插件侧不设它,由用户手工给。
 *
 * 线程/重载模型:webServer 引用在 apply(ctx) 时记住,真正取 origin 推迟到每次
 * spawn 前(ensureDshIdentityEnv,幂等)——避免「apply 早于 listen」时拿空还把
 * 失败缓存住。unlag 热重载会再次 rememberWebServer(新实例同端口),已种好的
 * 环境变量保持不动,行为不变。
 */
import { existsSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import os from 'node:os'

let _webServer = null
let _patched = false

/**
 * 2026-12-23（用户 546944171，官方 DSH 0.3.0-rc.4）:DSH_HOME 可以指向
 * D:\DSH 这种不以「.」开头的自定义数据根（官方 home-paths:显式路径/DSH_HOME
 * 优先于默认 ~/.dsh，不限定目录名）。此时宿主进程没给 DSH_HOME，或给了但旧
 * `basename(dataRoot).startsWith('.')` 防呆把它挡掉，都会让 BC_DSH_CRED 不注入
 * → 闸机回退 ~/.dsh 找不到凭据 → bootstrap/claim 报「未找到 DSH 凭据文件」
 * → DSH 401「Connect to this Host」，App 把 401 当配对失效反复重载。
 *
 * 从插件真实安装位置兜底反推：<数据根>/profiles/<id>/node_modules/
 * dsh-plugin-browserctl/lib/index.js。同时要求祖先目录有 profiles/ 才算数，
 * 避免认到碰巧存在的无关 .credentials.yaml。
 */
function dataRootFromModulePath() {
  try {
    let dir = path.dirname(fileURLToPath(import.meta.url))
    for (let i = 0; i < 8; i++) {
      const parent = path.dirname(dir)
      if (parent === dir) break
      dir = parent
      if (existsSync(path.join(dir, '.credentials.yaml')) &&
          existsSync(path.join(dir, 'profiles'))) return dir
    }
  } catch { /* ignore */ }
  return ''
}

/** 官方 home-paths 的 ~ 展开规则（只认单独的 ~ / ~/ / ~\，其它形式原样）。 */
function expandDshHomePath(raw) {
  const s = String(raw || '').trim()
  if (!s) return ''
  if (s === '~') return os.homedir()
  if (s.startsWith('~/') || s.startsWith('~\\')) return path.join(os.homedir(), s.slice(2))
  return s
}

/**
 * 本 app 的数据根候选（按可信度/优先级）。
 * 2026-12-23 复查:不能只取「第一个有 env 的候选」——profileDir 可能过期或
 * DSH_HOME 带 ~，前者找不到凭据时也应继续看后面的 DSH_HOME / 安装位置。
 * 官方优先级是 显式配置 > $DSH_HOME > ~/.dsh；本函数只补能观察到的三类线索。
 * elevate.js 也用它来找 <数据根>/dsh-runtimes。
 */
export function dshDataRootCandidates() {
  const out = []
  const add = (v) => {
    if (!v) return
    let abs
    try { abs = path.resolve(v) } catch { return }
    if (!out.includes(abs)) out.push(abs)
  }
  const profileDir = expandDshHomePath(process.env.DSH_PROFILE_DIR)
  if (profileDir) add(path.resolve(profileDir, '..', '..'))
  add(expandDshHomePath(process.env.DSH_HOME))
  add(dataRootFromModulePath())
  return out
}

function tryPatch() {
  if (!_webServer) return
  // 2026-12-23 复查:_patched 不能在「只拿到一半」时当成功锁死:
  // - 首次 apply 时 .credentials.yaml 还没生成(首次登录) → 只种了 BC_DSH_PORT;
  // - 或 getOrigin() 尚未就绪 → 只种了 BC_DSH_CRED。
  // 以前这里 `_patched` 为 true 就直接 return，缺的那一半以后永远补不上。
  // 现在 port + cred 都在才走快速路径，否则每次 ensure 重试补全。
  if (_patched && process.env.BC_DSH_PORT && process.env.BC_DSH_CRED) return
  const patch = {}
  try {
    const origin = String(_webServer.getOrigin() || '')
    const m = /:(\d+)\/?$/.exec(origin)
    const port = m ? Number(m[1]) : 0
    if (port > 0 && port <= 65535) patch.BC_DSH_PORT = String(port)
    if (origin) patch.BC_DSH_ORIGIN = origin
  } catch { /* listen 未就绪:getOrigin 抛错,留到下次 spawn 再试 */ }
  try {
    // 2026-12-19 独立版实测:DSH_PROFILE_DIR 只注入**模型 shell 工具**的执行环境
    // (dsh-shell-env collect() 按次拼装),**不是宿主进程自身的 env**——直接读
    // process.env 在 Desktop 上恒为空,插件就永远拿不到 BC_DSH_CRED,闸机回退
    // 旧默认 ~/.dsh,多 DSH 机器上必然铸错 app 的 Cookie(kb/34 双雷的第 2 层)。
    // 改从 profileContext 事实链推导:DSH_PROFILE_DIR 本身 = <home>/profiles/<name>,
    // 上两级 = 数据根;home 有官方 env(DSH_HOME)兜底,再退 ~/.dsh。
    // 数据根候选（高→低）：DSH_PROFILE_DIR 上两级、DSH_HOME、插件安装位置反推。
    // 候选逐一验 .credentials.yaml 是否存在，找到才算数（没凭据时不注入，
    // 保持「闸机回退旧默认 ~/.dsh」的历史行为）。
    // 用 DSH_HOME 时必须直接用 home 本身，不能再拼 profiles/<name>（那是 profile
    // 目录不是数据根；custom profile 名不影响落点）。DSH_HOME 经 expandDshHomePath。
    for (const dataRoot of dshDataRootCandidates()) {
      const cred = path.join(dataRoot, '.credentials.yaml')
      // 2026-12-23:数据根是可配置的(DSH_HOME 可为 D:\DSH)，不能再按
      // 「basename 以 . 开头」的隐藏目录约定防呆；只认凭据文件真实存在。
      if (existsSync(cred)) { patch.BC_DSH_CRED = cred; break }
    }
  } catch { /* ignore */ }
  // 什么都没拿到(既无端口也无凭据)就不动 process.env,闸机走旧链;
  // HOST_PID 恒可用,只在拿到任一正向身份证据时才随行注入。
  if (!patch.BC_DSH_PORT && !patch.BC_DSH_CRED) return
  patch.BC_DSH_HOST_PID = String(process.pid)
  for (const [k, v] of Object.entries(patch)) process.env[k] = v
  _patched = true
}

/** apply(ctx) 时记住 webServer 并首试一次;unlag 热重载会带新实例再来,幂等。 */
export function rememberWebServer(webServer) {
  _webServer = webServer || null
  tryPatch()
}

/** 每次 spawn browserctl.py 前调用:身份没种齐就再试一次(成功后零开销)。 */
export function ensureDshIdentityEnv() {
  tryPatch()
  return _patched
}

/** 只读快照(诊断/状态接口用),绝不回传凭据内容,只回「绑定了哪个端口/是否钉住」。 */
export function dshBindingInfo() {
  const port = Number(process.env.BC_DSH_PORT) || 0
  const origin = String(process.env.BC_DSH_ORIGIN || '')
  const cred = String(process.env.BC_DSH_CRED || '')
  return {
    pinned: _patched,
    port,
    origin,
    credDir: cred ? path.basename(path.dirname(cred)) : '',
  }
}
