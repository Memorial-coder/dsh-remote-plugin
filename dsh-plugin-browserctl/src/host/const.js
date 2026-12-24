/**
 * host/const.js — 插件身份、核心目录解析与全部常量(批次②a 自 src/index.js
 * L19/22-95/132-157/228/240-271/744-753/1391-1419 纯搬运,行内容零改动仅集中导出)。
 * 含:插件 name、resolveCoreRoot/CORE_DIR、各运行态文件路径、官方服务端点、更新源、
 * 自更新解包脚本 EXTRACT_PY、CSRF 保护路由清单(C-02/C-03)、闸机反代 GATE_PFX/GATE_WRITE_PATHS。
 */
import { existsSync, readFileSync } from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const name = 'browserctl'

// ---- 核心目录解析(发布包自包含 / 源码克隆两种布局都能跑) -------------------
// ESM 下没有 __dirname:bundle 是单文件 lib/index.js,import.meta.url 即它自身位置。
// 两种布局的核心区别是 browserctl.py 在哪:
//   A 发布包(pkg/)  : <pkg>/lib/index.js + <pkg>/browserctl.py + <pkg>/package.json
//                      → 解压即用,核心文件与 package.json 同级,不需要 node_modules
//   B 源码克隆(repo): <repo>/dsh-plugin-browserctl/lib/index.js + <repo>/browserctl.py
//                      → 开发布局,核心文件在上两级的仓库根
// 判据统一是「该目录下存在 browserctl.py」,不再写死往上两级。
const __dirname = path.dirname(fileURLToPath(import.meta.url))
const PKG_ROOT = path.resolve(__dirname, '..')        // 发布包根 = package.json 所在目录
const DEV_ROOT = path.resolve(__dirname, '..', '..')  // 源码克隆:插件目录的上一级(仓库根)

/** 按优先级列出候选核心目录:① BROWSERCTL_HOME ② 发布包根 ③ 仓库根。 */
function _coreCandidates() {
  const list = []
  const envHome = String(process.env.BROWSERCTL_HOME || '').trim()
  if (envHome) list.push(path.resolve(envHome))
  for (const dir of [PKG_ROOT, DEV_ROOT]) {
    if (!list.includes(dir)) list.push(dir)
  }
  return list
}

/** 解析核心目录(存放 browserctl.py/state/secrets 的目录);找不到返回 null。导出供测试。 */
function resolveCoreRoot() {
  for (const dir of _coreCandidates()) {
    try {
      if (existsSync(path.join(dir, 'browserctl.py'))) return dir
    } catch { /* 目录不可访问:继续探测下一个 */ }
  }
  return null
}

/** 核心目录缺失时的明确中文错误(带已探测的绝对路径与两种布局的处置办法)。 */
function coreNotFoundError() {
  const lines = ['找不到浏览器控制核心文件 browserctl.py。已探测的目录:']
  const envHome = String(process.env.BROWSERCTL_HOME || '').trim()
  if (envHome) lines.push('  - ' + path.resolve(envHome) + '  (环境变量 BROWSERCTL_HOME)')
  lines.push('  - ' + PKG_ROOT + '  (发布包布局:browserctl.py 应与 package.json 同级)')
  lines.push('  - ' + DEV_ROOT + '  (源码克隆布局:仓库根)')
  lines.push('发布包应包含 browserctl.py(与 package.json 同级);源码克隆请从仓库根运行,或在插件目录 npm install/link。')
  return lines.join('\n')
}

const ROOT = resolveCoreRoot()
// ROOT 为 null 时仍要保证模块能加载(否则 path.join(null, ...) 在 import 阶段就抛异常),
// 这里退到 DEV_ROOT 只为拼出可读的绝对路径(文件必然不存在);真正缺什么由 coreNotFoundError() 说明。
const CORE_DIR = ROOT || DEV_ROOT
const STATE_PATH = path.join(CORE_DIR, 'browserctl_state.json')
const BLACKLIST_PATH = path.join(CORE_DIR, 'browserctl_blacklist.json')
const SESSIONS_PATH = path.join(CORE_DIR, 'browserctl_sessions.json')
const EVENTS_PATH = path.join(CORE_DIR, 'browserctl_events.json')
const DEVICES_PATH = path.join(CORE_DIR, 'browserctl_devices.json')
const SCRIPT_PATH = path.join(CORE_DIR, 'browserctl.py')
const SECRETS_PATH = path.join(CORE_DIR, 'browserctl_secrets.json')
// frpc 日志:隧道就绪的**唯一权威依据**是日志里出现 `start proxy success`(端口注册成功)。
// tunnelReady() 用它自愈 state 里滞后的 tunnel_ok(详见下面的自愈注释)。
const FRPC_LOG = path.join(CORE_DIR, 'browserctl_frpc.log')
// 本地管理令牌:闸机把特权端点(生成链接/配对码/改推送开关)从「loopback 即管理员」
// 改成「loopback + 持有令牌」。每次调用都重新读,这样闸机重启后新建的令牌能立刻生效。
const ADMIN_TOKEN_PATH = path.join(CORE_DIR, 'browserctl_admin_token')

function adminHeaders() {
  try {
    const tok = readFileSync(ADMIN_TOKEN_PATH, 'utf8').trim()
    if (tok) return { 'x-bc-admin': tok }
  } catch {}
  return {}
}

// 插件/面板版本号(「关于」面板、/api/config、检查更新共用)。
// 单一来源 = package.json 的 version:build.mjs 构建时注入 __DSHREMOTE_VERSION__,
// 源码直接跑(没有构建)时退回 'dev',绝不在这里写死版本号(历史上三处版本号互相打架)。
const VERSION = typeof __DSHREMOTE_VERSION__ === 'string' ? __DSHREMOTE_VERSION__ : 'dev'

// 官方多用户服务(注册/登录/端口分配):登录后 secrets 记 server_uid/server_token/
// server_link_secret/frp_remote_port,闸机 state.link_secret 换成服务器签发的 per-user 密钥。
const OFFICIAL_API_BASE = 'https://remote.ymzcc.com/dsh-remote'

// 设备授权流(RFC 8628)客户端标识:插件「官方账号」登录/注册不再内嵌账号密码表单,
// 改由浏览器打开官网授权页,用户在网页登录/注册并确认后,插件轮询换 token(见 /server/oauth/*)。
const OAUTH_CLIENT_ID = 'dsh-plugin-desktop'

// 面板链接不再设默认地址:自建模式自适应为 https://<host>/p/<remotePort>/,
// 官方模式为 /dsh-remote/p/<uid>/;两者都不可用时返回 null,绝不回退写死端口。
// 历史:17901 是作者开发机的 frp 端口,硬编码曾导致未登录用户拿到别人的面板链接(502)。

// 手机 App 长期配对服务端(OpenResty 反代 /pair/api/,X-Pair-Auth 由反代注入)
const PAIR_ISSUE_URL = 'https://remote.ymzcc.com/pair/api/issue'
const CONFIRM_BASE = 'https://remote.ymzcc.com/pair/confirm'

// 「检查更新」版本源(2026-11-21 定版:GitHub Release 为唯一版本源):
// 主源 = 官网 /api/plugin/version —— 服务器脚本每小时从 GitHub releases/latest 同步
// (下载 zip + sha256 双校验 + 原子写 plugin-config.json,kb/21.11),国内直连可达;
// 备源 = GitHub API releases/latest(官网接口失效时兜底;国内直连常失败,仅作兜底)。
// 历史:此前接随官网 web/ 部署的静态 version.json,它不归发版流水线管、靠手动同步,
// 实查长期滞后(停在 1.0.65 而真实最新 1.0.81),用户点「检查更新」会被旧版本号误导。
const PLUGIN_VERSION_API = OFFICIAL_API_BASE + '/api/plugin/version'
const GITHUB_RELEASE_API = 'https://api.github.com/repos/Memorial-coder/dsh-remote-plugin/releases/latest'
const GITHUB_RELEASES_PAGE = 'https://github.com/Memorial-coder/dsh-remote-plugin/releases/latest'
const PLUGIN_ZIP_RE = /^dsh-remote-plugin-\d+\.\d+\.\d+\.zip$/i

const GITHUB_ADD_CMD = 'dsh plugin add github:Memorial-coder/dsh-remote-plugin'

// zip 内容安全解包脚本:写到临时目录用随包 Python 跑,逐条目校验不得逃出目标目录
const EXTRACT_PY = [
  'import os, sys, zipfile',
  'zip_path, dest = sys.argv[1], sys.argv[2]',
  'os.makedirs(dest, exist_ok=True)',
  'dest_real = os.path.realpath(dest)',
  'count = 0',
  'with zipfile.ZipFile(zip_path) as z:',
  '    for info in z.infolist():',
  '        name = info.filename.replace("\\\\", "/")',
  '        parts = [p for p in name.split("/") if p not in ("", ".")]',
  '        if not parts or name.endswith("/") or ".." in parts:',
  '            continue',
  '        if os.path.splitdrive(parts[0])[0]:',
  '            continue',
  '        target = os.path.join(dest_real, *parts)',
  '        target_real = os.path.realpath(target)',
  '        try:',
  '            if os.path.commonpath([dest_real, target_real]) != dest_real:',
  '                continue',
  '        except ValueError:',
  '            continue',
  '        os.makedirs(os.path.dirname(target_real), exist_ok=True)',
  '        with z.open(info) as fsrc, open(target_real, "wb") as fdst:',
  '            while True:',
  '                chunk = fsrc.read(1 << 20)',
  '                if not chunk:',
  '                    break',
  '                fdst.write(chunk)',
  '        count += 1',
  'print("EXTRACTED", count)',
].join('\n')

// browserctl.py CLI 的 stdout/stderr 落盘文件。以前 `stdio: 'ignore'` 把
// browserctl 里精心写的 _spawn_error_help()(WinError 5 / 未找到 frpc.exe /
// 端口被占用 等中文指引)全部丢掉了,面板点「开启」失败时用户什么都看不到。
// 现在写到 kit 目录下的 browserctl_start.log,失败时把尾部摘要透给面板。
const START_LOG = path.join(path.dirname(SCRIPT_PATH), 'browserctl_start.log')
const START_LOG_MAX = 256 * 1024
// 工单诊断日志要读的另外两份(闸机访问日志 / 看门狗日志)。
// 只有插件(/本机)能读到这些文件,客户端读不到 → 由 host 路由读出、脱敏后给客户端预览。
const FWD_LOG = path.join(CORE_DIR, 'browserctl_fwd.log')
const WATCH_LOG = path.join(CORE_DIR, 'browserctl_watch.log')

// 状态变更路由清单(POST/DELETE + GET 型写操作)。只读路由(status/qr/totp/pair-status/
// server/me/update-check)不在列:误伤面板刷新代价更大。
const CSRF_PROTECTED = new Set([
  '/browserctl/api/ensure',
  '/browserctl/api/stop',
  '/browserctl/api/update-apply',
  // 2026-12-19:导入插件包更新(POST 文件体,覆盖安装)——同 update-apply 口径纳入防护
  '/browserctl/api/update-import',
  // 2026-12-19:立即热重载(POST,调 hmr 重组 profile)——重启门的替代出路
  '/browserctl/api/hot-reload',
  // 2026-12-20:真正重启 DSH 桌面端(POST,结束主进程再拉起)——仅本机
  '/browserctl/api/dsh-restart',
  '/browserctl/api/elevate',
  '/browserctl/api/link',
  '/browserctl/api/pair',
  '/browserctl/api/pair-long',
  '/browserctl/api/totp-toggle',
  '/browserctl/api/totp-kick',
  '/browserctl/api/sig-toggle',
  '/browserctl/api/blacklist-add',
  '/browserctl/api/blacklist-remove',
  '/browserctl/api/server/login',
  '/browserctl/api/server/logout',
  // 2026-12-24：逐条已读（POST）与工单详情 GET（官方端点会把未读置 false）。
  '/browserctl/api/server/messages/read-one',
  '/browserctl/api/server/ticket',
  // 弹窗公告显式确认(2026-12-21 批次二):POST 写操作,进 CSRF 清单(csrf-coverage.cjs 双向断言)
  '/browserctl/api/server/messages/ack',
  '/browserctl/api/server/messages/read',
  '/browserctl/api/server/oauth/begin',
  '/browserctl/api/server/oauth/open',
  '/browserctl/api/server/oauth/poll',
  '/browserctl/api/config',
  // 2026-12-02：webpair 的开关/同意/拒绝/移除授权都是写操作，必须过 CSRF 判定，
  // 否则任意网页可用 fetch(no-cors) 静默关掉用户的「允许网页配对」开关。
  '/browserctl/api/webpair',
  // 2026-12-04:批次②路由表化后新增的 5 条写路由补进清单(revoke-all 清空全部会话+设备密钥、
  // gate-restart 重启闸机、fix-av 弹 UAC、repair-tunnel 重建隧道、session-days 改会话有效期),
  // 之前不在清单:本机恶意网页跨站请求恰好满足 apiAuthorized 的本机直连通道,可无 CSRF 直接触发。
  // test/csrf-coverage.cjs 双向断言锁死:非只读路由必须在本清单,且清单不含已删路由。
  '/browserctl/api/revoke-all',
  '/browserctl/api/gate-restart',
  '/browserctl/api/fix-av',
  '/browserctl/api/repair-tunnel',
  '/browserctl/api/session-days',
  '/browserctl/api/computer-name',
  // 2026-12-11(M2/P1,测试报告):带副作用的 GET 不算只读——export-diag 可把诊断 txt
  // 写进 ?dir= 指定的任意已存在目录,qr 会铸造 24h 引导 token;此前登记在只读白名单,
  // 本机恶意网页的跨站 GET(no-cors)可无 CSRF 触发。与 ticket/reveal 同口径纳入防护:
  // 同源 fetch 与带转发头的远程面板不受影响(csrfBlocked 对两者本就放行)。
  '/browserctl/api/ticket/export-diag',
  '/browserctl/api/qr',
])

// 闸机反代里的「写端点」后缀(POST/DELETE 全拦 + GET 型写操作;events/push-poll/
// heartbeat/totp 等读端点放行)。前缀按 GATE_PFX 截掉后再匹配。
const GATE_PFX = '/browserctl-gate'
const GATE_WRITE_PATHS = ['/kick', '/kick-all', '/blacklist', '/blacklist/remove', '/push-config',
  '/notify', '/pair', '/link', '/verify', '/totp-toggle', '/totp-reset', '/bootstrap']

// M4(2026-12-10 测试报告):特权路由的远程拒绝标准响应。语义与 webpair DENY_REMOTE
// 一致:远程已配对面板(持有效 bc-gate Cookie)不能代触发影响宿主机/安全姿态的操作
// (重启闸机/清除全部授权/切 2FA 与签名开关/改会话有效期/弹 UAC)。
const LOCAL_ONLY_DENY = { ok: false, error: '仅限在这台电脑上操作(远程面板不能执行此操作)' }

export { name, resolveCoreRoot, coreNotFoundError, ROOT, PKG_ROOT, CORE_DIR, STATE_PATH, BLACKLIST_PATH, SESSIONS_PATH, EVENTS_PATH, DEVICES_PATH, SCRIPT_PATH, SECRETS_PATH, FRPC_LOG, ADMIN_TOKEN_PATH, adminHeaders, VERSION, OFFICIAL_API_BASE, OAUTH_CLIENT_ID, PAIR_ISSUE_URL, CONFIRM_BASE, PLUGIN_VERSION_API, GITHUB_RELEASE_API, GITHUB_RELEASES_PAGE, PLUGIN_ZIP_RE, GITHUB_ADD_CMD, EXTRACT_PY, START_LOG, START_LOG_MAX, FWD_LOG, WATCH_LOG, CSRF_PROTECTED, GATE_PFX, GATE_WRITE_PATHS, LOCAL_ONLY_DENY }
